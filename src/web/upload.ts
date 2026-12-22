// instagram-mcp/src/web/upload.ts
// Gets a file to the server on any connection. tus-js-client continues from the exact byte the server has;
// this file decides when to try again, how big the pieces are, and keeps a copy for after a reload.
/*! Includes tus-js-client, Copyright (c) 2015-2025 Transloadit Ltd and contributors, MIT licence, https://github.com/tus/tus-js-client */
import { DetailedError, Upload } from "tus-js-client";

/** The server said no. Trying again would not help. */
export class ApiError extends Error {
  constructor(message: string, public status = 0) {
    super(message);
  }
}

/* Waiting */

const LONGEST_WAIT = 15_000;

/** Waits longer after every failure, and stops waiting the moment the internet or the page comes back. */
export function pause(failures: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const wake = (): void => {
      if (document.visibilityState === "visible") done();
    };
    const done = (): void => {
      clearTimeout(timer);
      removeEventListener("online", done);
      document.removeEventListener("visibilitychange", wake);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, Math.min(LONGEST_WAIT, 500 * 2 ** Math.min(failures, 6)));
    addEventListener("online", done);
    document.addEventListener("visibilitychange", wake);
    signal?.addEventListener("abort", done);
  });
}

/** Worth another try: no answer at all, a server that is busy or restarting, or a page that needs its password again. */
export const passing = (status: number): boolean => !status || status >= 500 || [401, 408, 409, 423, 425, 429].includes(status);

/* Sending */

const KB = 1024;
const SMALLEST = 64 * KB;
const LARGEST = 8 * KB * KB;
const PIECE_MS = 8_000;
const STALL_MS = 45_000;
let piece = 512 * KB;

class Stalled extends Error {}

function refusal(err: Error): ApiError {
  const answer = err instanceof DetailedError ? err.originalResponse : null;
  let message = "";
  try {
    message = (JSON.parse(answer?.getBody() ?? "") as { error?: string }).error ?? "";
  } catch {
    // An answer to HEAD has no words in it.
  }
  return new ApiError(message || "This file is no longer here. Reload the page and add it again.", answer?.getStatus() ?? 0);
}

/** One connection. A new Upload every time: a late error from an old one must not touch the next. */
function connect(url: string, blob: Blob, signal: AbortSignal, onBytes: (sent: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    let moved = Date.now();
    let began = Date.now();
    const settle = (err?: Error): void => {
      clearInterval(watch);
      removeEventListener("online", reconnect);
      signal.removeEventListener("abort", quit);
      void upload.abort();
      if (err) reject(err);
      else resolve();
    };
    const upload = new Upload(blob, {
      uploadUrl: url,
      chunkSize: piece,
      retryDelays: null,
      storeFingerprintForResuming: false,
      onProgress: (sent) => {
        moved = Date.now();
        onBytes(sent);
      },
      onChunkComplete: (size) => {
        const speed = size / Math.max(1, Date.now() - began);
        began = Date.now();
        piece = Math.round(Math.max(SMALLEST, Math.min(LARGEST, piece * 2, speed * PIECE_MS)));
        upload.options.chunkSize = piece;
      },
      onSuccess: () => settle(),
      // Read the answer first: closing a finished request wipes its status and text.
      onError: (err) => settle(refusal(err)),
    });
    const quit = (): void => settle(new Stalled());
    // Back online usually means another network: the old connection is dead even if it does not say so.
    const reconnect = quit;
    const watch = setInterval(() => Date.now() - moved > STALL_MS && quit(), 1_000);
    addEventListener("online", reconnect);
    signal.addEventListener("abort", quit);
    upload.start();
  });
}

const readable = (blob: Blob): Promise<boolean> => blob.slice(-1).arrayBuffer().then((bytes) => bytes.byteLength > 0, () => false);

export interface Delivery {
  id: string;
  url: string;
  blob: Blob;
  signal: AbortSignal;
  onBytes(sent: number): void;
  /** Called when the connection is gone (with the last status, 0 for none) and when it works again. */
  onWaiting(waiting: boolean, status: number): void;
}

/** Ends when every byte is on the server, when it is called off, or when the server refuses the file. */
export async function deliver({ id, url, blob, signal, onBytes, onWaiting }: Delivery): Promise<void> {
  let source = blob;
  for (let failures = 0; !signal.aborted; failures++) {
    let from = -1;
    let moved = false;
    try {
      await connect(url, source, signal, (sent) => {
        onBytes(sent);
        if (from < 0) from = sent;
        if (sent <= from) return;
        moved = true;
        onWaiting(false, 200);
      });
      return;
    } catch (err) {
      if (signal.aborted) return;
      const status = err instanceof ApiError ? err.status : 0;
      if (!passing(status)) throw err;
      // Bytes got through before the break, so the connection is only shaky: go on at once, without a word.
      // 409 is the same break: browsers resend a cut request by themselves and the server already has a part of it.
      const shaky = moved && (!status || status === 409);
      if (shaky) failures = 0;
      piece = Math.max(SMALLEST, Math.round(piece / 2));
      // Phones can take a picked file away again, for example one that lives in the cloud.
      if (!(await readable(source))) {
        const copy = await recall(id);
        if (!copy) throw new ApiError("Your phone no longer gives access to this file. Add it again.");
        source = copy.blob;
      }
      if (!shaky) onWaiting(true, status);
      await pause(failures, signal);
    }
  }
}

/** Two tabs with the same post must not send the same file at once. */
export function alone<T>(id: string, job: () => Promise<T>): Promise<T> {
  return navigator.locks ? (navigator.locks.request(`igmcp-${id}`, job) as Promise<T>) : job();
}

/** Keeps the screen on while files are on their way: a locked phone stops the upload. */
let lamp: WakeLockSentinel | null = null;
let wanted = false;
export function stayAwake(on: boolean): void {
  if (wanted === on) return;
  wanted = on;
  void light();
}
async function light(): Promise<void> {
  if (!wanted) {
    await lamp?.release().catch(() => undefined);
    lamp = null;
  } else if (document.visibilityState === "visible" && navigator.wakeLock) {
    lamp = await navigator.wakeLock.request("screen").catch(() => null);
    if (!wanted) await light();
  }
}
document.addEventListener("visibilitychange", () => wanted && void light());

/* The copy kept in this browser until the file is on the server */

export interface Kept {
  id: string; post: string; at: number; blob: Blob; type: string; kind: "photo" | "video"; width: number; height: number; duration: number;
}
const KEEP_MS = 7 * 86_400_000;

function store<T>(mode: IDBTransactionMode, job: (files: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    // Some private windows never answer.
    setTimeout(reject, 60_000);
    const opening = indexedDB.open("igmcp", 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore("files", { keyPath: "id" });
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const work = db.transaction("files", mode);
      const request = job(work.objectStore("files"));
      work.oncomplete = () => {
        db.close();
        resolve(request.result);
      };
      work.onerror = work.onabort = () => {
        db.close();
        reject(work.error);
      };
    };
  });
}

/** Best effort: without room for the copy the upload still works, only a reload would need the file again. */
export async function keep(file: Omit<Kept, "at">): Promise<boolean> {
  const copy: Kept = { ...file, at: Date.now() };
  // Writing a big video takes seconds. A line without the file comes first, so a reload in between can say what is missing.
  await store("readwrite", (files) => files.add({ ...copy, blob: undefined })).catch(() => undefined);
  return store("readwrite", (files) => files.put(copy)).then(() => true, () => false);
}
export const release = (id: string): Promise<unknown> => store("readwrite", (files) => files.delete(id)).catch(() => undefined);
async function everything(): Promise<Kept[]> {
  const slow = new Promise<Kept[]>((resolve) => setTimeout(resolve, 4_000, []));
  return Promise.race([store<Kept[]>("readonly", (files) => files.getAll()).catch(() => []), slow]);
}
export const recall = async (id: string): Promise<Kept | undefined> => {
  const kept = (await everything()).find((file) => file.id === id);
  return kept?.blob && (await readable(kept.blob)) ? kept : undefined;
};
/** The files of one post that were still on their way, oldest first, and the ids of those without a copy. Copies nobody came back to are deleted. */
export async function unfinished(post: string): Promise<{ mine: Kept[]; gone: string[] }> {
  const mine: Kept[] = [];
  const gone: string[] = [];
  for (const kept of (await everything()).sort((a, b) => a.at - b.at)) {
    if (Date.now() - kept.at > KEEP_MS) void release(kept.id);
    else if (kept.post !== post) continue;
    else if (kept.blob && (await readable(kept.blob))) mine.push(kept);
    else {
      gone.push(kept.id);
      void release(kept.id);
    }
  }
  return { mine, gone };
}
