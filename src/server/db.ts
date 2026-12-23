// instagram-mcp/src/server/db.ts
import { SQL } from "bun";
import { DATABASE_URL, applySettings } from "./config";
import { log, errorMessage, fatal } from "./log";
import { decryptSecret } from "./crypto";

if (!DATABASE_URL) fatal("DATABASE_URL is required");

export const sql = new SQL(DATABASE_URL);

export async function initDatabase(): Promise<void> {
  await sql`
    create table if not exists ig_users (
      ig_user_id text primary key,
      app_scoped_id text,
      username text,
      account_type text,
      token_enc text not null,
      token_expires_at timestamptz not null,
      token_refreshed_at timestamptz not null default now(),
      scopes text not null default '',
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )`;
  await sql`alter table ig_users add column if not exists login_mode text not null default 'instagram'`;
  await sql`
    create table if not exists pending_logins (
      pick_hash text primary key,
      request text not null,
      token_enc text not null,
      token_expires_at timestamptz not null,
      app_scoped_id text,
      accounts text not null,
      expires_at timestamptz not null
    )`;
  await sql`
    create table if not exists oauth_clients (
      client_id text primary key,
      client_name text,
      redirect_uris text not null,
      created_at timestamptz not null default now()
    )`;
  await sql`
    create table if not exists oauth_auth_requests (
      state_hash text primary key,
      client_id text not null,
      redirect_uri text not null,
      code_challenge text not null,
      client_state text,
      scope text not null,
      resource text,
      expires_at timestamptz not null
    )`;
  await sql`
    create table if not exists oauth_codes (
      code_hash text primary key,
      client_id text not null,
      redirect_uri text not null,
      code_challenge text not null,
      ig_user_id text not null,
      scope text not null,
      resource text,
      expires_at timestamptz not null
    )`;
  await sql`
    create table if not exists oauth_tokens (
      token_hash text primary key,
      kind text not null check (kind in ('access', 'refresh')),
      client_id text not null,
      ig_user_id text not null,
      scope text not null,
      expires_at timestamptz not null,
      created_at timestamptz not null default now()
    )`;
  // Every account of one connection, as JSON, with ig_user_id first. Empty in rows from before that: then it is ig_user_id alone.
  await sql`alter table oauth_codes add column if not exists account_ids text`;
  await sql`alter table oauth_tokens add column if not exists account_ids text`;
  await sql`create index if not exists oauth_tokens_user_idx on oauth_tokens (ig_user_id)`;
  await sql`create index if not exists oauth_tokens_expiry_idx on oauth_tokens (expires_at)`;
  await sql`
    create table if not exists deletion_requests (
      confirmation_code text primary key,
      created_at timestamptz not null default now()
    )`;
  await sql`
    create table if not exists settings (
      key text primary key,
      value text not null,
      updated_at timestamptz not null default now()
    )`;
  await sql`
    create table if not exists posts (
      id text primary key,
      link_hash text not null unique,
      link_enc text not null,
      ig_user_id text not null,
      status text not null default 'draft'
        check (status in ('draft', 'queued', 'scheduled', 'working', 'posted', 'failed')),
      caption text not null default '',
      shape text not null default 'auto',
      publish_at timestamptz,
      next_run_at timestamptz,
      locked_until timestamptz,
      steps text not null default '{}',
      attempts integer not null default 0,
      error text,
      ig_media_id text,
      permalink text,
      posted_at timestamptz,
      expires_at timestamptz not null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )`;
  await sql`alter table posts add column if not exists format text not null default 'post'`;
  await sql`create index if not exists posts_due_idx on posts (next_run_at) where status in ('queued', 'scheduled', 'working')`;
  await sql`create index if not exists posts_user_idx on posts (ig_user_id, created_at desc)`;
  await sql`
    create table if not exists post_media (
      id text primary key,
      post_id text not null references posts (id) on delete cascade,
      position integer not null,
      kind text not null check (kind in ('photo', 'video')),
      content_type text not null,
      size bigint not null,
      width integer not null,
      height integer not null,
      duration real,
      object_key text not null,
      final_key text,
      upload_id text,
      parts text not null default '{}',
      ready boolean not null default false,
      created_at timestamptz not null default now()
    )`;
  await sql`create index if not exists post_media_post_idx on post_media (post_id, position)`;
  // One row per person per post: the unique key is what stops a second private message.
  await sql`
    create table if not exists private_replies (
      id text primary key,
      ig_user_id text not null,
      media_id text not null,
      person text not null,
      comment_id text not null,
      username text,
      message text not null,
      batch_id text not null,
      status text not null default 'ready' check (status in ('ready', 'sending', 'sent', 'failed', 'unknown')),
      error text,
      expires_at timestamptz not null,
      updated_at timestamptz not null default now(),
      unique (ig_user_id, media_id, person)
    )`;
  await sql`create index if not exists private_replies_batch_idx on private_replies (batch_id)`;
  await sql`
    create table if not exists media_trash (
      object_key text primary key,
      delete_after timestamptz not null default now()
    )`;
}

/** Hands a post's stored files to the cleaner, which deletes them from the bucket. */
export async function trashMedia(postId: string): Promise<void> {
  await sql`
    insert into media_trash (object_key)
    select object_key from post_media where post_id = ${postId}
    union select final_key from post_media where post_id = ${postId} and final_key is not null
    on conflict (object_key) do nothing`;
}

/** Owner settings saved on the /setup page. They override the matching environment variables. */
export async function loadSettings(): Promise<void> {
  const rows = (await sql`select key, value from settings`) as Array<{ key: string; value: string }>;
  const saved = new Map(rows.map((row) => [row.key, row.value]));
  const secret = saved.get("app_secret");
  applySettings({
    appId: saved.get("app_id"),
    appSecret: secret === undefined ? undefined : decryptSecret(secret),
    configId: saved.get("config_id"),
    contactEmail: saved.get("contact_email"),
    passwordHash: saved.get("password_hash"),
  });
}

export async function saveSetting(key: string, value: string): Promise<void> {
  await sql`
    insert into settings (key, value) values (${key}, ${value})
    on conflict (key) do update set value = excluded.value, updated_at = now()`;
}

export async function purgeExpired(): Promise<void> {
  try {
    await sql`delete from oauth_auth_requests where expires_at < now()`;
    await sql`delete from oauth_codes where expires_at < now()`;
    await sql`delete from oauth_tokens where expires_at < now()`;
    await sql`delete from pending_logins where expires_at < now()`;
    await sql`delete from private_replies where expires_at < now() - interval '30 days'`;
  } catch (err) {
    log("warn", "purge_failed", { message: errorMessage(err) });
  }
}

export async function deleteUserData(id: string): Promise<number> {
  const users = (await sql`
    delete from ig_users where ig_user_id = ${id} or app_scoped_id = ${id} returning ig_user_id`) as Array<{
    ig_user_id: string;
  }>;
  for (const user of users) {
    // A connection with other accounts goes on with those. One that has no other account ends.
    await sql`
      update oauth_tokens
      set account_ids = (account_ids::jsonb - ${user.ig_user_id}::text)::text, ig_user_id = (account_ids::jsonb - ${user.ig_user_id}::text) ->> 0
      where account_ids::jsonb @> to_jsonb(${user.ig_user_id}::text) and jsonb_array_length(account_ids::jsonb) > 1`;
    await sql`delete from oauth_tokens where ig_user_id = ${user.ig_user_id}`;
    await sql`delete from oauth_codes where ig_user_id = ${user.ig_user_id} or account_ids::jsonb @> to_jsonb(${user.ig_user_id}::text)`;
    await sql`delete from private_replies where ig_user_id = ${user.ig_user_id}`;
    const posts = (await sql`select id from posts where ig_user_id = ${user.ig_user_id}`) as Array<{ id: string }>;
    for (const post of posts) await trashMedia(post.id);
    await sql`delete from posts where ig_user_id = ${user.ig_user_id}`;
  }
  return users.length;
}
