// instagram-mcp/src/server/posts.ts
// Drafts behind private links: what a post holds and the endpoints the post page calls.
import {
  CAPTION_MAX, DRAFT_TTL_DAYS, HASHTAG_MAX, MAX_ITEMS, MAX_OPEN_POSTS, MAX_PHOTO_BYTES, MAX_SCHEDULE_DAYS,
  MAX_VIDEO_BYTES, MENTION_MAX, PART_BYTES, PUBLIC_URL,
} from "./config";
import { decryptSecret, encryptSecret, randomToken, sha256Hex } from "./crypto";
import { sql, trashMedia } from "./db";
import { HttpError, json, readBody, SECURITY_HEADERS } from "./http";
import { graph, instagramTokenFor, type IgUser } from "./instagram";
import { errorMessage, log } from "./log";
import { abortMultipart, finishMultipart, getObject, presignedUrl, putObject, putPart, startMultipart } from "./storage";

export type PostStatus = "draft" | "queued" | "scheduled" | "working" | "posted" | "failed";
const SHAPES = ["auto", "portrait", "square", "wide"] as const;
export type Shape = (typeof SHAPES)[number];
export const FORMATS = ["post", "reel", "story"] as const;
export type Format = (typeof FORMATS)[number];

export interface PostRow {
  id: string;
  link_enc: string;
  ig_user_id: string;
  status: PostStatus;
  caption: string;
  shape: Shape;
  format: Format;
  publish_at: Date | null;
  steps: string;
  attempts: number;
  error: string | null;
  ig_media_id: string | null;
  permalink: string | null;
  posted_at: Date | null;
  expires_at: Date;
  created_at: Date;
}

export interface MediaRow {
  id: string;
  post_id: string;
  position: number;
  kind: "photo" | "video";
  content_type: string;
  size: number | string;
  width: number;
  height: number;
  duration: number | null;
  object_key: string;
  final_key: string | null;
  upload_id: string | null;
  parts: string;
  ready: boolean;
}

export class PostError extends Error {}

const DAY_MS = 86_400_000;
/** Time to press Undo after tapping Post now. */
export const UNDO_MS = 16_000;
/** Instagram needs time to process a file, so scheduled posts are prepared a little early. */
const PREPARE_EARLY_MS = 5 * 60_000;
/** Cameras round up, so a "60 second" video is often a little longer. */
const STORY_SECONDS = 60.5;
const STORY_VIDEO_BYTES = 100 * 1024 * 1024;
const iso = (value: Date | null): string | null => (value ? new Date(value).toISOString() : null);
export const linkFor = (post: { link_enc: string }): string => `${PUBLIC_URL}/p/${decryptSecret(post.link_enc)}`;

export function checkCaption(caption: string): string {
  const text = caption.replace(/\r\n/g, "\n").trimEnd();
  if ([...text].length > CAPTION_MAX) throw new PostError(`The caption is too long. Instagram allows ${CAPTION_MAX} characters.`);
  if ((text.match(/#[\p{L}\p{N}_]+/gu) ?? []).length > HASHTAG_MAX) {
    throw new PostError(`There are too many hashtags. Instagram allows ${HASHTAG_MAX}.`);
  }
  if ((text.match(/(?<![\p{L}\p{N}_.])@[\p{L}\p{N}_.]+/gu) ?? []).length > MENTION_MAX) {
    throw new PostError(`There are too many @ mentions. Instagram allows ${MENTION_MAX}.`);
  }
  return text;
}

export function checkTime(value: string): Date {
  if (!/(Z|[+-]\d{2}:?\d{2})$/.test(value)) {
    throw new PostError("The time needs a time zone, for example 2027-01-15T09:00:00+07:00");
  }
  const time = new Date(value);
  if (Number.isNaN(time.getTime())) throw new PostError("That is not a valid date and time");
  if (time.getTime() < Date.now() + 60_000) throw new PostError("That time has already passed. Pick a later one.");
  if (time.getTime() > Date.now() + MAX_SCHEDULE_DAYS * DAY_MS) {
    throw new PostError(`Pick a time within the next ${MAX_SCHEDULE_DAYS} days.`);
  }
  return time;
}

export async function createPost(igUserId: string, caption: string, publishAt: Date | null, format: Format): Promise<PostRow> {
  const open = (await sql`
    select count(*)::int as n from posts
    where ig_user_id = ${igUserId} and status <> 'posted' and expires_at > now()`) as Array<{ n: number }>;
  if ((open[0]?.n ?? 0) >= MAX_OPEN_POSTS) {
    throw new PostError(`There are already ${MAX_OPEN_POSTS} unfinished posts. Delete some with delete_post first.`);
  }
  const link = randomToken(24);
  const expires = new Date(Math.max(Date.now(), publishAt?.getTime() ?? 0) + DRAFT_TTL_DAYS * DAY_MS);
  const rows = (await sql`
    insert into posts (id, link_hash, link_enc, ig_user_id, caption, publish_at, format, expires_at)
    values (${randomToken(9)}, ${sha256Hex(link)}, ${encryptSecret(link)}, ${igUserId}, ${caption}, ${publishAt}, ${format}, ${expires})
    returning *`) as PostRow[];
  return rows[0]!;
}

export async function mediaOf(postId: string): Promise<MediaRow[]> {
  return (await sql`select * from post_media where post_id = ${postId} order by position, created_at`) as MediaRow[];
}

export function publicPost(post: PostRow, media: MediaRow[]) {
  return {
    id: post.id,
    status: post.status,
    caption: post.caption,
    shape: post.shape,
    format: post.format,
    publish_at: iso(post.publish_at),
    error: post.error,
    permalink: post.permalink,
    posted_at: iso(post.posted_at),
    media: media.map((item) => ({
      id: item.id,
      kind: item.kind,
      width: item.width,
      height: item.height,
      duration: item.duration,
      ready: item.ready,
    })),
  };
}

/** Moves a finished draft into the publishing queue. */
export async function queuePost(post: PostRow, when: Date | null): Promise<void> {
  checkCaption(post.caption);
  const media = await mediaOf(post.id);
  if (!media.length) throw new PostError("Add a photo or a video first.");
  if (media.some((item) => !item.ready)) throw new PostError("A file is still uploading. Wait a moment and try again.");
  if (post.format === "reel" && (media.length > 1 || media[0]!.kind !== "video")) throw new PostError("A Reel is one video.");
  if (post.format === "story") {
    for (const item of media) {
      if (item.kind !== "video") continue;
      if ((item.duration ?? 0) > STORY_SECONDS) throw new PostError("A Story video can be 60 seconds at most.");
      if (Number(item.size) > STORY_VIDEO_BYTES) throw new PostError("This video is too big for a Story. The limit is 100 MB.");
    }
  }
  const now = Date.now();
  const runAt = when ? new Date(Math.max(now, when.getTime() - PREPARE_EARLY_MS)) : new Date(now + UNDO_MS);
  const expires = new Date((when?.getTime() ?? now) + DRAFT_TTL_DAYS * DAY_MS);
  const rows = (await sql`
    update posts set status = ${when ? "scheduled" : "queued"}, publish_at = ${when}, next_run_at = ${runAt},
      steps = '{}', attempts = 0, error = null, locked_until = null, expires_at = ${expires}, updated_at = now()
    where id = ${post.id} and status in ('draft', 'failed') returning id`) as unknown[];
  if (!rows.length) throw new PostError("This post is already on its way.");
  log("info", "post_queued", { post_id: post.id, scheduled: Boolean(when), items: media.length });
}

/** Takes a waiting post back to draft. Impossible once publishing has started. */
export async function unqueuePost(postId: string): Promise<boolean> {
  const rows = (await sql`
    update posts set status = 'draft', next_run_at = null, steps = '{}', updated_at = now()
    where id = ${postId} and status in ('queued', 'scheduled') returning id`) as unknown[];
  return rows.length > 0;
}

export async function deletePost(postId: string): Promise<boolean> {
  // Take the post out of the queue first, so the worker cannot pick it up halfway through.
  const rows = (await sql`
    update posts set status = 'draft', next_run_at = null
    where id = ${postId} and status <> 'working' returning id`) as unknown[];
  if (!rows.length) return false;
  await trashMedia(postId);
  await sql`delete from posts where id = ${postId}`;
  return true;
}

/* The page's endpoints. The unguessable link is the only key: it opens one post and nothing else. */

export async function loadByLink(link: string): Promise<PostRow | null> {
  if (!/^[A-Za-z0-9_-]{32}$/.test(link)) return null;
  const rows = (await sql`
    select * from posts where link_hash = ${sha256Hex(link)} and (expires_at > now() or status = 'posted')`) as PostRow[];
  return rows[0] ?? null;
}

export async function loadUser(igUserId: string): Promise<IgUser | null> {
  const rows = (await sql`
    select ig_user_id, username, login_mode, token_enc, token_expires_at, token_refreshed_at
    from ig_users where ig_user_id = ${igUserId}`) as IgUser[];
  return rows[0] ?? null;
}

const fail = (message: string, status = 400): Response => json({ error: message }, status);

async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const value = JSON.parse(await readBody(req));
    if (value && typeof value === "object" && !Array.isArray(value)) return value;
  } catch (err) {
    if (err instanceof HttpError) throw err;
  }
  throw new PostError("The request could not be read");
}

async function readBytes(req: Request, max: number): Promise<Uint8Array> {
  if (Number(req.headers.get("content-length") ?? "0") > max) throw new HttpError(413, "That file is too big");
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (!bytes.length) throw new PostError("The file arrived empty");
  if (bytes.length > max) throw new HttpError(413, "That file is too big");
  return bytes;
}

const isJpeg = (b: Uint8Array): boolean => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
const isVideo = (b: Uint8Array): boolean =>
  ["ftyp", "moov", "mdat", "wide", "free", "skip"].includes(String.fromCharCode(...b.slice(4, 8)));

const avatars = new Map<string, { at: number; type: string; body: ArrayBuffer }>();

async function avatar(post: PostRow): Promise<Response> {
  let hit = avatars.get(post.ig_user_id);
  if (!hit || Date.now() - hit.at > 6 * 3_600_000) {
    const user = await loadUser(post.ig_user_id);
    if (!user) return fail("Not found", 404);
    const api = { token: await instagramTokenFor(user), mode: user.login_mode };
    const path = user.login_mode === "unified" ? user.ig_user_id : "me";
    const profile = await graph(api, "GET", path, { fields: "profile_picture_url" });
    if (!profile?.profile_picture_url) return fail("Not found", 404);
    const res = await fetch(String(profile.profile_picture_url), { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return fail("Not found", 404);
    if (avatars.size > 500) avatars.clear();
    hit = { at: Date.now(), type: res.headers.get("content-type") ?? "image/jpeg", body: await res.arrayBuffer() };
    if (!/^image\/(jpeg|png|webp)/.test(hit.type)) return fail("Not found", 404);
    avatars.set(post.ig_user_id, hit);
  }
  return new Response(hit.body, {
    headers: { ...SECURITY_HEADERS, "content-type": hit.type, "cache-control": "private, max-age=3600" },
  });
}

async function addMedia(post: PostRow, body: Record<string, unknown>): Promise<Response> {
  const kind = body.kind === "video" ? "video" : "photo";
  const num = (key: string, max: number): number => {
    const value = Number(body[key]);
    if (!Number.isFinite(value) || value <= 0 || value > max) throw new PostError("This file could not be read");
    return value;
  };
  const size = Math.floor(num("size", Number.MAX_SAFE_INTEGER));
  if (kind === "photo" && size > MAX_PHOTO_BYTES) throw new PostError("This photo is too big. The limit is 8 MB.");
  if (kind === "video" && size > MAX_VIDEO_BYTES) throw new PostError("This video is too big. The limit is 300 MB.");
  const width = Math.round(num("width", 20_000));
  const height = Math.round(num("height", 20_000));
  const duration = kind === "video" ? num("duration", 100_000) : null;
  if (duration !== null && duration < 3) throw new PostError("This video is too short. It needs at least 3 seconds.");
  if (duration !== null && duration > 900) throw new PostError("This video is too long. The limit is 15 minutes.");
  if (kind === "video" && width > 1920) throw new PostError("This video is too large for Instagram. Save it as 1080p and add it again.");
  const contentType = kind === "photo" ? "image/jpeg" : body.type === "video/quicktime" ? "video/quicktime" : "video/mp4";
  const id = randomToken(12);
  const key = `posts/${post.id}/${id}.${kind === "photo" ? "jpg" : contentType === "video/mp4" ? "mp4" : "mov"}`;
  const uploadId = size > PART_BYTES ? await startMultipart(key, contentType) : null;
  const rows = (await sql`
    insert into post_media (id, post_id, position, kind, content_type, size, width, height, duration, object_key, upload_id)
    select ${id}, ${post.id}, coalesce(max(position), 0) + 1, ${kind}, ${contentType}, ${size}, ${width}, ${height},
           ${duration}, ${key}, ${uploadId}
    from post_media where post_id = ${post.id} having count(*) < ${MAX_ITEMS} returning id`) as unknown[];
  if (!rows.length) {
    if (uploadId) await abortMultipart(key, uploadId).catch(() => undefined);
    throw new PostError(`A post can hold ${MAX_ITEMS} photos and videos.`);
  }
  return json({ id, part_bytes: PART_BYTES }, 201);
}

async function receivePart(item: MediaRow, part: number, req: Request): Promise<Response> {
  if (item.ready) return json({ ok: true });
  const total = Math.ceil(Number(item.size) / PART_BYTES);
  if (part < 1 || part > total) throw new PostError("Unexpected part");
  const expected = part === total ? Number(item.size) - PART_BYTES * (total - 1) : PART_BYTES;
  const bytes = await readBytes(req, PART_BYTES);
  if (bytes.length !== expected) throw new PostError("Part of the file is missing. Try again.");
  if (part === 1 && !(item.kind === "photo" ? isJpeg(bytes) : isVideo(bytes))) {
    throw new PostError(item.kind === "photo" ? "This is not a photo" : "This is not an MP4 or MOV video");
  }
  if (!item.upload_id) {
    await putObject(item.object_key, bytes, item.content_type);
    await sql`update post_media set ready = true where id = ${item.id}`;
    return json({ ok: true, ready: true });
  }
  const etag = await putPart(item.object_key, item.upload_id, part, bytes);
  await sql`
    update post_media set parts = (parts::jsonb || jsonb_build_object(${String(part)}::text, ${etag}::text))::text
    where id = ${item.id}`;
  return json({ ok: true });
}

async function finishMedia(item: MediaRow): Promise<Response> {
  if (item.ready) return json({ ok: true });
  if (!item.upload_id) throw new PostError("The file has not arrived yet");
  const parts = JSON.parse(item.parts) as Record<string, string>;
  const total = Math.ceil(Number(item.size) / PART_BYTES);
  const etags: string[] = [];
  for (let i = 1; i <= total; i++) {
    const etag = parts[String(i)];
    if (!etag) throw new PostError("Part of the file is missing. Try again.");
    etags.push(etag);
  }
  await finishMultipart(item.object_key, item.upload_id, etags);
  await sql`update post_media set ready = true, upload_id = null where id = ${item.id}`;
  return json({ ok: true });
}

async function removeMedia(item: MediaRow): Promise<Response> {
  if (item.upload_id) await abortMultipart(item.object_key, item.upload_id).catch(() => undefined);
  for (const key of [item.object_key, item.final_key]) {
    if (key) await sql`insert into media_trash (object_key) values (${key}) on conflict (object_key) do nothing`;
  }
  await sql`delete from post_media where id = ${item.id}`;
  return json({ ok: true });
}

async function viewMedia(item: MediaRow): Promise<Response> {
  if (!item.ready) return fail("Not ready", 404);
  if (item.kind === "video") {
    return new Response(null, {
      status: 302,
      headers: { ...SECURITY_HEADERS, location: presignedUrl(item.object_key, 3600), "cache-control": "no-store" },
    });
  }
  // Photos come through this server so the page can crop them on a canvas.
  const res = await getObject(item.object_key);
  return new Response(res.body, {
    headers: { ...SECURITY_HEADERS, "content-type": "image/jpeg", "cache-control": "private, max-age=86400" },
  });
}

async function routePost(req: Request, post: PostRow, path: string[]): Promise<Response> {
  const [first = "", id = "", action = "", part = ""] = path;
  const method = req.method;
  if (method === "GET" && first === "state") return json(publicPost(post, await mediaOf(post.id)));
  if (method === "GET" && first === "avatar") return avatar(post);
  if (method === "POST" && first === "undo") {
    if (!(await unqueuePost(post.id))) throw new PostError("It is too late to undo. The post is already on its way.");
    return json({ ok: true });
  }
  if (first === "media" && id && !action && method === "GET") {
    const item = (await mediaOf(post.id)).find((row) => row.id === id);
    return item ? viewMedia(item) : fail("Not found", 404);
  }

  if (post.status !== "draft" && post.status !== "failed") throw new PostError("This post can no longer be changed here.");

  if (method === "POST" && first === "save") {
    const body = await readJson(req);
    if (typeof body.caption !== "string" || body.caption.length > 10_000) throw new PostError("The caption could not be saved");
    const format = FORMATS.find((name) => name === body.format) ?? post.format;
    const shape = SHAPES.find((name) => name === body.shape) ?? post.shape;
    const when = typeof body.when === "string" ? checkTime(body.when) : null;
    await sql`
      update posts set caption = ${body.caption}, format = ${format}, shape = ${shape}, publish_at = ${when}, updated_at = now()
      where id = ${post.id} and status in ('draft', 'failed')`;
    return json({ ok: true });
  }
  if (method === "POST" && first === "order") {
    const ids = (await readJson(req)).ids;
    if (!Array.isArray(ids) || ids.length > MAX_ITEMS) throw new PostError("The order could not be saved");
    for (const [index, mediaId] of ids.entries()) {
      await sql`update post_media set position = ${index + 1} where id = ${String(mediaId)} and post_id = ${post.id}`;
    }
    return json({ ok: true });
  }
  if (method === "POST" && first === "publish") {
    const body = await readJson(req);
    const caption = checkCaption(typeof body.caption === "string" ? body.caption : post.caption);
    const when = typeof body.when === "string" ? checkTime(body.when) : null;
    const shape = SHAPES.find((name) => name === body.shape) ?? "auto";
    const format = FORMATS.find((name) => name === body.format) ?? "post";
    await sql`update posts set caption = ${caption}, shape = ${shape}, format = ${format} where id = ${post.id}`;
    await queuePost({ ...post, caption, format }, when);
    return json({ ok: true, undo_ms: when ? null : UNDO_MS });
  }
  if (method === "POST" && first === "media" && !id) return addMedia(post, await readJson(req));
  if (first === "media" && id) {
    const item = (await mediaOf(post.id)).find((row) => row.id === id);
    if (!item) return fail("That file is no longer here", 404);
    if (method === "PUT" && action === "part") return receivePart(item, Number(part), req);
    if (method === "POST" && action === "done") return finishMedia(item);
    if (method === "POST" && action === "remove") return removeMedia(item);
    if (method === "PUT" && action === "final" && item.kind === "photo") {
      const bytes = await readBytes(req, MAX_PHOTO_BYTES);
      if (!isJpeg(bytes)) throw new PostError("This is not a photo");
      const key = item.object_key.replace(/\.jpg$/, "-post.jpg");
      await putObject(key, bytes, "image/jpeg");
      await sql`update post_media set final_key = ${key} where id = ${item.id}`;
      return json({ ok: true });
    }
  }
  return fail("Not found", 404);
}

export async function handlePostApi(req: Request, link: string, path: string[]): Promise<Response> {
  const post = await loadByLink(link);
  if (!post) return fail("This link has expired. Ask Claude for a new one.", 404);
  try {
    return await routePost(req, post, path);
  } catch (err) {
    if (err instanceof PostError) return fail(err.message);
    if (err instanceof HttpError) return fail(err.message, err.status);
    log("error", "post_api_failed", { post_id: post.id, path: path[0], message: errorMessage(err) });
    return fail("Something went wrong. Please try again.", 500);
  }
}
