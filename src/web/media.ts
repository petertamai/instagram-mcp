// instagram-mcp/src/web/media.ts
// Turns whatever the person picked into files Instagram accepts, on their own device.

export interface Prepared {
  kind: "photo" | "video";
  blob: Blob;
  type: string;
  width: number;
  height: number;
  duration?: number;
}

export class MediaProblem extends Error {}

const once = (target: EventTarget, good: string, bad: string, ms: number): Promise<boolean> =>
  new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    const end = (ok: boolean) => () => (clearTimeout(timer), resolve(ok));
    target.addEventListener(good, end(true), { once: true });
    target.addEventListener(bad, end(false), { once: true });
  });

export async function loadImage(src: string): Promise<HTMLImageElement> {
  const img = new Image();
  const loaded = once(img, "load", "error", 60_000);
  img.src = src;
  if (!(await loaded) || !img.naturalWidth) throw new MediaProblem("This photo can't be opened here. Try a JPG or PNG.");
  return img;
}

async function encode(canvas: HTMLCanvasElement): Promise<{ blob: Blob; width: number; height: number }> {
  for (const quality of [0.92, 0.82, 0.7]) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (blob && blob.size <= 7.5 * 1024 * 1024) return { blob, width: canvas.width, height: canvas.height };
  }
  throw new MediaProblem("This photo could not be prepared.");
}

function blank(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new MediaProblem("This photo could not be prepared.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = "high";
  return [canvas, ctx];
}

/** Draws the middle of an image so it covers the whole canvas. */
function cover(ctx: CanvasRenderingContext2D, img: HTMLImageElement): void {
  const { width, height } = ctx.canvas;
  const scale = Math.max(width / img.naturalWidth, height / img.naturalHeight);
  const [w, h] = [img.naturalWidth * scale, img.naturalHeight * scale];
  ctx.drawImage(img, (width - w) / 2, (height - h) / 2, w, h);
}

/**
 * Makes the JPEG Instagram gets, in the given shape (width divided by height). A whole photo is never cut:
 * space left over is filled with a soft copy of the photo itself.
 */
export async function toJpeg(
  img: HTMLImageElement, ratio: number, whole: boolean, maxWidth: number, maxHeight: number,
): Promise<{ blob: Blob; width: number; height: number }> {
  const [W, H] = [img.naturalWidth, img.naturalHeight];
  const grow = whole ? Math.max : Math.min;
  const [w, h] = [grow(W, H * ratio), grow(H, W / ratio)];
  const scale = Math.min(1, maxWidth / w, maxHeight / h);
  const [canvas, ctx] = blank(w * scale, h * scale);
  if (!whole) {
    cover(ctx, img);
    return encode(canvas);
  }
  if (Math.abs(W / H / ratio - 1) > 0.005) {
    // Shrunk to a few pixels and stretched back: a blur that works in every browser.
    const [tiny, small] = blank(ratio < 1 ? 14 : 14 * ratio, ratio < 1 ? 14 / ratio : 14);
    cover(small, img);
    ctx.drawImage(tiny, 0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(img, (canvas.width - W * scale) / 2, (canvas.height - H * scale) / 2, W * scale, H * scale);
  return encode(canvas);
}

/* Phones save the video index at the end of the file. Instagram asks for it at the start, so move it. */

const text = (view: DataView, at: number): string =>
  String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));

async function topLevel(file: Blob): Promise<Array<{ type: string; start: number; size: number }>> {
  const atoms: Array<{ type: string; start: number; size: number }> = [];
  let at = 0;
  while (at + 8 <= file.size && atoms.length < 100) {
    const view = new DataView(await file.slice(at, at + 16).arrayBuffer());
    let size = view.getUint32(0);
    if (size === 1 && view.byteLength >= 16) size = Number(view.getBigUint64(8));
    if (size === 0) size = file.size - at;
    if (size < 8 || at + size > file.size) break;
    atoms.push({ type: text(view, 4), start: at, size });
    at += size;
  }
  return atoms;
}

function shiftOffsets(view: DataView, start: number, end: number, by: number): boolean {
  let at = start;
  while (at + 8 <= end) {
    const size = view.getUint32(at);
    const type = text(view, at + 4);
    if (size < 8 || at + size > end) return false;
    if (type === "cmov") return false;
    if (["trak", "mdia", "minf", "stbl"].includes(type) && !shiftOffsets(view, at + 8, at + size, by)) return false;
    if (type === "stco" || type === "co64") {
      const count = view.getUint32(at + 12);
      const width = type === "stco" ? 4 : 8;
      if (16 + count * width > size) return false;
      for (let i = 0; i < count; i++) {
        const p = at + 16 + i * width;
        if (width === 4) {
          const value = view.getUint32(p) + by;
          if (value > 0xffffffff) return false;
          view.setUint32(p, value);
        } else view.setBigUint64(p, view.getBigUint64(p) + BigInt(by));
      }
    }
    at += size;
  }
  return true;
}

export async function fastStart(file: Blob): Promise<Blob> {
  const atoms = await topLevel(file);
  const moov = atoms.find((atom) => atom.type === "moov");
  const mdat = atoms.find((atom) => atom.type === "mdat");
  // Only the plain phone layout is touched: everything after the index would shift differently otherwise.
  if (!moov || !mdat || moov.start < mdat.start || atoms.some((a) => a.type === "moof")) return file;
  if (atoms.some((a) => a.type === "mdat" && a.start > moov.start) || moov.size > 64 * 1024 * 1024) return file;
  const buffer = await file.slice(moov.start, moov.start + moov.size).arrayBuffer();
  if (!shiftOffsets(new DataView(buffer), 8, buffer.byteLength, moov.size)) return file;
  const first = atoms[0]!;
  const head = first.type === "ftyp" ? first.size : 0;
  return new Blob([file.slice(0, head), buffer, file.slice(head, moov.start), file.slice(moov.start + moov.size)], {
    type: file.type,
  });
}

const VIDEO_NAME = /\.(mp4|m4v|mov)$/i;

async function prepareVideo(file: File): Promise<Prepared> {
  if (!/^video\/(mp4|quicktime|x-m4v)$/.test(file.type) && !VIDEO_NAME.test(file.name)) {
    throw new MediaProblem("This kind of video is not supported. Use an MP4 or MOV.");
  }
  if (file.size > 300 * 1024 * 1024) throw new MediaProblem("This video is too big. The limit is 300 MB.");
  const video = document.createElement("video");
  video.preload = "metadata";
  video.muted = true;
  const url = URL.createObjectURL(file);
  try {
    const loaded = once(video, "loadedmetadata", "error", 30_000);
    video.src = url;
    if (!(await loaded) || !video.videoWidth) {
      throw new MediaProblem("This video can't be opened in this browser. Try from your phone, or save it as MP4.");
    }
    if (video.duration < 3) throw new MediaProblem("This video is too short. It needs at least 3 seconds.");
    if (video.duration > 900) throw new MediaProblem("This video is too long. The limit is 15 minutes.");
    if (video.videoWidth > 1920) {
      throw new MediaProblem("This video is too large for Instagram. Save it as 1080p and add it again.");
    }
    return {
      kind: "video",
      blob: await fastStart(file),
      type: file.type === "video/quicktime" || /\.mov$/i.test(file.name) ? "video/quicktime" : "video/mp4",
      width: video.videoWidth,
      height: video.videoHeight,
      duration: video.duration,
    };
  } finally {
    video.removeAttribute("src");
    URL.revokeObjectURL(url);
  }
}

export async function prepare(file: File): Promise<Prepared> {
  if (file.type.startsWith("video/") || VIDEO_NAME.test(file.name)) return prepareVideo(file);
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const out = await toJpeg(img, img.naturalWidth / img.naturalHeight, false, 2160, 2700);
    return { kind: "photo", type: "image/jpeg", ...out };
  } finally {
    URL.revokeObjectURL(url);
  }
}
