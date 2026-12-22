// instagram-mcp/src/server/uploads.ts
// Uploads that continue where they stopped, following the tus 1.0 protocol (https://tus.io):
// HEAD tells the page how many bytes arrived, PATCH adds the next ones.
// Whole parts go to the bucket. The unfinished part waits in memory, so a restart costs at most one part.
import { PART_BYTES } from "./config";
import { sql } from "./db";
import { HttpError, SECURITY_HEADERS } from "./http";
import { errorMessage, log } from "./log";
import { PostError, type MediaRow } from "./posts";
import { finishMultipart, objectSize, putObject, putPart } from "./storage";

interface Tail {
  /** How many bytes were in the bucket when this tail began. */
  base: number;
  chunks: Uint8Array[];
  size: number;
  used: number;
  stop?: () => void;
}

const TUS = "1.0.0";
const QUIET_MS = 60_000;
const FORGET_MS = 15 * 60_000;
const tails = new Map<string, Tail>();
const turns = new Map<string, Promise<unknown>>();

/** One request at a time per file. */
export function inTurn<T>(id: string, job: () => Promise<T>): Promise<T> {
  const mine = (turns.get(id) ?? Promise.resolve()).catch(() => undefined).then(job);
  turns.set(id, mine);
  const leave = (): void => void (turns.get(id) === mine && turns.delete(id));
  mine.then(leave, leave);
  return mine;
}

/** Ends the request that is still sending this file. After a change of network the old connection can look alive for minutes. */
export const interrupt = (id: string): void => tails.get(id)?.stop?.();

export function forgetUpload(id: string): void {
  interrupt(id);
  tails.delete(id);
}

async function current(id: string): Promise<MediaRow> {
  const rows = (await sql`select * from post_media where id = ${id}`) as MediaRow[];
  if (!rows[0]) throw new HttpError(404, "That file is no longer here");
  return rows[0];
}

const partsOf = (item: MediaRow): Record<string, string> => JSON.parse(item.parts) as Record<string, string>;
const inBucket = (item: MediaRow): number => Math.min(Object.keys(partsOf(item)).length * PART_BYTES, Number(item.size));

function tailOf(item: MediaRow): Tail {
  const base = inBucket(item);
  const known = tails.get(item.id);
  // A tail that does not start where the bucket ends belongs to an older state: the page sends those bytes again.
  if (known?.base === base) return known;
  for (const [id, tail] of tails) if (!tail.stop && Date.now() - tail.used > FORGET_MS) tails.delete(id);
  const fresh: Tail = { base, chunks: [], size: 0, used: Date.now() };
  tails.set(item.id, fresh);
  return fresh;
}

const reply = (status: number, offset: number, size: number): Response =>
  new Response(null, {
    status,
    headers: {
      ...SECURITY_HEADERS, "cache-control": "no-store", "tus-resumable": TUS, "upload-offset": String(offset), "upload-length": String(size),
    },
  });

/** HEAD: how much of the file is here. */
export function uploadState(id: string): Promise<Response> {
  interrupt(id);
  return inTurn(id, async () => {
    const item = await current(id);
    const size = Number(item.size);
    if (item.ready) return reply(200, size, size);
    const tail = tailOf(item);
    return reply(200, tail.base + tail.size, size);
  });
}

async function patiently<T>(job: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await job();
    } catch (err) {
      log("warn", "storage_retry", { attempt, message: errorMessage(err) });
      if (attempt === 3) throw new HttpError(503, "The storage is not answering. Trying again.");
      await Bun.sleep(500 * attempt);
    }
  }
}

/** Moves the first bytes of the tail into the bucket as the next part. */
async function storePart(item: MediaRow, tail: Tail, length: number): Promise<void> {
  const all = Buffer.concat(tail.chunks);
  const part = Object.keys(partsOf(item)).length + 1;
  const etag = await patiently(() => putPart(item.object_key, item.upload_id!, part, all.subarray(0, length)));
  const parts = JSON.stringify({ ...partsOf(item), [part]: etag });
  await sql`update post_media set parts = ${parts} where id = ${item.id}`;
  item.parts = parts;
  tail.base = inBucket(item);
  tail.chunks = all.length > length ? [all.subarray(length)] : [];
  tail.size = all.length - length;
}

function checkKind(item: MediaRow, tail: Tail): void {
  if (tail.base > 0 || tail.size < 12) return;
  const b = Buffer.concat(tail.chunks).subarray(0, 12);
  const fine = item.kind === "photo"
    ? b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
    : ["ftyp", "moov", "mdat", "wide", "free", "skip"].includes(b.toString("latin1", 4, 8));
  if (fine) return;
  tails.delete(item.id);
  throw new PostError(item.kind === "photo" ? "This is not a photo" : "This is not an MP4 or MOV video");
}

/** PATCH: adds bytes. Whatever arrives before the connection breaks is kept. */
export function receiveBytes(id: string, req: Request): Promise<Response> {
  if (req.headers.get("tus-resumable") !== TUS) throw new HttpError(412, "Reload this page");
  if (req.headers.get("content-type") !== "application/offset+octet-stream") throw new HttpError(415, "Reload this page");
  interrupt(id);
  return inTurn(id, async () => {
    const item = await current(id);
    const size = Number(item.size);
    if (item.ready) return reply(409, size, size);
    const tail = tailOf(item);
    if (req.headers.get("upload-offset") !== String(tail.base + tail.size)) return reply(409, tail.base + tail.size, size);
    const full = (): boolean => Boolean(item.upload_id) && tail.size >= PART_BYTES;
    if (full()) await storePart(item, tail, PART_BYTES);

    const reader = req.body?.getReader();
    let stopped = false;
    const stop = new Promise<null>((resolve) => {
      tail.stop = () => {
        stopped = true;
        resolve(null);
      };
    });
    try {
      while (reader && !stopped) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const quiet = new Promise<null>((resolve) => (timer = setTimeout(resolve, QUIET_MS, null)));
        // A broken connection ends the reading early. That is normal: the page asks where to go on.
        const got = await Promise.race([reader.read().catch(() => null), stop, quiet]);
        clearTimeout(timer);
        if (stopped || !got || got.done) break;
        if (tail.base + tail.size + got.value.length > size) throw new PostError("This file changed while it was uploading. Add it again.");
        tail.chunks.push(got.value);
        tail.size += got.value.length;
        tail.used = Date.now();
        if (full()) {
          checkKind(item, tail);
          await storePart(item, tail, PART_BYTES);
        }
      }
      checkKind(item, tail);
    } finally {
      tail.stop = undefined;
      void reader?.cancel().catch(() => undefined);
    }
    return reply(204, tail.base + tail.size, size);
  });
}

/** Turns the arrived bytes into the finished file. Asking again after a lost answer is safe. */
export function finishUpload(id: string): Promise<void> {
  return inTurn(id, async () => {
    const item = await current(id);
    if (item.ready) return;
    const size = Number(item.size);
    const tail = tailOf(item);
    if (tail.base + tail.size !== size) throw new HttpError(409, "Part of the file is missing");
    if (!item.upload_id) {
      await patiently(() => putObject(item.object_key, Buffer.concat(tail.chunks), item.content_type));
    } else {
      while (tail.size) await storePart(item, tail, Math.min(tail.size, PART_BYTES));
      const parts = partsOf(item);
      const etags = Object.keys(parts).sort((a, b) => Number(a) - Number(b)).map((part) => parts[part]!);
      await patiently(async () => {
        try {
          await finishMultipart(item.object_key, item.upload_id!, etags);
        } catch (err) {
          // Joined before, and only the answer was lost.
          if ((await objectSize(item.object_key).catch(() => -1)) !== size) throw err;
        }
      });
    }
    await sql`update post_media set ready = true, upload_id = null where id = ${id}`;
    tails.delete(id);
  });
}
