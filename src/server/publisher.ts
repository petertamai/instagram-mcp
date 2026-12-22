// instagram-mcp/src/server/publisher.ts
// Background worker: publishes due posts step by step and saves every step, so a restart
// never loses a post or sends it twice.
import { sql, trashMedia } from "./db";
import { graph, InstagramError, instagramTokenFor, type Api, type IgUser } from "./instagram";
import { errorMessage, log } from "./log";
import { loadUser, mediaOf, type MediaRow, type PostRow } from "./posts";
import { abortMultipart, deleteObject, presignedUrl } from "./storage";

interface Steps {
  children?: string[];
  container?: string;
  sent?: boolean;
  checks?: number;
  /** Stories go out one by one: how many are already on Instagram. */
  part?: number;
}

const TICK_MS = 2_000;
const MAX_ATTEMPTS = 6;
/** About 40 minutes of checking before giving up on Instagram's processing. */
const MAX_CHECKS = 160;
const TRANSIENT_CODES = new Set([1, 2, 4, 17, 32, 341, 613]);

class PublishFailed extends Error {}

const later = (seconds: number): Date => new Date(Date.now() + seconds * 1000);

async function save(post: PostRow, steps: Steps, next: Date): Promise<void> {
  await sql`
    update posts set steps = ${JSON.stringify(steps)}, next_run_at = ${next}, locked_until = null, updated_at = now()
    where id = ${post.id}`;
}

async function markPosted(post: PostRow, api: Api, mediaId: string | null): Promise<void> {
  const media = mediaId
    ? await graph(api, "GET", mediaId, { fields: "permalink" }).catch(() => null)
    : null;
  await sql`
    update posts set status = 'posted', ig_media_id = ${mediaId}, permalink = ${media?.permalink ?? null}, posted_at = now(),
      next_run_at = null, locked_until = null, error = null, updated_at = now(), expires_at = ${later(30 * 86_400)}
    where id = ${post.id}`;
  await trashMedia(post.id);
  log("info", "post_published", { post_id: post.id, ig_user_id: post.ig_user_id });
}

async function containerState(api: Api, id: string): Promise<string> {
  const res = await graph(api, "GET", id, { fields: "status_code,status" });
  const state = String(res?.status_code ?? "IN_PROGRESS");
  if (state === "ERROR") throw new PublishFailed(`Instagram could not use this file. ${res?.status ?? ""}`.trim());
  return state;
}

async function advance(post: PostRow, user: IgUser): Promise<void> {
  const api: Api = { token: await instagramTokenFor(user), mode: user.login_mode };
  const steps = JSON.parse(post.steps) as Steps;
  const media = await mediaOf(post.id);
  if (!media.length) throw new PublishFailed("The photos for this post are gone. Add them again.");
  const source = (item: (typeof media)[number]) => {
    const url = presignedUrl(item.final_key ?? item.object_key, 86_400);
    return item.kind === "photo" ? { image_url: url } : { video_url: url };
  };
  const endpoint = `${user.ig_user_id}/media`;
  const part = steps.part ?? 0;
  const again: Steps = post.format === "story" ? { part } : {};
  const published = (id: string | null): Promise<void> =>
    post.format === "story" && part + 1 < media.length ? save(post, { part: part + 1 }, later(0)) : markPosted(post, api, id);
  steps.checks = (steps.checks ?? 0) + 1;
  if (steps.checks > MAX_CHECKS) throw new PublishFailed("Instagram took too long to process this post.");

  if (!steps.container) {
    if (post.format === "story") {
      const res = await graph(api, "POST", endpoint, { ...source(media[part]!), media_type: "STORIES" });
      steps.container = String(res.id);
      return save(post, steps, later(3));
    }
    if (media.length === 1) {
      const item = media[0]!;
      const res = await graph(api, "POST", endpoint, {
        ...source(item),
        ...(item.kind === "video" ? { media_type: "REELS", share_to_feed: true } : {}),
        caption: post.caption,
      });
      steps.container = String(res.id);
      return save(post, steps, later(3));
    }
    steps.children ??= [];
    if (steps.children.length < media.length) {
      const item = media[steps.children.length]!;
      const res = await graph(api, "POST", endpoint, {
        ...source(item),
        ...(item.kind === "video" ? { media_type: "VIDEO" } : {}),
        is_carousel_item: true,
      });
      steps.children.push(String(res.id));
      return save(post, steps, later(0));
    }
    for (const child of steps.children) {
      const state = await containerState(api, child);
      if (state === "EXPIRED") return save(post, {}, later(1));
      if (state !== "FINISHED") return save(post, steps, later(steps.checks < 30 ? 5 : 20));
    }
    const res = await graph(api, "POST", endpoint, {
      media_type: "CAROUSEL",
      children: steps.children.join(","),
      caption: post.caption,
    });
    steps.container = String(res.id);
    return save(post, steps, later(2));
  }

  const state = await containerState(api, steps.container);
  // A crash or a lost reply after sending ends up here: Instagram's own state says whether it went out.
  if (state === "PUBLISHED") return published(null);
  if (state === "EXPIRED") return save(post, again, later(1));
  if (state !== "FINISHED") return save(post, steps, later(steps.checks < 30 ? 5 : 20));
  if (post.publish_at && new Date(post.publish_at).getTime() > Date.now()) {
    return save(post, steps, new Date(post.publish_at));
  }
  if (steps.sent) {
    // Sent before but still not published: give Instagram a moment before trying once more.
    steps.sent = false;
    return save(post, steps, later(30));
  }
  steps.sent = true;
  await sql`update posts set steps = ${JSON.stringify(steps)} where id = ${post.id}`;
  const res = await graph(api, "POST", `${user.ig_user_id}/media_publish`, { creation_id: steps.container });
  return published(String(res.id));
}

async function runDue(): Promise<boolean> {
  const rows = (await sql`
    update posts set status = 'working', locked_until = now() + interval '3 minutes'
    where id = (
      select id from posts
      where status in ('queued', 'scheduled', 'working') and next_run_at <= now()
        and (locked_until is null or locked_until < now())
      order by next_run_at limit 1 for update skip locked)
    returning *`) as PostRow[];
  const post = rows[0];
  if (!post) return false;
  try {
    const user = await loadUser(post.ig_user_id);
    if (!user) throw new PublishFailed("This Instagram account is no longer connected. Connect it again in Claude.");
    await advance(post, user);
  } catch (err) {
    const details = err instanceof InstagramError ? err.details : {};
    const httpStatus = Number(details.http_status ?? 0);
    const transient =
      !(err instanceof PublishFailed) &&
      (!(err instanceof InstagramError) ||
        !Object.keys(details).length ||
        httpStatus >= 500 ||
        TRANSIENT_CODES.has(Number(details.code)));
    const retry = transient && post.attempts + 1 < MAX_ATTEMPTS;
    log(retry ? "warn" : "error", "post_step_failed", { post_id: post.id, retry, message: errorMessage(err), ...details });
    if (retry) {
      await sql`
        update posts set attempts = attempts + 1, next_run_at = ${later(15 * 2 ** post.attempts)}, locked_until = null
        where id = ${post.id}`;
    } else {
      // Stories that already went out leave the draft, so pressing the button again posts only the rest.
      const out = (JSON.parse(post.steps) as Steps).part ?? 0;
      if (out) await dropMedia((await mediaOf(post.id)).slice(0, out));
      const known = err instanceof PublishFailed || err instanceof InstagramError;
      const reason = err instanceof PublishFailed ? errorMessage(err) : known ? `Instagram said: ${errorMessage(err).slice(0, 400)}` : "Something went wrong while posting. Please try again.";
      await sql`
        update posts set status = 'failed', next_run_at = null, locked_until = null, steps = '{}', updated_at = now(),
          error = ${out ? `${out} of your Stories went out. These did not. ${reason}` : reason}
        where id = ${post.id}`;
    }
  }
  return true;
}

async function dropMedia(items: MediaRow[]): Promise<void> {
  for (const item of items) {
    for (const key of [item.object_key, item.final_key]) {
      if (key) await sql`insert into media_trash (object_key) values (${key}) on conflict (object_key) do nothing`;
    }
    await sql`delete from post_media where id = ${item.id}`;
  }
}

async function cleanUp(): Promise<void> {
  const expired = (await sql`
    select id from posts where expires_at < now() and status in ('draft', 'failed', 'posted') limit 100`) as Array<{ id: string }>;
  for (const post of expired) {
    for (const item of await mediaOf(post.id)) {
      if (item.upload_id) await abortMultipart(item.object_key, item.upload_id).catch(() => undefined);
    }
    await trashMedia(post.id);
    await sql`delete from posts where id = ${post.id}`;
  }
  const trash = (await sql`select object_key from media_trash where delete_after < now() limit 200`) as Array<{ object_key: string }>;
  for (const { object_key } of trash) {
    await deleteObject(object_key);
    await sql`delete from media_trash where object_key = ${object_key}`;
  }
}

/** Keeps logins alive for people who schedule ahead and do not come back for weeks. */
async function refreshTokens(): Promise<void> {
  const users = (await sql`
    select ig_user_id, username, login_mode, token_enc, token_expires_at, token_refreshed_at from ig_users
    where login_mode = 'instagram' and token_expires_at between now() and now() + interval '14 days'`) as IgUser[];
  for (const user of users) await instagramTokenFor(user);
}

function loop(name: string, everyMs: number, job: () => Promise<unknown>): void {
  const run = async (): Promise<void> => {
    try {
      await job();
    } catch (err) {
      log("error", "background_job_failed", { job: name, message: errorMessage(err) });
    }
    setTimeout(run, everyMs);
  };
  setTimeout(run, Math.min(everyMs, 5_000));
}

export function startPublisher(): void {
  loop("publish", TICK_MS, async () => {
    while (await runDue());
  });
  loop("clean_up", 10 * 60_000, cleanUp);
  loop("refresh_tokens", 6 * 3_600_000, refreshTokens);
}
