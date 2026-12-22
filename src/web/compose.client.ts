// instagram-mcp/src/web/compose.client.ts
// The post page: add photos or a video, write the caption, choose when, press one button.
import { type Emoji, type EmojiGroup, findEmoji, loadEmoji, popular } from "./emoji";
import { fastStart, loadImage, MediaProblem, prepare, toJpeg } from "./media";
import { alone, ApiError, deliver, keep, type Kept, passing, pause, recall, release, stayAwake, unfinished } from "./upload";
import { SCENE, minutesOf, paintSky, clock, openPicker, sayDay, tomorrowAtNine, zone } from "./picker";

type Status = "draft" | "queued" | "scheduled" | "working" | "posted" | "failed";
type Shape = "auto" | "portrait" | "square" | "wide";
type Format = "post" | "reel" | "story";
interface ServerMedia { id: string; kind: "photo" | "video"; width: number; height: number; duration: number | null; ready: boolean; size: number }
interface ServerPost {
  id: string; status: Status; caption: string; shape: Shape; format: Format; publish_at: string | null; error: string | null; permalink: string | null; media: ServerMedia[];
}
interface Item {
  key: number; id: string; kind: "photo" | "video"; width: number; height: number; duration: number; src: string; progress: number;
  /** How far the video is with being made to fit, from 0 to 1. */
  making?: number;
  /** Calls off an upload that is still running. */
  off?: AbortController;
}

const CAPTION_MAX = 2200;
const MAX_ITEMS = 20;
const STORY = 9 / 16;
const app = document.getElementById("app")!;
const boot = JSON.parse(app.dataset.boot!) as { base: string; username: string; max_days: number; emoji: string; convert: string; convert_aac: string; post: ServerPost };
let post = boot.post;
/** What was typed or chosen while the server could not be reached. */
const NOTE = `igmcp-${post.id}`;
/** Reads it, or writes it first ("" removes it). Storage can be switched off or full: then only the draft on the server counts. */
function note(text?: string): string {
  try {
    if (text) localStorage.setItem(NOTE, text);
    else if (text === "") localStorage.removeItem(NOTE);
    return localStorage.getItem(NOTE) ?? "";
  } catch {
    return "";
  }
}
const stateOf = (p: Pick<ServerPost, "caption" | "format" | "shape" | "publish_at">): string => JSON.stringify([p.caption, p.format, p.shape, p.publish_at]);
/** What the server can have from this page: the last confirmed draft and everything sent since, because an answer can get lost. */
let known = [stateOf(post)];
if (note()) {
  const { from, ...typed } = JSON.parse(note()) as Pick<ServerPost, "caption" | "format" | "shape" | "publish_at"> & { from: string[] };
  // Anything else on the server was written later, somewhere else, and wins.
  if (from.includes(known[0]!) && (post.status === "draft" || post.status === "failed")) {
    post = { ...post, ...typed };
    known = from;
  } else note("");
}
let nextKey = 1;
let items: Item[] = [];
let current = 0;
let format: Format = post.format;
/** The shape of a feed post. Until someone picks one, it follows the first photo. */
let shape: Shape = post.shape;
let shapePicked = post.media.length > 0;
let storyFill = post.format === "story" && post.shape !== "auto";
/** Said once, when the page changed the format by itself. */
let switched = "";
let later = Boolean(post.publish_at && Date.parse(post.publish_at) > Date.now() + 60_000);
let at = later ? new Date(post.publish_at!) : tomorrowAtNine();
let asked = later;
/** When the time picker closed. A second tap on its button must not land on the Post button behind it. */
let closedAt = 0;
let busy = false;
let sending = false;
/** The connection is gone and something is waiting for it. */
let waiting = false;
let poll: ReturnType<typeof setTimeout> | undefined;

const svg = (path: string): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const I = {
  photo: svg('<rect x="3" y="4" width="18" height="16" rx="3.5"/><path d="M12 8.5v7M8.5 12h7"/>'),
  tick: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  post: svg('<rect x="3.5" y="3.5" width="17" height="17" rx="4.5"/><circle cx="9" cy="9" r="1.6"/><path d="M4 17l4.5-4 3.5 3 3.5-4 5 5"/>'),
  reel: svg('<rect x="3.5" y="3.5" width="17" height="17" rx="4.5"/><path d="M10 9v6l5-3z"/>'),
  story: svg('<path d="M12 3a9 9 0 0 1 9 9M21 12a9 9 0 0 1-3 6.7M15 20.5a9 9 0 0 1-6 0M6 18.7A9 9 0 0 1 3 12M3 12a9 9 0 0 1 9-9"/><path d="M12 8.5v7M8.5 12h7"/>'),
  heart: svg('<path d="M12 20S3.5 15 3.5 8.8A4.6 4.6 0 0 1 12 6.4a4.6 4.6 0 0 1 8.5 2.4C20.5 15 12 20 12 20z"/>'),
  talk: svg('<path d="M20.5 12a8.5 8.5 0 1 0-3.4 6.8l3.4 1.2-1-3.4a8.500 8.500 0 0 0 1-4.600z"/>'),
  share: svg('<path d="M21 3L10.500 13.500M21 3l-6.500 18-4-7.500L3 9.500z"/>'),
  keep: svg('<path d="M6 3.500h12v17l-6-4.500-6 4.500z"/>'),
  play: svg('<path fill="currentColor" d="M8 5v14l11-7z"/>'),
  left: svg('<path d="M15 5l-7 7 7 7"/>'),
  right: svg('<path d="M9 5l7 7-7 7"/>'),
  day: svg('<rect x="3.5" y="5" width="17" height="15.5" rx="4"/><path d="M8 3v4M16 3v4M3.5 10.5h17"/>'),
  find: svg('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>'),
  fit: svg('<path d="M7 2.5V15a2 2 0 0 0 2 2h12.5M2.500 7H15a2 2 0 0 1 2 2v12.500"/>'),
  pen: svg('<path d="M4 20l1-4.500L16.500 4l3.500 3.500L8.500 19zM14 6.500l3.500 3.500"/>'),
  bin: svg('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'),
};

/* Talking to the server */

async function api<T>(path: string, method: "GET" | "POST" | "PUT" = "GET", body?: unknown): Promise<T> {
  let res: Response;
  const raw = body instanceof Blob;
  try {
    res = await fetch(`${boot.base}/${path}`, {
      method,
      headers: body === undefined ? undefined : { "content-type": raw ? "application/octet-stream" : "application/json" },
      body: raw ? body : body === undefined ? undefined : JSON.stringify(body),
      // Long enough for a big photo at 5 KB a second.
      // Safari before 16 does not have it.
      signal: AbortSignal.timeout?.(60_000 + (raw ? body.size / 5 : 0)),
    });
  } catch {
    throw new ApiError("No internet connection. Check it and try again.");
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new ApiError(data.error ?? "Something went wrong. Please try again.", res.status);
  return data;
}

const GONE = "The connection is gone. It goes on by itself when it is back.";
const LOCKED = "Type your password to go on. Your files are kept.";
let reason = "";
function wait(on: boolean, status = 0): void {
  const next = !on ? "" : status === 401 ? LOCKED : GONE;
  if (next === reason) return;
  if (next) say(next);
  else if (el.said.textContent === reason) hush();
  reason = next;
  waiting = on;
  refresh();
}

/** Asks again until the server answers. Only for requests that are safe to repeat. 502 to 504 mean that the server is away, not that it said no. */
async function insist<T>(path: string, method: "GET" | "POST" | "PUT" = "GET", body?: unknown, signal?: AbortSignal): Promise<T> {
  for (let failures = 0, faults = 0; ; failures++) {
    try {
      const data = await api<T>(path, method, body);
      wait(false);
      return data;
    } catch (err) {
      const status = (err as ApiError).status;
      if (signal?.aborted || status === 409 || !passing(status) || (status === 500 && ++faults > 8)) {
        wait(false);
        throw err;
      }
      wait(true, status);
      await pause(failures, signal);
      if (signal?.aborted) throw err;
    }
  }
}

/* The editing screen */

let el: Record<
  "file" | "add" | "addText" | "blank" | "blankText" | "slotSky" | "clock" | "zone" | "space" | "phone" | "stage" | "reel" | "count" | "dots" | "bars" | "words" | "strip" | "tools" | "fit" | "tiles" | "asIs" | "rest" |
  "caption" | "text" | "left" | "emoji" | "smile" | "slot" | "day" | "hour" | "go" | "barSky" | "barDay" | "barTime" | "sheetName" | "dock" | "many" | "wrote" | "alert" | "said" | "restore" | "drop",
  HTMLElement
>;
const $ = <T extends HTMLElement>(name: keyof typeof el): T => el[name] as T;

const SIGNAL = `<svg viewBox="0 0 54 14" fill="currentColor"><rect y="8" width="3" height="5" rx="1"/><rect x="4.5" y="6" width="3" height="7" rx="1"/><rect x="9" y="3.500" width="3" height="9.500" rx="1"/><rect x="13.500" y="1" width="3" height="12" rx="1"/><rect x="25.500" y="1.500" width="23" height="11" rx="3.500" fill="none" stroke="currentColor" stroke-width="1.200"/><rect x="27.500" y="3.500" width="16" height="7" rx="2"/><rect x="50" y="5" width="2" height="4" rx="1"/></svg>`;
/** Three printed pictures that fan out when a file, or just the mouse, comes near. */
const FAN = `<svg class="igmcp-fan" viewBox="0 0 200 120" aria-hidden="true">
<g><rect x="62" y="16" width="76" height="90" rx="6" fill="#fff"/><path fill="#9BD5F2" d="M68 22h64v60H68z"/><circle cx="116" cy="38" r="8" fill="#FFD21F"/><path fill="#5FAE74" d="M68 82V66l18-18 16 18 10-9 20 18v7z"/></g>
<g><rect x="62" y="16" width="76" height="90" rx="6" fill="#fff"/><path fill="#26326B" d="M68 22h64v60H68z"/><path fill="#7A5F9C" d="M68 60h64v22H68z"/><path fill="#fff" d="M92 40v26l22-13z"/></g>
<g><rect x="62" y="16" width="76" height="90" rx="6" fill="#fff"/><path fill="#FFD9C7" d="M68 22h64v60H68z"/><path fill="#8A5A3C" d="M80 56h40v20H80z"/><path fill="#FFF6E3" d="M78 48h44v11c-6 6-9-2-15 3-6 4-9-3-15 0-6 2-10 0-14-4z"/><circle cx="100" cy="42" r="6" fill="#E8503A"/></g></svg>`;
const pic = `<span class="igmcp-who__pic"></span>`;
const name = `<span class="igmcp-who__name"></span>`;
const who = `<div class="igmcp-who">${pic}<span><small>Posting to</small>${name}</span></div>`;

function mountEditor(): void {
  clearTimeout(poll);
  app.innerHTML = `${who}
<main class="igmcp-post">
<section class="igmcp-kind" aria-label="What to post">
  <div class="igmcp-tabs" role="group" aria-label="What to post">${FORMATS.map(([id, label]) => `<button type="button" data-format="${id}">${I[id]}${label}</button>`).join("")}</div>
</section>
<section class="igmcp-show" aria-label="How it looks on Instagram">
  <input data-el="file" type="file" hidden>
  <div class="igmcp-device"><div class="igmcp-screen">
  <div class="igmcp-status" aria-hidden="true"><span data-el="clock"></span><i></i>${SIGNAL}</div>
  <div class="igmcp-phone" data-el="phone">
    <div class="igmcp-ig__top">${pic}${name}<b>•••</b></div>
    <div class="igmcp-ig__stage" data-el="stage">
      <div class="igmcp-reel" data-el="reel" tabindex="0" aria-label="Preview"></div>
      <button class="igmcp-add" type="button" data-el="add">${I.photo}<span data-el="addText"></span><small>or drag them here</small></button>
      <div class="igmcp-blank igmcp-sky" data-el="blank">${SCENE}<strong data-el="blankText"></strong></div>
      <span class="igmcp-count" data-el="count"></span>
      <button type="button" class="igmcp-ig__turn" data-do="prev" aria-label="One back">${I.left}</button><button type="button" class="igmcp-ig__turn is-next" data-do="next" aria-label="Next one">${I.right}</button>
    </div>
    <div class="igmcp-ig__under"><div class="igmcp-ig__icons">${I.heart}${I.talk}${I.share}<i data-el="dots"></i>${I.keep}</div><p>${name} <span data-el="words"></span></p><i class="igmcp-ig__ghost"></i></div>
    <div class="igmcp-ig__reel"><div class="igmcp-ig__side">${I.heart}${I.talk}${I.share}<b>•••</b></div><div class="igmcp-ig__who">${pic}${name}</div><p data-words></p></div>
    <div class="igmcp-ig__story"><div class="igmcp-ig__bars" data-el="bars"></div><div class="igmcp-ig__who">${pic}${name}<span>now</span></div><div class="igmcp-ig__reply"><span>Send message</span>${I.heart}${I.share}</div></div>
  </div>
  </div></div>
  <p class="igmcp-small">How it looks on Instagram</p>
</section>
<button class="igmcp-shade" type="button" data-do="shut" aria-label="Close"></button>
<div class="igmcp-side" data-el="rest" tabindex="-1">
<div class="igmcp-side__top"><strong data-el="sheetName"></strong><button type="button" data-do="shut">Done</button></div>
<div class="igmcp-card igmcp-media">
  <h2><b data-step="1">1</b>Photos and videos</h2>
  <button class="igmcp-zone" type="button" data-do="more" data-el="space">${FAN}${I.photo}<strong data-el="zone"></strong><span>or</span><em>Choose from this computer</em></button>
  <section aria-label="Photos and videos">
    <div class="igmcp-strip" data-el="strip"></div>
    <div class="igmcp-tools" data-el="tools">
      <button type="button" data-do="left" aria-label="Move earlier">${I.left}Move</button>
      <button type="button" data-do="remove">${I.bin}Remove</button>
      <button type="button" data-do="right" aria-label="Move later">Move${I.right}</button>
    </div>
  </section>
  <section class="igmcp-fit" data-el="fit">
    <h2>How the photo fits</h2>
    <div class="igmcp-fit__tiles" data-el="tiles" role="group" aria-label="How the photo fits"></div>
    <p data-el="asIs"></p>
  </section>
</div>
<div class="igmcp-card igmcp-write">
  <section>
    <h2><b data-step="2">2</b>Caption</h2>
    <div class="igmcp-words" data-el="caption">
      <textarea data-el="text" aria-label="Caption" placeholder="Write something nice" autocapitalize="sentences" enterkeyhint="enter"></textarea>
      <div class="igmcp-bar"><button type="button" data-el="smile" aria-label="Emojis" aria-expanded="false">😊</button><button type="button" data-do="hash" aria-label="Add a hashtag">#</button><output data-el="left"></output></div>
      <div class="igmcp-emoji" data-el="emoji" hidden></div>
      <p class="igmcp-words__off">A Story has no caption. Want words on it? Write them on the photo first.</p>
    </div>
  </section>
  <section class="igmcp-when" aria-label="When to post">
    <h2><b data-step="3">3</b>When</h2>
    <div class="igmcp-tabs" role="group" aria-label="When to post"><button type="button" data-when="now">Now</button><button type="button" data-when="later">Later</button></div>
    <button class="igmcp-slot" type="button" data-el="slot"><span class="igmcp-sky" data-el="slotSky">${SCENE}</span><span><strong data-el="day"></strong><span data-el="hour"></span></span><b>Change</b></button>
  </section>
</div>
</div>
<div class="igmcp-go"><div class="igmcp-alert" data-el="alert" role="alert" hidden><span data-el="said"></span><button type="button" data-do="restore" data-el="restore">Undo</button></div><div data-el="dock"><nav class="igmcp-parts" aria-label="Your post"><button type="button" data-sheet="media">${I.post}Photos<b data-el="many"></b></button><button type="button" data-sheet="fit">${I.fit}Fit</button><button type="button" data-sheet="write">${I.pen}Caption<b data-el="wrote"></b></button></nav><button class="igmcp-go__when" type="button" data-do="when"><span class="igmcp-sky" data-el="barSky">${SCENE}</span><span><strong data-el="barDay"></strong><small data-el="barTime"></small></span></button><button class="igmcp-btn" type="button" data-el="go"></button></div></div>
<div class="igmcp-drop" data-el="drop" hidden><div>${I.photo}<strong>Drop them here</strong><span>Photos and videos</span></div></div>
</main>`;
  el = Object.fromEntries([...app.querySelectorAll<HTMLElement>("[data-el]")].map((node) => [node.dataset.el!, node])) as typeof el;
  fillWho();

  const text = $<HTMLTextAreaElement>("text");
  text.value = post.caption;
  text.addEventListener("input", () => (counter(), saveSoon(), drawWords(), refresh()));
  for (const node of [el.words, app.querySelector<HTMLElement>("[data-words]")!]) node.addEventListener("click", writeWords);

  el.slot.addEventListener("click", () => pickTime());

  const file = $<HTMLInputElement>("file");
  file.addEventListener("change", () => {
    const files = [...(file.files ?? [])];
    file.value = "";
    void addFiles(files);
  });
  el.add.addEventListener("click", choose);
  el.go.addEventListener("click", () => Date.now() - closedAt > 900 && void go());
  el.smile.addEventListener("click", () => {
    // In the sheet the emojis are under the keyboard: this button swaps one for the other.
    if (!sheetOpen()) toggleEmoji();
    else if (document.activeElement === el.text) el.text.blur();
    else el.text.focus({ preventScroll: true });
  });
  el.smile.addEventListener("mousedown", (event) => event.preventDefault());
  el.reel.addEventListener("scroll", () => {
    const index = Math.round(el.reel.scrollLeft / Math.max(1, el.reel.clientWidth));
    if (index !== current && items[index]) {
      current = index;
      drawTiles();
      marks();
    }
  }, { passive: true });

  if (post.error) say(post.error);
  drawMedia();
  drawWords();
  counter();
  refresh();
}

function fillWho(): void {
  for (const node of app.querySelectorAll(".igmcp-who__name")) node.textContent = node.closest(".igmcp-phone") ? boot.username : `@${boot.username}`;
  for (const node of app.querySelectorAll<HTMLElement>(".igmcp-who__pic")) {
    node.textContent = boot.username.slice(0, 1).toUpperCase();
    const img = new Image();
    img.alt = "";
    img.onload = () => node.replaceChildren(img);
    img.src = `${boot.base}/avatar`;
  }
}

/* What Instagram can make, and what is still missing for it */

const FORMATS: Array<[Format, string]> = [["post", "Post"], ["reel", "Reel"], ["story", "Story"]];
const named = (id: Format): string => FORMATS.find((entry) => entry[0] === id)![1];

/** Instagram would refuse or change these, so the page says so first and offers the way out. */
function mismatch(): { why: string; to: Format } | null {
  const one = items.length === 1 ? items[0]! : null;
  if (!items.length) return null;
  if (format === "post" && one?.kind === "video") return { why: "One video on its own is a Reel. Add a photo to make it a Post.", to: "reel" };
  if (format === "reel" && one?.kind === "photo") return { why: "A Reel needs a video. A photo can be a Post or a Story.", to: "post" };
  if (format === "reel" && !one) return { why: "A Reel is one video. All of these together make a Post.", to: "post" };
  if (format === "story" && items.some((item) => item.duration > 60.5)) {
    return { why: "A Story video can be 60 seconds at most.", to: one ? "reel" : "post" };
  }
  return null;
}

function setFormat(to: Format, why = ""): void {
  format = to;
  switched = why;
  drawFrame();
  marks();
  refresh();
  saveSoon();
}

const VIDEOS = "video/mp4,video/quicktime,.mov";
const choose = (): void => el.file.click();

app.addEventListener("click", (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>("button");
  if (!button || busy) return;
  const { shape: picked, format: kind, when, item, sheet, action } = { ...button.dataset, action: button.dataset.do } as Record<string, string | undefined>;
  if (picked) {
    if (format === "story") storyFill = picked !== "auto";
    else [shape, shapePicked] = [picked as Shape, true];
    drawFrame();
    saveSoon();
  } else if (kind) setFormat(kind as Format);
  else if (when) {
    const again = later && when === "later";
    later = when === "later";
    refresh();
    saveSoon();
    if (later && (again || !asked)) pickTime(!asked);
  } else if (item) {
    show(items.findIndex((entry) => entry.key === Number(item)));
  } else if (sheet) openSheet(sheet as Sheet);
  else if (action === "shut") shut();
  else if (action === "more") choose();
  else if (action === "prev") show(current - 1);
  else if (action === "next") show(current + 1);
  else if (action === "restore") restore();
  else if (action === "when") pickTime();
  else if (action === "play") playPause(button);
  else if (action === "remove") void remove();
  else if (action === "left") move(-1);
  else if (action === "right") move(1);
  else if (action === "hash") type("#");
});

document.addEventListener("pointerdown", (event) => {
  if (el?.emoji?.isConnected && !el.emoji.hidden && !sheetOpen() && !(event.target as Element).closest(".igmcp-words")) toggleEmoji();
});

/* On a phone every setting is a sheet over the page, opened from the bar, so there is nothing to scroll to. */
type Sheet = "media" | "fit" | "write";
const wide = matchMedia("(min-width: 60rem)");
const sheetOpen = (): boolean => el.rest.classList.contains("is-open");
function openSheet(name: Sheet): void {
  if (!items.length && name === "media") return choose();
  if (!items.length && name === "fit") return askForMedia();
  hush();
  el.rest.dataset.sheet = name;
  el.sheetName.textContent = { media: format === "reel" ? "Your video" : "Your photos and videos", fit: `How the ${format === "reel" ? "video" : "photo"} fits`, write: "Caption" }[name];
  setSheet(true);
  if (name !== "write" || format === "story") return el.rest.focus();
  // The emojis wait where the keyboard comes up, the way a chat app has them.
  if (el.emoji.hidden) toggleEmoji();
  el.text.focus({ preventScroll: true });
}
function setSheet(open: boolean): void {
  el.rest.classList.toggle("is-open", open);
  for (const node of [".igmcp-kind", ".igmcp-show", '[data-el="dock"]']) app.querySelector<HTMLElement>(node)!.inert = open;
}
function shut(): void {
  if (!el?.rest?.isConnected || !sheetOpen()) return;
  setSheet(false);
  if (!el.emoji.hidden) toggleEmoji();
  el.dock.querySelector<HTMLElement>(`[data-sheet="${el.rest.dataset.sheet}"]`)?.focus({ preventScroll: true });
}
wide.addEventListener("change", shut);
document.addEventListener("keydown", (event) => event.key === "Escape" && shut());

function writeWords(): void {
  if (format === "story") return;
  if (!wide.matches) return openSheet("write");
  el.text.focus({ preventScroll: true });
}

/* Dropping files anywhere on the page. The whole screen says so while a file is held over it. */
const editing = (): boolean => Boolean(el?.go?.isConnected) && !busy;
const holding = (on: boolean): void => void (el.drop.hidden = !on);
for (const name of ["dragenter", "dragover"] as const) {
  addEventListener(name, (event) => {
    if (!(event as DragEvent).dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    if (editing()) holding(true);
  });
}
addEventListener("dragleave", (event) => {
  if (editing() && !(event as DragEvent).relatedTarget) holding(false);
});
addEventListener("drop", (event) => {
  event.preventDefault();
  if (!editing()) return;
  holding(false);
  void addFiles([...((event as DragEvent).dataTransfer?.files ?? [])]);
});
document.addEventListener("paste", (event) => {
  const files = [...(event.clipboardData?.files ?? [])];
  if (files.length && editing()) void addFiles(files);
});
addEventListener("beforeunload", (event) => {
  if (reason !== LOCKED && (busy || items.some((item) => item.progress < 1))) event.preventDefault();
});

/* Photos and video */

let queue: Promise<void> = Promise.resolve();
/** Files leave one after another, so on a weak connection the first one is not slowed down by the rest. */
let line: Promise<void> = Promise.resolve();

const newId = (): string => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(12)))).replace(/\+/g, "-").replace(/\//g, "_");

async function addFiles(files: File[]): Promise<void> {
  if (!files.length) return;
  hush();
  const room = MAX_ITEMS - items.length;
  if (files.length > room) say(`A post can hold ${MAX_ITEMS} photos and videos.`);
  for (const file of files.slice(0, Math.max(0, room))) {
    queue = queue.then(async () => {
      sending = true;
      refresh();
      try {
        const ready = await prepare(file);
        const item: Item = {
          key: nextKey++, id: newId(), kind: ready.kind, width: ready.width, height: ready.height,
          duration: ready.duration ?? 0, src: URL.createObjectURL(ready.blob), progress: 0,
        };
        items.push(item);
        if (items.length === 1) pickShape();
        drawMedia();
        if (format === "post" && items.length === 1 && item.kind === "video") setFormat("reel", "One video on its own is a Reel, so we picked that.");
        else if (format === "reel" && (items.length > 1 || item.kind === "photo")) setFormat("post", "That makes a Post, so we picked that.");
        upload(item, ready.blob, ready.type, keepCopy(item, ready.blob, ready.type));
      } catch (err) {
        say(err instanceof MediaProblem ? err.message : "This file could not be added. Try another one.");
      } finally {
        sending = false;
        refresh();
      }
    });
  }
  await queue;
}

function keepCopy({ id, kind, width, height, duration }: Item, blob: Blob, type: string): Promise<boolean> {
  return keep({ id, post: post.id, blob, type, kind, width, height, duration });
}

/** The converter is a big file, so it comes only with the first video. */
async function converter(signal: AbortSignal): Promise<typeof import("./convert")> {
  const sound = { codec: "mp4a.40.2", numberOfChannels: 2, sampleRate: 48_000, bitrate: 128_000 };
  const able = typeof AudioEncoder !== "undefined" && (await AudioEncoder.isConfigSupported(sound).then((it) => it.supported, () => false));
  for (let failures = 0; ; failures++) {
    try {
      // Some browsers remember a failed address, so every try has its own.
      const made = (await import(`${able ? boot.convert : boot.convert_aac}${failures ? `&try=${failures}` : ""}`)) as typeof import("./convert");
      wait(false);
      return made;
    } catch (err) {
      if (signal.aborted || (navigator.onLine && failures > 8)) throw err;
      wait(true);
      await pause(failures, signal);
    }
  }
}

/** Gives back a video Instagram takes: the same one when it is fine, otherwise a smaller MP4 made here. */
async function fit(item: Item, blob: Blob, signal: AbortSignal): Promise<Blob> {
  const { check, convert } = await converter(signal);
  const plan = await check(blob);
  if (!plan) return fastStart(blob);
  try {
    for (let failures = 0; !signal.aborted; failures++) {
      item.making = 0;
      refresh();
      try {
        const made = await convert(blob, plan, signal, (done) => {
          item.making = done;
          marks();
          refresh();
        });
        if (!made) break;
        [item.width, item.height] = [plan.width, plan.height];
        return made;
      } catch (err) {
        if (signal.aborted || failures === 3) throw err;
        // Phones take the video chip away from a page in the background. Start again when the page is back.
        do await pause(failures, signal);
        while (document.visibilityState === "hidden" && !signal.aborted);
      }
    }
  } catch (err) {
    if (!signal.aborted) console.error(err);
  } finally {
    item.making = undefined;
  }
  throw new MediaProblem("This browser can't get this video ready. Open this page in Chrome or Safari and add it there.");
}

function upload(item: Item, blob: Blob, type: string, copied?: Promise<boolean>): void {
  const { signal } = (item.off = new AbortController());
  line = line.then(async () => {
    if (signal.aborted) return;
    try {
      stayAwake(true);
      await alone(item.id, async () => {
        if (!copied) {
          // Goes on after a reload. Another tab may have finished it, or made it smaller, while this one waited.
          if ((await insist<ServerPost>("state", "GET", undefined, signal)).media.some((media) => media.id === item.id && media.ready)) return;
          const copy = await recall(item.id);
          if (copy) ({ blob, type } = copy);
        }
        if (item.kind === "video") {
          const fitting = await fit(item, blob, signal);
          if (signal.aborted) return;
          if (fitting !== blob) {
            await copied;
            if (fitting.type === "video/mp4") type = "video/mp4";
            blob = fitting;
            // The copy has to be the file that is sent: a reload goes on from its bytes.
            if (!(await keepCopy(item, blob, type))) await release(item.id);
          }
        }
        await insist("media", "POST", {
          id: item.id, kind: item.kind, type, size: blob.size, width: item.width, height: item.height, duration: item.duration || undefined,
        }, signal);
        while (!signal.aborted) {
          await deliver({
            id: item.id, url: new URL(`${boot.base}/media/${item.id}/bytes`, location.href).href, blob, signal, onWaiting: wait,
            onBytes: (sent) => {
              item.progress = Math.min(0.99, Math.max(item.progress, sent / blob.size));
              marks();
              refresh();
            },
          });
          if (signal.aborted) return;
          try {
            await insist(`media/${item.id}/done`, "POST", {}, signal);
            break;
          } catch (err) {
            // The server restarted and lost the last piece: it says from where to go on.
            if ((err as ApiError).status !== 409) throw err;
          }
        }
      });
      if (signal.aborted) return;
      item.progress = 1;
      item.off = undefined;
      marks();
    } catch (err) {
      if (signal.aborted) return;
      console.error(err);
      drop(item);
      say(err instanceof ApiError || err instanceof MediaProblem ? err.message : "This file could not be added. Try another one.");
      discard(item);
      return;
    } finally {
      wait(false);
      stayAwake(items.some((other) => other.progress < 1));
      refresh();
    }
    void release(item.id);
  });
}

/** Forgets a file here and on the server. A file the server never hears about again is dropped when the post goes out. */
function discard(item: Item): void {
  item.off?.abort();
  if (item.src.startsWith("blob:")) URL.revokeObjectURL(item.src);
  void release(item.id);
  void api(`media/${item.id}/remove`, "POST", {}).catch(() => undefined);
}

function drop(item: Item): void {
  const index = items.indexOf(item);
  if (index < 0) return;
  items.splice(index, 1);
  current = Math.max(0, Math.min(current, items.length - 1));
  drawMedia();
  refresh();
}

/** The photo removed last. The server forgets it only once the chance to bring it back is gone. */
let gone: { item: Item; index: number } | null = null;

async function remove(): Promise<void> {
  const item = items[current];
  if (!item) return;
  forget();
  const index = items.indexOf(item);
  if (index < 0) return;
  if (item.progress < 1) {
    drop(item);
    return discard(item);
  }
  gone = { item, index };
  drop(item);
  say(`${item.kind === "photo" ? "Photo" : "Video"} removed`, true);
}

function restore(): void {
  if (!gone) return;
  const { item, index } = gone;
  gone = null;
  hush();
  items.splice(index, 0, item);
  current = index;
  drawMedia();
  refresh();
}

function forget(): void {
  const item = gone?.item;
  gone = null;
  if (item) discard(item);
}

/* Dragging the small pictures into another order, on a computer */
let dragged: Item | undefined;
const itemAt = (event: Event): Item | undefined => {
  const key = (event.target as Element).closest?.<HTMLElement>("[data-item]")?.dataset.item;
  return key ? items.find((item) => item.key === Number(key)) : undefined;
};
app.addEventListener("dragstart", (event) => {
  dragged = itemAt(event);
  if (dragged && event.dataTransfer) event.dataTransfer.effectAllowed = "move";
});
app.addEventListener("dragover", (event) => {
  const over = itemAt(event);
  if (!dragged || !over) return;
  event.preventDefault();
  for (const node of el.strip.children) node.classList.toggle("is-target", over !== dragged && (node as HTMLElement).dataset.item === String(over.key));
});
app.addEventListener("drop", (event) => {
  const over = itemAt(event);
  if (!dragged || !over || over === dragged) return;
  const to = items.indexOf(over);
  items.splice(items.indexOf(dragged), 1);
  items.splice(to, 0, dragged);
  current = to;
  drawMedia();
});
app.addEventListener("dragend", () => {
  dragged = undefined;
  for (const node of el.strip.children) node.classList.remove("is-target");
});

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
const between = (own: number): number => Math.max(RATIO.portrait, Math.min(RATIO.wide, own));
/** The tallest one decides, so a new order never changes the shape. */
const ownRatio = (): number => (items.length ? Math.min(...items.map((item) => item.width / item.height)) : 1);
/** The shape people will see, as width divided by height. */
function ratio(as: Shape = shape): number {
  if (format !== "post") return STORY;
  return as === "auto" ? between(ownRatio()) : RATIO[as];
}
const wholePhoto = (): boolean => (format === "story" ? !storyFill : shape === "auto");

/** Phone photos are a touch taller than Instagram allows. Losing a sliver looks better than thin bars at the sides. */
function pickShape(): void {
  if (shapePicked) return;
  const own = ownRatio();
  const lost = 1 - Math.min(own, between(own)) / Math.max(own, between(own));
  shape = lost === 0 || lost > 0.1 ? "auto" : own < 1 ? "portrait" : "wide";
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
  video.loop = !still;
  return video;
}

function drawMedia(): void {
  const any = items.length > 0;
  el.add.hidden = any;
  el.rest.classList.toggle("is-empty", !any);
  if (!any && el.rest.dataset.sheet !== "write") shut();
  el.space.classList.toggle("is-full", items.length >= MAX_ITEMS);
  el.reel.replaceChildren(
    ...items.map((item) => {
      const slide = document.createElement("div");
      if (item.kind === "photo") {
        const soft = picture(item, true);
        soft.className = "igmcp-soft";
        slide.append(soft, picture(item, false));
        return slide;
      }
      const button = document.createElement("button");
      button.type = "button";
      button.className = "igmcp-play";
      button.dataset.do = "play";
      button.setAttribute("aria-label", "Play or pause");
      button.innerHTML = I.play;
      slide.append(picture(item, false), button);
      return slide;
    }),
  );
  el.strip.replaceChildren(
    ...items.map((item, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.item = String(item.key);
      button.draggable = items.length > 1;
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
  drawFrame();
  show(current, true);
}

/** Puts the phone and the little pictures in the chosen format and shape. The phone itself never changes size. */
function drawFrame(): void {
  const any = items.length > 0;
  el.phone.dataset.format = format;
  // The photo library opens with only the things this format can hold.
  $<HTMLInputElement>("file").accept = format === "reel" ? VIDEOS : `image/*,${VIDEOS},.heic,.heif`;
  $<HTMLInputElement>("file").multiple = format !== "reel";
  el.phone.classList.toggle("is-empty", !any);
  el.phone.classList.toggle("is-whole", wholePhoto());
  el.stage.style.aspectRatio = format === "post" ? String(any ? ratio() : 1) : "";
  el.addText.textContent = { post: "Add photos or a video", reel: "Add a video", story: "Add a photo or a video" }[format];
  el.zone.textContent = any ? "Drag more here, or click" : { post: "Drag photos or a video here", reel: "Drag a video here", story: "Drag a photo or a video here" }[format];
  el.blankText.textContent = `Your ${format === "reel" ? "video" : "photo"} shows here`;
  el.caption.classList.toggle("is-off", format === "story");
  $<HTMLTextAreaElement>("text").disabled = format === "story";
  if (format === "story" && !el.emoji.hidden) toggleEmoji();
  el.bars.replaceChildren(...items.map(() => document.createElement("i")));
  el.dots.replaceChildren(...(items.length > 1 ? items.slice(0, 5).map(() => document.createElement("b")) : []));

  drawTiles();
}

/** The choices, drawn with the photo that is showing in the phone. */
function drawTiles(): void {
  const photo = items[current]?.kind === "photo" ? items[current] : items.find((item) => item.kind === "photo");
  const choices: Array<[Shape, string]> =
    !photo || format === "reel" ? []
    : format === "story" ? [["auto", "Whole photo"], ["portrait", "Fill the screen"]]
    : [["auto", "Whole photo"], ["portrait", "Tall"], ["square", "Square"], ["wide", "Wide"]];
  el.tiles.replaceChildren(
    ...choices.map(([id, label]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.shape = id;
      button.setAttribute("aria-pressed", String(format === "story" ? (id === "auto") !== storyFill : id === shape));
      const box = document.createElement("span");
      const r = ratio(id);
      box.style.aspectRatio = String(r);
      box.style.width = `${Math.min(1, r) * 100}%`;
      box.classList.toggle("is-whole", id === "auto");
      const soft = picture(photo!, true);
      soft.className = "igmcp-soft";
      box.append(soft, picture(photo!, true));
      const frame = document.createElement("i");
      frame.append(box);
      button.append(frame, label);
      return button;
    }),
  );
  el.tiles.hidden = !choices.length;
  el.asIs.textContent = choices.length ? cutOff(photo!) : "Your whole video goes out, nothing is cut off. Videos filmed upright fill the whole screen.";
}

/** Says in words what the chosen shape does to this photo. */
function cutOff(photo: Item): string {
  const lost = photo.width / photo.height / ratio();
  if (wholePhoto() || Math.abs(lost - 1) < 0.01) return "Nothing is cut off.";
  const much = Math.min(lost, 1 / lost) > 0.9 ? "A thin edge" : "Part of the photo";
  return `${much} is cut off at the ${lost > 1 ? "sides" : "top and bottom"}.`;
}

function drawWords(): void {
  const text = $<HTMLTextAreaElement>("text").value.trim();
  for (const node of [el.words, app.querySelector<HTMLElement>("[data-words]")!]) {
    node.textContent = text || "Add a caption";
    node.classList.toggle("is-hint", !text);
  }
}

function playPause(button: HTMLElement): void {
  const video = button.parentElement!.querySelector("video")!;
  video.muted = false;
  video.onplay = () => button.classList.add("is-on");
  video.onpause = () => button.classList.remove("is-on");
  if (video.paused) void video.play().catch(() => undefined);
  else video.pause();
}

function show(index: number, instant = false): void {
  if (!items[index]) return;
  current = index;
  drawTiles();
  el.reel.scrollTo({ left: index * el.reel.clientWidth, behavior: instant ? "instant" : "smooth" });
  marks();
  const [first, thumb] = [el.strip.children[0], el.strip.children[index]] as HTMLElement[];
  el.strip.scrollTo({ left: thumb!.offsetLeft - first!.offsetLeft - 82, behavior: instant ? "instant" : "smooth" });
  el.reel.querySelectorAll("video").forEach((video, i) => i !== index && video.pause());
}
addEventListener("resize", () => el?.reel?.isConnected && show(current, true));

function marks(): void {
  if (!el?.strip?.isConnected) return;
  items.forEach((item, index) => {
    const button = el.strip.children[index] as HTMLElement | undefined;
    if (!button) return;
    button.setAttribute("aria-current", String(index === current));
    button.querySelector("i")!.style.width = item.progress < 1 ? `${Math.max(6, (item.making ?? item.progress) * 100)}%` : "0";
  });
  el.count.textContent = `${current + 1} / ${items.length}`;
  el.count.hidden = items.length < 2;
  (el.tools.querySelector('[data-do="left"]') as HTMLButtonElement).disabled = current === 0;
  (el.tools.querySelector('[data-do="right"]') as HTMLButtonElement).disabled = current >= items.length - 1;
  for (const [name, off] of [["prev", current === 0], ["next", current >= items.length - 1]] as const) {
    app.querySelector<HTMLElement>(`.igmcp-ig__turn[data-do="${name}"]`)!.hidden = off;
  }
  [...el.bars.children].forEach((bar, i) => bar.classList.toggle("is-on", i <= current));
  [...el.dots.children].forEach((dot, i) => dot.classList.toggle("is-on", i === Math.min(current, 4)));
}

/* Caption */

const captionLength = (): number => [...$<HTMLTextAreaElement>("text").value].length;

function counter(): void {
  const left = CAPTION_MAX - captionLength();
  el.left.textContent = left < 0 ? `${-left} too many` : left <= 300 ? `${left} left` : "";
  el.left.classList.toggle("is-bad", left < 0);
}

let saving: ReturnType<typeof setTimeout> | undefined;
/** Everything chosen so far is kept as a draft, so a refresh or a closed page loses nothing. */
function saveNow(): void {
  clearTimeout(saving);
  saving = undefined;
  const typed = { caption: $<HTMLTextAreaElement>("text").value, format, shape: shapeToSend(), publish_at: later && at.getTime() > Date.now() + 90_000 ? at.toISOString() : null };
  const state = stateOf(typed);
  known = [...new Set([...known, state])];
  const kept = JSON.stringify({ ...typed, from: known });
  note(kept);
  const { publish_at: when, ...rest } = typed;
  const body = JSON.stringify({ ...rest, when });
  void fetch(`${boot.base}/save`, { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true })
    .then((res) => {
      if (passing(res.ok ? 200 : res.status)) throw new Error("again");
      if (note() !== kept) return;
      known = [state];
      note("");
    })
    .catch(() => {
      if (!busy && el.go.isConnected) saving ??= setTimeout(saveNow, 5_000);
    });
}
function saveSoon(): void {
  clearTimeout(saving);
  saving = setTimeout(saveNow, 400);
}
addEventListener("pagehide", () => saving && !busy && el?.go?.isConnected && saveNow());
const shapeToSend = (): Shape => (format === "story" ? (storyFill ? "portrait" : "auto") : shape);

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
  if (!open) return;
  if (!el.emoji.childElementCount) buildEmoji();
  const search = el.emoji.querySelector("input")!;
  search.value = "";
  search.dispatchEvent(new Event("input"));
  // On a phone the keyboard would cover the pictures before anybody has looked at them.
  if (!sheetOpen() && matchMedia("(pointer: fine)").matches) search.focus({ preventScroll: true });
}

function buildEmoji(): void {
  el.emoji.innerHTML = `<label class="igmcp-emoji__find">${I.find}<input type="search" placeholder="Search: cake, happy, Poland" aria-label="Search emojis" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done"></label><div class="igmcp-emoji__tabs" role="tablist"></div><div class="igmcp-emoji__grid"></div>`;
  const [search, tabs, grid] = [el.emoji.querySelector("input")!, el.emoji.querySelector(".igmcp-emoji__tabs")!, el.emoji.querySelector(".igmcp-emoji__grid")!];
  let groups: EmojiGroup[] = [popular];
  const note = (text: string): void => {
    const p = document.createElement("p");
    p.textContent = text;
    grid.replaceChildren(p);
  };
  const fill = (items: Emoji[]): void => {
    grid.replaceChildren(
      ...items.map(({ char, words }) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = char;
        if (words) button.title = words.split(" ").slice(0, 4).join(" ");
        return button;
      }),
    );
    grid.scrollTop = 0;
  };
  const open = (index: number): void => {
    search.value = "";
    [...tabs.children].forEach((tab, i) => tab.setAttribute("aria-selected", String(i === index)));
    const { items } = groups[index]!;
    fill(index ? items : [...new Set([...recent(), ...items.map((item) => item.char)])].map((char) => ({ char, words: "" })));
  };
  const drawTabs = (): void => {
    tabs.replaceChildren(
      ...groups.map((group, index) => {
        const tab = document.createElement("button");
        tab.type = "button";
        tab.textContent = group.tab;
        tab.title = group.name;
        tab.setAttribute("role", "tab");
        tab.setAttribute("aria-label", group.name);
        tab.addEventListener("click", () => open(index));
        return tab;
      }),
    );
  };
  const find = (): void => {
    if (!search.value.trim()) return open(0);
    for (const tab of tabs.children) tab.setAttribute("aria-selected", "false");
    if (groups.length === 1) return note("One moment");
    const found = findEmoji(groups, search.value);
    if (found.length) fill(found);
    else note("Nothing found. Try another word.");
  };
  const load = (): void => {
    loadEmoji(boot.emoji).then((rest) => {
      groups = [popular, ...rest];
      drawTabs();
      find();
    }, () => search.value.trim() && note("The search did not load. Check your internet and try again."));
  };
  const pick = (char: string): void => {
    type(char);
    try {
      localStorage.setItem(RECENT, JSON.stringify([...new Set([char, ...recent()])].slice(0, 16)));
    } catch {
      // Private windows can refuse storage. Recent emojis are only a convenience.
    }
  };
  search.addEventListener("input", () => {
    if (groups.length === 1) load();
    find();
  });
  search.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      const first = grid.querySelector("button");
      if (first && search.value.trim()) pick(first.textContent!);
    } else if (event.key === "Escape" && !sheetOpen()) {
      toggleEmoji();
      el.text.focus();
    }
  });
  grid.addEventListener("click", (event) => {
    const button = (event.target as Element).closest("button");
    if (button) pick(button.textContent!);
  });
  // Keep the cursor where it is while picking on a computer.
  el.emoji.addEventListener("mousedown", (event) => event.target !== search && event.preventDefault());
  drawTabs();
}

/* When */

/** Closing the picker the first time means "never mind", so the post goes back to Now. */
function pickTime(first = false): void {
  openPicker({
    value: at, maxDays: boot.max_days,
    onPick(value) {
      at = value;
      later = asked = true;
      hush();
      refresh();
      saveSoon();
    },
    onNow: later && asked ? () => {
      later = false;
      refresh();
      saveSoon();
    } : undefined,
    onClose(picked) {
      closedAt = Date.now();
      if (picked || !first) return;
      later = false;
      refresh();
      saveSoon();
    },
  });
}

let told = "";
function refresh(): void {
  if (!el?.go?.isConnected) return;
  const wrong = mismatch();
  for (const button of app.querySelectorAll<HTMLElement>("button[data-format]")) {
    button.setAttribute("aria-pressed", String(button.dataset.format === format));
  }
  const why = wrong?.why ?? switched;
  if (why && why !== told) say(why);
  told = why;
  for (const button of app.querySelectorAll<HTMLElement>("[data-when]")) {
    button.setAttribute("aria-pressed", String((button.dataset.when === "later") === later));
  }
  $<HTMLButtonElement>("slot").disabled = !later;
  el.day.textContent = later ? sayDay(at, true) : "Right away";
  el.hour.textContent = later ? `${clock(at)}, ${zone()}` : "When you press Post";
  const go = $<HTMLButtonElement>("go");
  const uploading = items.find((item) => item.progress < 1);
  const making = items.find((item) => item.making !== undefined);
  const locked = reason === LOCKED;
  go.disabled = !locked && (busy || sending || Boolean(uploading));
  // A computer has room for the whole sentence. In the bar on a phone the time already stands beside the button.
  const label = (long: string, short = long, icon = ""): void => {
    const [a, b] = [document.createElement("span"), document.createElement("span")];
    a.textContent = long;
    b.innerHTML = icon;
    b.append(short);
    go.replaceChildren(a, b);
  };
  if (locked) label("Type your password", "Password");
  else if (waiting) label("Waiting for internet", "Waiting");
  else if (busy) label("One moment", "Wait");
  else if (making) label(`Getting it ready ${Math.round(making.making! * 100)}%`, `Wait ${Math.round(making.making! * 100)}%`);
  else if (uploading) {
    const done = items.reduce((sum, item) => sum + item.progress, 0) / items.length;
    label(`Uploading ${Math.round(done * 100)}%`, `${Math.round(done * 100)}%`);
  } else if (sending) label("Getting it ready", "Wait");
  else if (wrong) label(`Make it a ${named(wrong.to)}`);
  else {
    const verb = format === "post" ? "Post" : `Post ${named(format)}`;
    label(later ? `${verb} ${sayDay(at)} at ${clock(at)}` : `${verb} now`, later ? "Schedule" : "Post", later ? I.day : I.share);
  }
  go.classList.toggle("is-waiting", !items.length);
  el.many.textContent = items.length ? String(items.length) : "";
  el.wrote.innerHTML = format !== "story" && $<HTMLTextAreaElement>("text").value.trim() ? I.tick : "";
  el.barDay.textContent = later ? sayDay(at, true).replace(/^\w+day (?=\d)/, "") : "Right now";
  el.barTime.textContent = later ? clock(at) : "Or pick a time";
  // The little sky and the phone show the moment the post goes out.
  const moment = later ? at : new Date();
  el.clock.textContent = clock(moment).replace(/\s?[AP]M$/i, "");
  paintSky(el.slotSky, minutesOf(moment));
  paintSky(el.barSky, minutesOf(moment));
  paintSky(el.blank, minutesOf(moment));
  const ready = items.length > 0 && !uploading && !sending;
  const done = [ready && !wrong, format === "story" ? ready : Boolean($<HTMLTextAreaElement>("text").value.trim()), ready];
  for (const step of app.querySelectorAll<HTMLElement>("[data-step]")) {
    const ok = Boolean(done[Number(step.dataset.step) - 1]);
    if (step.classList.contains("is-done") === ok) continue;
    step.classList.toggle("is-done", ok);
    step.innerHTML = ok ? I.tick : step.dataset.step!;
  }
}

let quiet: ReturnType<typeof setTimeout> | undefined;
function say(message: string, undo = false): void {
  clearTimeout(quiet);
  quiet = setTimeout(hush, 9_000);
  el.said.textContent = message;
  el.restore.hidden = !undo;
  el.alert.hidden = false;
}
function hush(): void {
  if (el?.alert) el.alert.hidden = true;
  forget();
}

/* The one button */

function askForMedia(): void {
  say(format === "reel" ? "Add a video first." : "Add a photo or a video first.");
  // Point at the place to add it: the big box on a computer, the phone on a phone.
  const box = [el.space, el.add].find((node) => node.offsetParent)!;
  box.scrollIntoView({ block: "center", behavior: "smooth" });
  box.animate([{ transform: "none" }, { transform: "scale(0.95)" }, { transform: "scale(1.03)" }, { transform: "none" }], { duration: 450, easing: "ease-out" });
}

async function go(): Promise<void> {
  // The password page comes first, then this page goes on where it was.
  if (reason === LOCKED) return location.reload();
  if (busy) return;
  hush();
  if (!items.length) return askForMedia();
  const wrong = mismatch();
  if (wrong) return setFormat(wrong.to);
  const time = later ? at : null;
  if (time && time.getTime() < Date.now() + 60_000) return say("That time has already passed. Pick a later one.");
  if (captionLength() > CAPTION_MAX) return say("The caption is too long. Make it a little shorter.");
  busy = true;
  refresh();
  clearTimeout(saving);
  try {
    forget();
    const r = ratio();
    for (const item of items) {
      if (item.kind !== "photo") continue;
      const img = await loadImage(item.src);
      const { blob } = await toJpeg(img, r, wholePhoto(), format === "story" ? 1080 : 1440, format === "story" ? 1920 : 1800);
      await insist(`media/${item.id}/final`, "PUT", blob);
    }
    const ids = items.map((item) => item.id);
    await insist("order", "POST", { ids });
    const caption = $<HTMLTextAreaElement>("text").value;
    await insist("publish", "POST", { ids, caption, format, shape: shapeToSend(), when: time?.toISOString() ?? null }).catch(async (err: unknown) => {
      // The first try may have worked with only its answer lost. What the server says now is what counts.
      const now = await insist<ServerPost>("state");
      if (now.status === "draft" || now.status === "failed") throw err;
    });
    post = { ...post, status: time ? "scheduled" : "queued", caption, publish_at: time?.toISOString() ?? null, error: null, format };
    busy = false;
    note("");
    mountEnd();
  } catch (err) {
    busy = false;
    refresh();
    say(err instanceof Error && (err instanceof ApiError || err instanceof MediaProblem) ? err.message : "Something went wrong. Please try again.");
  }
}

/* After pressing it */

function mountEnd(undoFor = post.status === "queued" ? 15 : 0): void {
  clearTimeout(poll);
  const when = post.publish_at ? new Date(post.publish_at) : null;
  const wait = when && when.getTime() > Date.now();
  const words: Record<string, [string, string]> = {
    queued: ["Posting", ""],
    working: wait ? ["Nearly time", `It goes out at ${clock(when)}.`] : ["Posting", "You can close this page. It will finish by itself."],
    scheduled: when ? [`${sayDay(when, true)} at ${clock(when)}`, "It will be posted by itself. You can close this page."] : ["Scheduled", ""],
    posted: [`Your ${named(post.format)} is on Instagram`, ""],
  };
  const [title, line] = words[post.status] ?? ["Posting", ""];
  app.innerHTML = `${who}<main class="igmcp-end"><div class="igmcp-print"></div><h1 tabindex="-1"></h1><p class="igmcp-lead"></p><div class="igmcp-end__act"><a class="igmcp-btn" target="_blank" rel="noopener" hidden>See it</a><button class="igmcp-btn igmcp-btn--plain" type="button" hidden></button></div></main>`;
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
  undo.textContent = post.status === "scheduled" ? "Change it" : "Stop, do not post";
  undo.onclick = async () => {
    undo.disabled = true;
    clearInterval(tick);
    try {
      await api("undo", "POST", {});
      const booked = post.status === "scheduled";
      post = { ...post, status: "draft" };
      mountEditor();
      say(booked ? "It is no longer scheduled. Press the yellow button when you are ready." : "Stopped. Nothing was posted.");
    } catch (err) {
      undo.hidden = true;
      lead.textContent = (err as Error).message;
    }
  };
  // Counting down out loud: nothing is public until it reaches zero.
  const end = Date.now() + undoFor * 1000;
  const count = (): void => {
    const left = Math.ceil((end - Date.now()) / 1000);
    if (post.status === "queued" && left > 0) {
      h1.textContent = `Posting in ${left}`;
      lead.textContent = "Not on Instagram yet.";
      return;
    }
    clearInterval(tick);
    if (post.status !== "queued" || !undo.isConnected) return;
    undo.hidden = true;
    h1.textContent = "Posting";
    lead.textContent = "You can close this page. It will finish by itself.";
  };
  const tick = setInterval(count, 250);
  if (canUndo && post.status === "queued") count();

  if (post.status !== "posted") poll = setTimeout(check, post.status === "scheduled" ? 20_000 : 2_500);
}

async function check(): Promise<void> {
  try {
    const next = await api<ServerPost>("state");
    const changed = next.status !== post.status;
    post = next;
    if (next.status === "failed" || next.status === "draft") {
      later = false;
      // Stories that did go out are no longer part of the draft.
      items = items.filter((item) => next.media.some((media) => media.id === item.id));
      current = 0;
      return mountEditor();
    }
    if (changed) return mountEnd(0);
  } catch {
    // Offline for a moment: keep asking.
  }
  poll = setTimeout(check, post.status === "scheduled" ? 20_000 : 2_500);
}

const open = post.status === "draft" || post.status === "failed";
const add = (from: Omit<ServerMedia, "ready" | "size">, src: string, progress: number): Item => {
  const { id, kind, width, height } = from;
  const item: Item = { key: nextKey++, id, kind, width, height, duration: from.duration ?? 0, src, progress };
  items.push(item);
  return item;
};
// Files that were on their way when the page closed go on from the copies kept in this browser.
const { mine: kept, gone: missing } = open ? await unfinished(post.id) : { mine: [], gone: [] };
// The page before a reload may have finished a file after this page was made: then its copy is gone, but the file is there.
if (post.media.some((media) => !media.ready && !kept.some((copy) => copy.id === media.id))) {
  post.media = await api<ServerPost>("state").then((now) => now.media, () => post.media);
}
const again: Array<[Item, Kept]> = [];
const lostIds = new Set(missing);
for (const media of post.media) {
  const copy = kept.find((one) => one.id === media.id && one.blob.size === media.size);
  if (media.ready) add(media, `${boot.base}/media/${media.id}`, 1);
  else if (copy) again.push([add(media, URL.createObjectURL(copy.blob), 0), copy]);
  else lostIds.add(media.id);
  if (media.ready) lostIds.delete(media.id);
}
for (const copy of kept) {
  if (!post.media.some((media) => media.id === copy.id)) again.push([add(copy, URL.createObjectURL(copy.blob), 0), copy]);
}
const lost = lostIds.size;
if (open) {
  mountEditor();
  if (lost) say(lost === 1 ? "One file did not finish uploading. Add it again." : `${lost} files did not finish uploading. Add them again.`);
  for (const [item, copy] of again) upload(item, copy.blob, copy.type);
  if (note()) saveSoon();
} else mountEnd(0);
