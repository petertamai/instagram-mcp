// instagram-mcp/src/web/compose.client.ts
// The post page: add photos or a video, write the caption, choose when, press one button.
import { EMOJI } from "./emoji";
import { loadImage, MediaProblem, prepare, toJpeg, type Prepared } from "./media";

type Status = "draft" | "queued" | "scheduled" | "working" | "posted" | "failed";
type Shape = "auto" | "portrait" | "square" | "wide";
interface ServerMedia { id: string; kind: "photo" | "video"; width: number; height: number; ready: boolean }
interface ServerPost {
  status: Status; caption: string; shape: Shape; publish_at: string | null; error: string | null; permalink: string | null; media: ServerMedia[];
}
interface Item {
  key: number; id: string | null; kind: "photo" | "video"; width: number; height: number; src: string; progress: number; removed: boolean;
}

const CAPTION_MAX = 2200;
const MAX_ITEMS = 10;
const app = document.getElementById("app")!;
const boot = JSON.parse(app.dataset.boot!) as { base: string; username: string; post: ServerPost };
let post = boot.post;
let nextKey = 1;
let items: Item[] = [];
let current = 0;
let shape: Shape = post.shape;
let later = Boolean(post.publish_at && Date.parse(post.publish_at) > Date.now() + 60_000);
let busy = false;
let sending = false;
let poll: ReturnType<typeof setTimeout> | undefined;

const svg = (path: string): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const I = {
  photo: svg('<rect x="3" y="4" width="18" height="16" rx="3.5"/><path d="M12 8.5v7M8.5 12h7"/>'),
  tick: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  left: svg('<path d="M15 5l-7 7 7 7"/>'),
  right: svg('<path d="M9 5l7 7-7 7"/>'),
  bin: svg('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'),
};

/* Talking to the server */

class ApiError extends Error {}

async function api<T>(path: string, method: "GET" | "POST" = "GET", body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${boot.base}/${path}`, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("No internet connection. Check it and try again.");
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new ApiError(data.error ?? "Something went wrong. Please try again.");
  return data;
}

function send(path: string, blob: Blob, onProgress: (loaded: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", `${boot.base}/${path}`);
    xhr.setRequestHeader("content-type", "application/octet-stream");
    xhr.timeout = 180_000;
    xhr.upload.onprogress = (event) => onProgress(event.loaded);
    xhr.onload = () => {
      if (xhr.status < 300) return resolve();
      let message = "";
      try {
        message = (JSON.parse(xhr.responseText) as { error?: string }).error ?? "";
      } catch {
        // Not JSON: a proxy or network page. Treated as a temporary failure below.
      }
      reject(xhr.status >= 400 && xhr.status < 500 && xhr.status !== 429 && message ? new ApiError(message) : new Error("retry"));
    };
    xhr.onerror = xhr.ontimeout = () => reject(new Error("retry"));
    xhr.send(blob);
  });
}

async function sendPatiently(path: string, blob: Blob, onProgress: (loaded: number) => void): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await send(path, blob, onProgress);
    } catch (err) {
      if (err instanceof ApiError) throw err;
      if (attempt >= 5) throw new ApiError("The upload stopped. Check your internet and add the file again.");
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
    }
  }
}

/* The editing screen */

let el: Record<
  "file" | "add" | "frame" | "reel" | "count" | "strip" | "tools" | "shape" | "text" | "left" | "emoji" | "smile" | "pick" | "date" | "time" | "hint" | "go" | "alert" | "filled",
  HTMLElement
>;
const $ = <T extends HTMLElement>(name: keyof typeof el): T => el[name] as T;

const who = `<div class="igmcp-who"><span class="igmcp-who__pic"></span><span class="igmcp-who__name"></span></div>`;

function mountEditor(): void {
  clearTimeout(poll);
  app.innerHTML = `${who}
<main class="igmcp-post">
<section aria-label="Photos and video">
  <input data-el="file" type="file" accept="image/*,video/mp4,video/quicktime,.mov,.heic,.heif" multiple hidden>
  <button class="igmcp-add" type="button" data-el="add">${I.photo}<span>Add photos<br>or a video</span></button>
  <div data-el="filled" hidden>
    <div class="igmcp-frame" data-el="frame"><div class="igmcp-reel" data-el="reel" tabindex="0" aria-label="Preview"></div><span class="igmcp-count" data-el="count"></span></div>
    <div class="igmcp-strip" data-el="strip"></div>
    <div class="igmcp-tools" data-el="tools">
      <button type="button" data-do="left" aria-label="Move earlier">${I.left}Move</button>
      <button type="button" data-do="remove">${I.bin}Remove</button>
      <button type="button" data-do="right" aria-label="Move later">Move${I.right}</button>
    </div>
    <div class="igmcp-tabs igmcp-shape" data-el="shape" role="group" aria-label="Photo shape">
      <button type="button" data-shape="auto">Original</button><button type="button" data-shape="portrait">Tall</button><button type="button" data-shape="square">Square</button><button type="button" data-shape="wide">Wide</button>
    </div>
  </div>
</section>
<div class="igmcp-side">
  <section class="igmcp-words" aria-label="Caption">
    <textarea data-el="text" aria-label="Caption" placeholder="Write something nice" autocapitalize="sentences" enterkeyhint="enter"></textarea>
    <div class="igmcp-bar"><button type="button" data-el="smile" aria-label="Emojis" aria-expanded="false">😊</button><button type="button" data-do="hash" aria-label="Add a hashtag">#</button><output data-el="left"></output></div>
    <div class="igmcp-emoji" data-el="emoji" hidden></div>
  </section>
  <section class="igmcp-when" aria-label="When to post">
    <div class="igmcp-tabs" role="group" aria-label="When to post"><button type="button" data-when="now">Now</button><button type="button" data-when="later">Later</button></div>
    <div class="igmcp-pick" data-el="pick" hidden><input data-el="date" type="date" aria-label="Day"><input data-el="time" type="time" aria-label="Time"><p data-el="hint"></p></div>
  </section>
  <div class="igmcp-go"><div><p class="igmcp-alert" data-el="alert" role="alert" hidden></p><button class="igmcp-btn" type="button" data-el="go"></button></div></div>
</div>
</main>`;
  el = Object.fromEntries([...app.querySelectorAll<HTMLElement>("[data-el]")].map((node) => [node.dataset.el!, node])) as typeof el;
  fillWho();

  const text = $<HTMLTextAreaElement>("text");
  text.value = post.caption;
  text.addEventListener("input", () => (grow(), counter(), saveSoon()));

  const start = later && post.publish_at ? new Date(post.publish_at) : tomorrowAtNine();
  $<HTMLInputElement>("date").value = localDate(start);
  $<HTMLInputElement>("time").value = `${two(start.getHours())}:${two(start.getMinutes())}`;
  $<HTMLInputElement>("date").min = localDate(new Date());
  for (const name of ["date", "time"] as const) el[name].addEventListener("input", refresh);

  const file = $<HTMLInputElement>("file");
  file.addEventListener("change", () => {
    const files = [...(file.files ?? [])];
    file.value = "";
    void addFiles(files);
  });
  el.add.addEventListener("click", () => file.click());
  el.go.addEventListener("click", () => void go());
  el.smile.addEventListener("click", toggleEmoji);
  el.reel.addEventListener("scroll", () => {
    const index = Math.round(el.reel.scrollLeft / Math.max(1, el.reel.clientWidth));
    if (index !== current && items[index]) {
      current = index;
      marks();
    }
  }, { passive: true });

  if (post.error) say(post.error);
  drawMedia();
  grow();
  counter();
  refresh();
}

function fillWho(): void {
  app.querySelector(".igmcp-who__name")!.textContent = `@${boot.username}`;
  const pic = app.querySelector<HTMLElement>(".igmcp-who__pic")!;
  pic.textContent = boot.username.slice(0, 1).toUpperCase();
  const img = new Image();
  img.alt = "";
  img.onload = () => pic.replaceChildren(img);
  img.src = `${boot.base}/avatar`;
}

app.addEventListener("click", (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>("button");
  if (!button || busy) return;
  const { shape: picked, when, item, action } = { ...button.dataset, action: button.dataset.do } as Record<string, string | undefined>;
  if (picked) {
    shape = picked as Shape;
    layoutFrame();
    marks();
  } else if (when) {
    later = when === "later";
    refresh();
  } else if (item) {
    show(items.findIndex((entry) => entry.key === Number(item)));
  } else if (action === "more") $<HTMLInputElement>("file").click();
  else if (action === "remove") void remove();
  else if (action === "left") move(-1);
  else if (action === "right") move(1);
  else if (action === "hash") type("#");
});

for (const name of ["dragover", "dragleave", "drop"] as const) {
  addEventListener(name, (event) => {
    if (!el || busy) return;
    event.preventDefault();
    app.classList.toggle("igmcp-drop", name === "dragover");
    if (name === "drop") void addFiles([...((event as DragEvent).dataTransfer?.files ?? [])]);
  });
}
document.addEventListener("paste", (event) => {
  const files = [...(event.clipboardData?.files ?? [])];
  if (files.length && el && !busy) void addFiles(files);
});
addEventListener("beforeunload", (event) => {
  if (items.some((item) => item.progress < 1)) event.preventDefault();
});

/* Photos and video */

let queue: Promise<void> = Promise.resolve();

async function addFiles(files: File[]): Promise<void> {
  if (!files.length) return;
  hush();
  const room = MAX_ITEMS - items.length;
  if (files.length > room) say(`A post can hold ${MAX_ITEMS} photos and videos.`);
  for (const file of files.slice(0, Math.max(0, room))) {
    queue = queue.then(async () => {
      sending = true;
      refresh();
      let item: Item | undefined;
      try {
        const ready = await prepare(file);
        item = {
          key: nextKey++, id: null, kind: ready.kind, width: ready.width, height: ready.height,
          src: URL.createObjectURL(ready.blob), progress: 0, removed: false,
        };
        items.push(item);
        drawMedia();
        await upload(item, ready);
      } catch (err) {
        if (item) drop(item);
        say(err instanceof MediaProblem || err instanceof ApiError ? err.message : "This file could not be added. Try another one.");
      } finally {
        sending = false;
        refresh();
      }
    });
  }
  await queue;
}

async function upload(item: Item, file: Prepared): Promise<void> {
  const made = await api<{ id: string; part_bytes: number }>("media", "POST", {
    kind: file.kind, type: file.type, size: file.blob.size, width: file.width, height: file.height, duration: file.duration,
  });
  item.id = made.id;
  const total = Math.ceil(file.blob.size / made.part_bytes);
  for (let part = 1; part <= total; part++) {
    if (item.removed) break;
    const begin = (part - 1) * made.part_bytes;
    await sendPatiently(`media/${made.id}/part/${part}`, file.blob.slice(begin, begin + made.part_bytes), (loaded) => {
      item.progress = Math.min(0.99, (begin + loaded) / file.blob.size);
      marks();
      refresh();
    });
  }
  if (item.removed) {
    await api(`media/${made.id}/remove`, "POST", {}).catch(() => undefined);
    return;
  }
  if (total > 1) await api(`media/${made.id}/done`, "POST", {});
  item.progress = 1;
  marks();
}

function drop(item: Item): void {
  const index = items.indexOf(item);
  if (index < 0) return;
  items.splice(index, 1);
  if (item.src.startsWith("blob:")) URL.revokeObjectURL(item.src);
  current = Math.max(0, Math.min(current, items.length - 1));
  drawMedia();
  refresh();
}

async function remove(): Promise<void> {
  const item = items[current];
  if (!item) return;
  const uploading = item.progress < 1;
  item.removed = true;
  drop(item);
  // A file still on its way is removed by the upload itself once it notices.
  if (item.id && !uploading) await api(`media/${item.id}/remove`, "POST", {}).catch((err) => say((err as Error).message));
}

function move(by: number): void {
  const to = current + by;
  const [a, b] = [items[current], items[to]];
  if (!a || !b) return;
  items[current] = b;
  items[to] = a;
  current = to;
  drawMedia();
}

const RATIO = { portrait: 4 / 5, square: 1, wide: 1.91 };
function ratio(): number {
  const first = items[0];
  if (!first) return 1;
  const own = first.width / first.height;
  if (items.length === 1 && first.kind === "video") return Math.max(9 / 16, Math.min(1.91, own));
  return shape === "auto" ? Math.max(4 / 5, Math.min(1.91, own)) : RATIO[shape];
}

function picture(item: Item, still: boolean): HTMLElement {
  if (item.kind === "photo") {
    const img = new Image();
    img.src = item.src;
    img.alt = "";
    img.draggable = false;
    return img;
  }
  const video = document.createElement("video");
  video.src = still || item.src.startsWith("blob:") ? `${item.src}#t=0.1` : item.src;
  video.muted = true;
  video.playsInline = true;
  video.preload = "metadata";
  if (!still) video.controls = true;
  return video;
}

function drawMedia(): void {
  const any = items.length > 0;
  el.add.hidden = any;
  el.filled.hidden = !any;
  el.reel.replaceChildren(
    ...items.map((item) => {
      const slide = document.createElement("div");
      slide.append(picture(item, false));
      return slide;
    }),
  );
  el.strip.replaceChildren(
    ...items.map((item, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.item = String(item.key);
      button.setAttribute("aria-label", `${item.kind === "photo" ? "Photo" : "Video"} ${index + 1}`);
      button.append(picture(item, true), document.createElement("i"));
      return button;
    }),
  );
  if (items.length < MAX_ITEMS) {
    const more = document.createElement("button");
    more.type = "button";
    more.className = "igmcp-more";
    more.dataset.do = "more";
    more.setAttribute("aria-label", "Add more");
    more.innerHTML = I.plus;
    el.strip.append(more);
  }
  for (const node of el.tools.querySelectorAll<HTMLElement>('[data-do="left"],[data-do="right"]')) node.hidden = items.length < 2;
  el.shape.hidden = !items.some((item) => item.kind === "photo");
  layoutFrame();
  show(current, true);
}

function layoutFrame(): void {
  const r = ratio();
  el.frame.style.aspectRatio = String(r);
  el.frame.style.width = `min(100%, ${((innerWidth >= 960 ? 56 : 68) * r).toFixed(1)}vh)`;
}

function show(index: number, instant = false): void {
  if (!items[index]) return;
  current = index;
  el.reel.scrollTo({ left: index * el.reel.clientWidth, behavior: instant ? "instant" : "smooth" });
  marks();
}
addEventListener("resize", () => el?.reel?.isConnected && show(current, true));

function marks(): void {
  if (!el?.strip?.isConnected) return;
  items.forEach((item, index) => {
    const button = el.strip.children[index] as HTMLElement | undefined;
    if (!button) return;
    button.setAttribute("aria-current", String(index === current));
    button.querySelector("i")!.style.width = item.progress < 1 ? `${Math.max(6, item.progress * 100)}%` : "0";
  });
  el.count.textContent = `${current + 1} / ${items.length}`;
  el.count.hidden = items.length < 2;
  (el.tools.querySelector('[data-do="left"]') as HTMLButtonElement).disabled = current === 0;
  (el.tools.querySelector('[data-do="right"]') as HTMLButtonElement).disabled = current >= items.length - 1;
  for (const button of el.shape.querySelectorAll<HTMLElement>("[data-shape]")) {
    button.setAttribute("aria-pressed", String(button.dataset.shape === shape));
  }
}

/* Caption */

function grow(): void {
  const text = $<HTMLTextAreaElement>("text");
  text.style.height = "auto";
  text.style.height = `${text.scrollHeight}px`;
}

const captionLength = (): number => [...$<HTMLTextAreaElement>("text").value].length;

function counter(): void {
  const left = CAPTION_MAX - captionLength();
  el.left.textContent = left < 0 ? `${-left} too many` : left <= 300 ? `${left} left` : "";
  el.left.classList.toggle("is-bad", left < 0);
}

let saving: ReturnType<typeof setTimeout> | undefined;
function saveSoon(): void {
  clearTimeout(saving);
  // Quietly kept as a draft. Publishing sends the caption again, so a miss here loses nothing.
  saving = setTimeout(() => void api("save", "POST", { caption: $<HTMLTextAreaElement>("text").value }).catch(() => undefined), 700);
}

function type(value: string): void {
  const text = $<HTMLTextAreaElement>("text");
  const at = text.selectionStart;
  const before = text.value.slice(0, at);
  // An emoji typed right after a hashtag or a name would become part of it on Instagram.
  const glued = value === "#" ? before && !/\s$/.test(before) : /[#@][\p{L}\p{N}_.]+$/u.test(before);
  const insert = glued ? ` ${value}` : value;
  text.setRangeText(insert, at, text.selectionEnd, "end");
  text.dispatchEvent(new Event("input"));
  if (value === "#") text.focus();
}

const RECENT = "igmcp-recent-emoji";
function recent(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(RECENT) ?? "[]") as unknown;
    return Array.isArray(value) ? value.filter((e): e is string => typeof e === "string").slice(0, 16) : [];
  } catch {
    return [];
  }
}

function toggleEmoji(): void {
  const open = el.emoji.hidden;
  el.emoji.hidden = !open;
  el.smile.setAttribute("aria-expanded", String(open));
  if (!open || el.emoji.childElementCount) return;
  const tabs = document.createElement("div");
  tabs.className = "igmcp-emoji__tabs";
  tabs.setAttribute("role", "tablist");
  const grid = document.createElement("div");
  grid.className = "igmcp-emoji__grid";
  const fill = (index: number): void => {
    [...tabs.children].forEach((tab, i) => tab.setAttribute("aria-selected", String(i === index)));
    const list = index === 0 ? [...new Set([...recent(), ...EMOJI[0]!.items])] : EMOJI[index]!.items;
    grid.replaceChildren(
      ...list.map((emoji) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = emoji;
        return button;
      }),
    );
    grid.scrollTop = 0;
  };
  EMOJI.forEach((group, index) => {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.textContent = group.tab;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-label", group.name);
    tab.addEventListener("click", () => fill(index));
    tabs.append(tab);
  });
  grid.addEventListener("click", (event) => {
    const button = (event.target as Element).closest("button");
    if (!button) return;
    type(button.textContent!);
    try {
      localStorage.setItem(RECENT, JSON.stringify([...new Set([button.textContent!, ...recent()])].slice(0, 16)));
    } catch {
      // Private windows can refuse storage. Recent emojis are only a convenience.
    }
  });
  // Keep the cursor in the caption while picking on a computer.
  el.emoji.addEventListener("mousedown", (event) => event.preventDefault());
  el.emoji.append(tabs, grid);
  fill(0);
}

/* When */

const two = (n: number): string => String(n).padStart(2, "0");
const localDate = (d: Date): string => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
function tomorrowAtNine(): Date {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  return d;
}
function chosen(): Date | null {
  const d = new Date(`${$<HTMLInputElement>("date").value}T${$<HTMLInputElement>("time").value}`);
  return Number.isNaN(d.getTime()) ? null : d;
}
const clock = (d: Date): string => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
function sayDay(d: Date, long = false): string {
  const days = Math.round((new Date(localDate(d)).getTime() - new Date(localDate(new Date())).getTime()) / 86_400_000);
  if (days === 0) return long ? "Today" : "today";
  if (days === 1) return long ? "Tomorrow" : "tomorrow";
  return d.toLocaleDateString("en-GB", long ? { weekday: "long", day: "numeric", month: "long" } : { weekday: "short", day: "numeric", month: "short" });
}

function refresh(): void {
  if (!el?.go?.isConnected) return;
  for (const button of app.querySelectorAll<HTMLElement>("[data-when]")) {
    button.setAttribute("aria-pressed", String((button.dataset.when === "later") === later));
  }
  el.pick.hidden = !later;
  const time = chosen();
  if (later) el.hint.textContent = time ? `${sayDay(time, true)} at ${clock(time)}, your local time` : "Pick a day and a time";
  const go = $<HTMLButtonElement>("go");
  const uploading = items.find((item) => item.progress < 1);
  go.disabled = busy || sending || Boolean(uploading);
  if (busy) go.textContent = "One moment";
  else if (uploading) {
    const done = items.reduce((sum, item) => sum + item.progress, 0) / items.length;
    go.textContent = `Uploading ${Math.round(done * 100)}%`;
  } else if (sending) go.textContent = "Getting it ready";
  else if (!items.length) go.textContent = "Add a photo first";
  else go.textContent = later && time ? `Post ${sayDay(time)} at ${clock(time)}` : "Post now";
}

function say(message: string): void {
  el.alert.textContent = message;
  el.alert.hidden = false;
}
function hush(): void {
  if (el?.alert) el.alert.hidden = true;
}

/* The one button */

async function go(): Promise<void> {
  if (busy) return;
  hush();
  if (!items.length) return $<HTMLInputElement>("file").click();
  const time = later ? chosen() : null;
  if (later && !time) return say("Pick a day and a time.");
  if (time && time.getTime() < Date.now() + 60_000) return say("That time has already passed. Pick a later one.");
  if (captionLength() > CAPTION_MAX) return say("The caption is too long. Make it a little shorter.");
  busy = true;
  refresh();
  clearTimeout(saving);
  try {
    const r = ratio();
    for (const item of items) {
      if (item.kind !== "photo") continue;
      const img = await loadImage(item.src);
      const [W, H] = [img.naturalWidth, img.naturalHeight];
      const w = Math.min(W, H * r);
      const h = Math.min(H, W / r);
      const { blob } = await toJpeg(img, { x: (W - w) / 2, y: (H - h) / 2, w, h }, 1440, 1800);
      await sendPatiently(`media/${item.id}/final`, blob, () => undefined);
    }
    await api("order", "POST", { ids: items.map((item) => item.id) });
    const caption = $<HTMLTextAreaElement>("text").value;
    await api("publish", "POST", { caption, shape, when: time?.toISOString() ?? null });
    post = { ...post, status: time ? "scheduled" : "queued", caption, publish_at: time?.toISOString() ?? null, error: null };
    busy = false;
    mountEnd();
  } catch (err) {
    busy = false;
    refresh();
    say(err instanceof Error && (err instanceof ApiError || err instanceof MediaProblem) ? err.message : "Something went wrong. Please try again.");
  }
}

/* After pressing it */

function mountEnd(undoFor = post.status === "queued" ? 5 : 0): void {
  clearTimeout(poll);
  const when = post.publish_at ? new Date(post.publish_at) : null;
  const wait = when && when.getTime() > Date.now();
  const words: Record<string, [string, string]> = {
    queued: ["Posting", ""],
    working: wait ? ["Nearly time", `It goes out at ${clock(when)}.`] : ["Posting", "You can close this page. It will finish by itself."],
    scheduled: when ? [`${sayDay(when, true)} at ${clock(when)}`, "It will be posted by itself. You can close this page."] : ["Scheduled", ""],
    posted: ["It's on Instagram", ""],
  };
  const [title, line] = words[post.status] ?? ["Posting", ""];
  app.innerHTML = `${who}<main class="igmcp-end"><div class="igmcp-print"></div><h1 tabindex="-1"></h1><p class="igmcp-lead"></p><a class="igmcp-btn" target="_blank" rel="noopener" hidden>See it</a><button class="igmcp-btn igmcp-btn--plain" type="button" hidden></button></main>`;
  fillWho();
  const print = app.querySelector<HTMLElement>(".igmcp-print")!;
  const h1 = app.querySelector("h1")!;
  const lead = app.querySelector<HTMLElement>(".igmcp-lead")!;
  const link = app.querySelector<HTMLAnchorElement>("a.igmcp-btn")!;
  const undo = app.querySelector<HTMLButtonElement>("button.igmcp-btn")!;
  h1.textContent = title;
  lead.textContent = line;
  const first = items[0];
  // After posting, the stored file is deleted, so a reloaded page has no picture to show.
  if (first && (post.status !== "posted" || first.src.startsWith("blob:"))) print.append(picture(first, true));
  else if (post.status === "posted") {
    print.className = "igmcp-tick";
    print.innerHTML = I.tick;
  } else print.hidden = true;
  print.classList.toggle("is-busy", post.status === "queued" || post.status === "working");
  if (post.permalink) {
    link.href = post.permalink;
    link.hidden = false;
  }
  h1.focus({ preventScroll: true });
  scrollTo(0, 0);

  const canUndo = post.status === "scheduled" || (post.status === "queued" && undoFor > 0);
  undo.hidden = !canUndo;
  undo.textContent = post.status === "scheduled" ? "Change it" : "Undo";
  undo.onclick = async () => {
    undo.disabled = true;
    clearInterval(tick);
    try {
      await api("undo", "POST", {});
      post = { ...post, status: "draft" };
      mountEditor();
    } catch (err) {
      undo.hidden = true;
      lead.textContent = (err as Error).message;
    }
  };
  let left = undoFor;
  const tick = setInterval(() => {
    if (post.status !== "queued" || --left <= 0) {
      clearInterval(tick);
      if (post.status === "queued" && undo.isConnected) {
        undo.hidden = true;
        lead.textContent = "You can close this page. It will finish by itself.";
      }
    }
  }, 1000);

  if (post.status !== "posted") poll = setTimeout(check, post.status === "scheduled" ? 20_000 : 2_500);
}

async function check(): Promise<void> {
  try {
    const next = await api<ServerPost>("state");
    const changed = next.status !== post.status;
    post = next;
    if (next.status === "failed" || next.status === "draft") {
      later = false;
      return mountEditor();
    }
    if (changed) return mountEnd(0);
  } catch {
    // Offline for a moment: keep asking.
  }
  poll = setTimeout(check, post.status === "scheduled" ? 20_000 : 2_500);
}

items = post.media
  .filter((media) => media.ready)
  .map((media) => ({
    key: nextKey++, id: media.id, kind: media.kind, width: media.width, height: media.height,
    src: `${boot.base}/media/${media.id}`, progress: 1, removed: false,
  }));
if (post.status === "draft" || post.status === "failed") mountEditor();
else mountEnd(0);
