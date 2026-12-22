// instagram-mcp/src/web/picker.ts
// The day and time picker: one-tap suggestions, a calendar, and a sky where you drag the sun to set the time.

const DAY_MINUTES = 1440;
const calm = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;
const icon = (path: string): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;

/* Saying dates and times */

const two = (n: number): string => String(n).padStart(2, "0");
const dayKey = (d: Date): string => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const daysApart = (a: Date, b: Date): number => Math.round((Date.parse(dayKey(a)) - Date.parse(dayKey(b))) / 86_400_000);
const on = (d: Date, addDays: number, minutes = 0): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + addDays, 0, minutes);
export const minutesOf = (d: Date): number => d.getHours() * 60 + d.getMinutes();

export const tomorrowAtNine = (): Date => on(new Date(), 1, 540);
export const clock = (d: Date): string => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
export function sayDay(d: Date, long = false): string {
  const days = daysApart(d, new Date());
  if (days === 0) return long ? "Today" : "today";
  if (days === 1) return long ? "Tomorrow" : "tomorrow";
  return d.toLocaleDateString("en-GB", long ? { weekday: "long", day: "numeric", month: "long" } : { weekday: "short", day: "numeric", month: "short" });
}
/** "Bangkok time", so nobody has to wonder whose clock this is. */
export function zone(): string {
  const city = Intl.DateTimeFormat().resolvedOptions().timeZone?.split("/").pop()?.replace(/_/g, " ");
  return city && /^[A-Z][a-z]/.test(city) ? `${city} time` : "Your local time";
}

/** Reads what people really type: 9, 9pm, 930, 9.30, 21:30. Without am or pm it keeps the half of the day already shown. */
function readTime(typed: string, now: number, twelveHour: boolean): number | null {
  const match = /^(\d{1,2})(?:\s*[:.,h ]?\s*(\d{2}))?\s*(?:([ap])\.?\s*m?\.?)?$/i.exec(typed.trim());
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = Number(match[2] ?? 0);
  const half = match[3]?.toLowerCase() ?? (twelveHour && hours >= 1 && hours <= 12 ? (now >= 720 ? "p" : "a") : "");
  if (half) {
    if (hours > 12 || hours < 1) return null;
    hours = (hours % 12) + (half === "p" ? 12 : 0);
  }
  return hours < 24 && minutes < 60 ? hours * 60 + minutes : null;
}

/* The sky */

// Minute of the day, colour at the top, colour at the horizon.
const SKY: Array<[number, string, string]> = [
  [0, "101a3d", "2b3a6e"], [290, "1d2a5c", "5b5a93"], [370, "6f9fdc", "ffb98a"], [480, "8fd3f4", "e2f5ff"], [720, "5cbcf0", "c9ecff"],
  [990, "7cc7ef", "ffe9b8"], [1090, "6474bb", "ff9a62"], [1180, "26326b", "7a5f9c"], [1270, "141e47", "324178"], [1440, "101a3d", "2b3a6e"],
];
function mix(a: string, b: string, t: number): string {
  const part = (i: number): number => {
    const [x, y] = [parseInt(a.slice(i, i + 2), 16), parseInt(b.slice(i, i + 2), 16)];
    return Math.round(x + (y - x) * t);
  };
  return `rgb(${part(0)} ${part(2)} ${part(4)})`;
}
export function paintSky(sky: HTMLElement, minutes: number): void {
  const next = Math.max(1, SKY.findIndex(([at]) => at >= minutes));
  const [a, b] = [SKY[next - 1]!, SKY[next]!];
  const t = (minutes - a[0]) / (b[0] - a[0]);
  const day = minutes >= 360 && minutes < 1080;
  const height = Math.sin((((minutes + 1080) % 720) / 720) * Math.PI);
  const night = Math.max(0, Math.min(1, minutes < 720 ? (390 - minutes) / 90 : (minutes - 1060) / 90));
  const set = (name: string, value: string | number): void => sky.style.setProperty(name, String(value));
  set("--top", mix(a[1], b[1], t));
  set("--low", mix(a[2], b[2], t));
  set("--at", minutes / DAY_MINUTES);
  set("--y", `${66 - 41 * height}%`);
  set("--night", night);
  sky.classList.toggle("is-night", !day);
}

export const SCENE = `<span class="igmcp-sky__stars"></span><span class="igmcp-sky__cloud"></span><span class="igmcp-sky__cloud is-small"></span>
<span class="igmcp-sky__sun"></span><span class="igmcp-sky__moon"></span>
<svg class="igmcp-sky__land" viewBox="0 0 400 44" preserveAspectRatio="none" aria-hidden="true"><path fill="#8CCB8A" d="M0 22C50 4 96 8 150 20s100 10 150-4 76-8 100-2v30H0z"/><path fill="#5FAE74" d="M0 32c60-14 110-10 170-2s150 8 230-10v24H0z"/></svg>
<svg class="igmcp-sky__house" viewBox="0 0 44 34" aria-hidden="true"><path fill="#FFF6E3" d="M8 15h24v17H8z"/><path fill="#E8503A" d="M4 16 20 3l16 13z"/><path fill="#B93C29" d="M27 4h4v7l-4-3z"/><path fill="#8A5A3C" d="M12 22h6v10h-6z"/><path fill="#9CC9DE" d="M22 20h7v6h-7z"/><path class="igmcp-sky__lamp" fill="#FFD21F" d="M22 20h7v6h-7z"/></svg>
<span class="igmcp-sky__past"></span>`;

/* The picker */

export function openPicker(options: { value: Date; maxDays: number; onPick(value: Date): void; onNow?(): void; onClose(picked: boolean): void }): void {
  const last = new Date(Date.now() + options.maxDays * 86_400_000 - 60_000);
  /** The first moment that can still be chosen, on a five minute mark. */
  const soonest = (): Date => new Date(Math.ceil((Date.now() + 180_000) / 300_000) * 300_000);
  const twelveHour = Boolean(Intl.DateTimeFormat([], { hour: "numeric" }).resolvedOptions().hour12);

  let value = options.value;
  let shown = value;
  let moved = false;
  let picked = false;

  const dialog = document.createElement("dialog");
  dialog.className = "igmcp-cal";
  dialog.setAttribute("aria-labelledby", "igmcp-cal-title");
  dialog.innerHTML = `<header><h2 id="igmcp-cal-title" tabindex="-1" autofocus>When should it go out?</h2><button type="button" class="igmcp-cal__round" data-p="close" aria-label="Close without changing">${icon('<path d="M6 6l12 12M18 6L6 18"/>')}</button></header>
<div class="igmcp-cal__body">
<div class="igmcp-cal__quick" data-p="quick" role="group" aria-label="Suggestions"></div>
<section class="igmcp-cal__month" aria-label="Day">
  <div class="igmcp-cal__bar"><button type="button" class="igmcp-cal__round" data-p="prev" aria-label="Month before">${icon('<path d="M15 5l-7 7 7 7"/>')}</button><strong data-p="month" aria-live="polite"></strong><button type="button" class="igmcp-cal__round" data-p="next" aria-label="Month after">${icon('<path d="M9 5l7 7-7 7"/>')}</button></div>
  <div class="igmcp-cal__week" data-p="week" aria-hidden="true"></div>
  <div class="igmcp-cal__days" data-p="days" role="group" aria-label="Days"></div>
</section>
<section class="igmcp-cal__time" aria-label="Time">
  <div class="igmcp-cal__clock"><button type="button" class="igmcp-cal__round" data-p="less" aria-label="5 minutes earlier">${icon('<path d="M5 12h14"/>')}</button><button type="button" class="igmcp-cal__face" data-p="face"></button><button type="button" class="igmcp-cal__round" data-p="more" aria-label="5 minutes later">${icon('<path d="M12 5v14M5 12h14"/>')}</button></div>
  <div class="igmcp-sky" data-p="sky">${SCENE}<input data-p="range" type="range" min="0" max="1440" step="15" aria-label="Time of day"></div>
  <div class="igmcp-cal__ticks" data-p="ticks" aria-hidden="true"></div>
  <p class="igmcp-cal__hint" data-p="hint" role="status"></p>
</section>
</div>
<footer><button type="button" class="igmcp-btn" data-p="done"></button></footer>
<div class="igmcp-roll" data-p="roll" hidden><div class="igmcp-roll__card" role="group" aria-label="What time?">
  <div class="igmcp-sky" data-p="rollSky">${SCENE}<input data-p="rollRange" type="range" min="0" max="1440" step="15" aria-label="Time of day"></div>
  <label class="igmcp-roll__type"><input data-p="typed" type="text" aria-label="Time. You can type it" autocomplete="off" spellcheck="false" enterkeyhint="done" maxlength="12"><span>Move the sun, scroll, or type it</span></label>
  <div class="igmcp-roll__wheels" data-p="wheels"></div>
  <div class="igmcp-roll__end"><button type="button" class="igmcp-btn igmcp-btn--plain" data-p="back">Back</button><button type="button" class="igmcp-btn" data-p="set"></button></div>
</div></div>`;
  const ui = Object.fromEntries([...dialog.querySelectorAll<HTMLElement>("[data-p]")].map((node) => [node.dataset.p!, node])) as Record<string, HTMLElement>;
  const typed = ui.typed as HTMLInputElement;
  const range = ui.range as HTMLInputElement;

  /** Every change comes through here, so a time in the past can never be shown or saved. */
  function choose(next: Date): void {
    const first = soonest();
    moved = next < first;
    value = moved ? first : next > last ? last : next;
    if (value.getMonth() !== shown.getMonth() || value.getFullYear() !== shown.getFullYear()) turn(value);
    else drawDays();
    drawTime();
  }
  const setMinutes = (minutes: number): void => choose(on(value, 0, Math.max(0, Math.min(DAY_MINUTES - 5, minutes))));

  /* Suggestions */

  const now = new Date();
  const weekday = now.getDay();
  const ideas: Array<[string, Date]> = [
    // Once a time is set, the way back to "now" is worth more than "in an hour".
    options.onNow ? ["Right now", now] : ["In an hour", new Date(Math.ceil((now.getTime() + 3_600_000) / 300_000) * 300_000)],
    ...(now.getHours() < 17 ? [["This evening", on(now, 0, 1140)] as [string, Date]] : []),
    ["Tomorrow morning", on(now, 1, 540)],
    ["Tomorrow evening", on(now, 1, 1140)],
    // From Friday on, tomorrow or today is already the weekend.
    weekday >= 1 && weekday <= 4 ? ["Saturday", on(now, 6 - weekday, 600)] : ["Monday morning", on(now, ((8 - weekday) % 7) || 7, 540)],
  ];
  const quick = ideas.slice(0, 4).map(([label, date]) => {
    const button = document.createElement("button");
    button.type = "button";
    const [name, time] = [document.createElement("strong"), document.createElement("span")];
    name.textContent = label;
    time.textContent = date === now ? "Do not wait" : clock(date);
    button.append(name, time);
    button.addEventListener("click", () => {
      if (date !== now) return choose(date);
      picked = true;
      options.onNow!();
      close();
    });
    ui.quick!.append(button);
    return { button, date };
  });

  /* Calendar */

  type WeekInfo = { firstDay: number };
  const locale = new Intl.Locale(navigator.language || "en-GB") as Intl.Locale & { getWeekInfo?(): WeekInfo; weekInfo?: WeekInfo };
  const weekStart = (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 1;
  for (let i = 0; i < 7; i++) {
    const name = document.createElement("span");
    name.textContent = new Date(2024, 0, weekStart + i).toLocaleDateString("en-GB", { weekday: "short" });
    ui.week!.append(name);
  }

  function drawDays(): void {
    const [year, month] = [shown.getFullYear(), shown.getMonth()];
    const first = soonest();
    ui.month!.textContent = shown.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    (ui.prev as HTMLButtonElement).disabled = new Date(year, month, 1) <= first;
    (ui.next as HTMLButtonElement).disabled = new Date(year, month + 1, 1) > last;
    const blanks = (new Date(year, month, 1).getDay() - (weekStart % 7) + 7) % 7;
    const cells: HTMLElement[] = [];
    let tabStop: HTMLButtonElement | undefined;
    for (let day = 1; day <= new Date(year, month + 1, 0).getDate(); day++) {
      const date = new Date(year, month, day);
      const cell = document.createElement("button");
      cell.type = "button";
      cell.textContent = String(day);
      cell.dataset.day = String(day);
      cell.tabIndex = -1;
      cell.disabled = daysApart(date, first) < 0 || date > last;
      const picked = daysApart(date, value) === 0;
      cell.setAttribute("aria-pressed", String(picked));
      cell.setAttribute("aria-label", date.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }));
      if (daysApart(date, new Date()) === 0) cell.setAttribute("aria-current", "date");
      if (day === 1) cell.style.gridColumnStart = String(blanks + 1);
      if (picked || (!tabStop && !cell.disabled)) tabStop = cell;
      cells.push(cell);
    }
    if (tabStop) tabStop.tabIndex = 0;
    ui.days!.replaceChildren(...cells);
  }

  /** Shows another month and slides it in from the side it comes from. */
  function turn(to: Date): void {
    const forward = to > shown;
    shown = new Date(to.getFullYear(), to.getMonth(), 1);
    drawDays();
    if (!calm()) ui.days!.animate([{ transform: `translateX(${forward ? 28 : -28}px)`, opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 220, easing: "cubic-bezier(.2,.8,.2,1)" });
  }
  const flip = (by: number): void => {
    if (!(ui[by < 0 ? "prev" : "next"] as HTMLButtonElement).disabled) turn(new Date(shown.getFullYear(), shown.getMonth() + by, 1));
  };
  ui.prev!.addEventListener("click", () => flip(-1));
  ui.next!.addEventListener("click", () => flip(1));

  const focusDay = (): void => ui.days!.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
  ui.days!.addEventListener("click", (event) => {
    const day = Number((event.target as Element).closest<HTMLElement>("[data-day]")?.dataset.day);
    if (!day) return;
    choose(new Date(shown.getFullYear(), shown.getMonth(), day, 0, minutesOf(value)));
    focusDay();
  });
  ui.days!.addEventListener("keydown", (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    const from = Number((event.target as HTMLElement).dataset.day);
    if (!step || !from) return;
    event.preventDefault();
    const next = new Date(shown.getFullYear(), shown.getMonth(), from + step, 0, minutesOf(value));
    if (daysApart(next, soonest()) < 0 || next > last) return;
    choose(next);
    focusDay();
  });
  let touch: Touch | undefined;
  ui.days!.addEventListener("touchstart", (event) => (touch = event.touches[0]), { passive: true });
  ui.days!.addEventListener("touchend", (event) => {
    const end = event.changedTouches[0];
    if (!touch || !end) return;
    const [x, y] = [end.clientX - touch.clientX, end.clientY - touch.clientY];
    if (Math.abs(x) > 48 && Math.abs(x) > Math.abs(y) * 1.5) flip(x < 0 ? 1 : -1);
  }, { passive: true });

  /* Time */

  for (const hour of [6, 12, 18]) {
    const tick = document.createElement("span");
    const at = new Date(2024, 0, 1, hour);
    tick.textContent = twelveHour ? at.toLocaleTimeString([], { hour: "numeric" }) : clock(at);
    tick.style.setProperty("--at", String(hour / 24));
    ui.ticks!.append(tick);
  }

  function drawTime(): void {
    const minutes = minutesOf(value);
    const first = soonest();
    ui.face!.textContent = clock(value);
    ui.face!.setAttribute("aria-label", `${clock(value)}. Change the time`);
    range.value = String(minutes);
    range.setAttribute("aria-valuetext", clock(value));
    paintSky(ui.sky!, minutes);
    ui.sky!.style.setProperty("--past", String(daysApart(value, first) === 0 ? minutesOf(first) / DAY_MINUTES : 0));
    ui.sky!.classList.toggle("has-past", daysApart(value, new Date()) === 0);
    ui.hint!.textContent = moved ? "That time has passed. This is the soonest." : zone();
    ui.done!.textContent = `Choose ${sayDay(value)} at ${clock(value)}`;
    for (const { button, date } of quick) button.setAttribute("aria-pressed", String(date.getTime() === value.getTime()));
  }
  range.addEventListener("input", () => setMinutes(Number(range.value)));
  ui.less!.addEventListener("click", () => setMinutes(Math.ceil(minutesOf(value) / 5) * 5 - 5));
  ui.more!.addEventListener("click", () => setMinutes(Math.floor(minutesOf(value) / 5) * 5 + 5));

  /* The time in big rolling wheels, for people who would rather not drag the sun */

  const ROW = 48;
  let draft = 0;
  type Wheel = { node: HTMLElement; at: number; show(minutes: number): number; take(index: number): number };
  function wheel(label: string, rows: string[], show: Wheel["show"], take: Wheel["take"]): Wheel {
    const node = document.createElement("div");
    node.tabIndex = 0;
    node.setAttribute("role", "spinbutton");
    node.setAttribute("aria-label", label);
    for (const text of rows) {
      const row = document.createElement("span");
      row.textContent = text;
      node.append(row);
    }
    const self: Wheel = { node, at: -1, show, take };
    const turnTo = (index: number): void => node.scrollTo({ top: Math.max(0, Math.min(rows.length - 1, index)) * ROW, behavior: calm() ? "instant" : "smooth" });
    node.addEventListener("scroll", () => {
      const index = Math.max(0, Math.min(rows.length - 1, Math.round(node.scrollTop / ROW)));
      if (index === self.at) return;
      mark(self, index);
      draft = take(index);
      typed.value = clock(on(value, 0, draft));
      drawRoll();
    }, { passive: true });
    node.addEventListener("click", (event) => {
      const index = [...node.children].indexOf(event.target as Element);
      if (index >= 0) turnTo(index);
    });
    node.addEventListener("keydown", (event) => {
      const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
      if (!step) return;
      event.preventDefault();
      turnTo(self.at + step);
    });
    ui.wheels!.append(node);
    return self;
  }
  function mark(self: Wheel, index: number): void {
    self.node.children[self.at]?.classList.remove("is-on");
    self.at = index;
    const row = self.node.children[index]!;
    row.classList.add("is-on");
    self.node.setAttribute("aria-valuenow", String(index));
    self.node.setAttribute("aria-valuetext", row.textContent!);
  }
  const hourOf = (minutes: number): number => Math.floor(minutes / 60);
  const wheels: Wheel[] = [
    twelveHour
      ? wheel("Hour", ["12", ...Array.from({ length: 11 }, (_, i) => String(i + 1))], (m) => hourOf(m) % 12, (i) => (draft >= 720 ? 720 : 0) + i * 60 + (draft % 60))
      : wheel("Hour", Array.from({ length: 24 }, (_, i) => two(i)), hourOf, (i) => i * 60 + (draft % 60)),
    wheel("Minutes", Array.from({ length: 12 }, (_, i) => two(i * 5)), (m) => Math.floor((m % 60) / 5), (i) => hourOf(draft) * 60 + i * 5),
    ...(twelveHour ? [wheel("Morning or evening", ["AM", "PM"], (m) => (m >= 720 ? 1 : 0), (i) => (draft % 720) + i * 720)] : []),
  ];
  const passed = (): boolean => on(value, 0, draft) < soonest();
  function drawRoll(): void {
    const time = clock(on(value, 0, draft));
    paintSky(ui.rollSky!, draft);
    rollRange.value = String(draft);
    rollRange.setAttribute("aria-valuetext", time);
    (ui.set as HTMLButtonElement).disabled = passed();
    ui.set!.textContent = passed() ? "Already passed" : `Set ${time}`;
  }
  const rollRange = ui.rollRange as HTMLInputElement;
  rollRange.addEventListener("input", () => {
    // The far right is the last moment of this day, not the first of the next one.
    draft = Math.min(Number(rollRange.value), DAY_MINUTES - 5);
    typed.value = clock(on(value, 0, draft));
    setWheels();
  });
  /** Turns the wheels to the time without them reporting it back as a choice. */
  function setWheels(): void {
    for (const each of wheels) {
      mark(each, each.show(draft));
      each.node.scrollTo({ top: each.at * ROW, behavior: "instant" });
    }
    drawRoll();
  }
  function roll(open: boolean): void {
    ui.roll!.hidden = !open;
    for (const part of dialog.children) if (part !== ui.roll) (part as HTMLElement).inert = open;
    if (!open) return ui.face!.focus();
    draft = minutesOf(value);
    // Hours of today that are gone are striped here too.
    ui.rollSky!.classList.toggle("has-past", ui.sky!.classList.contains("has-past"));
    ui.rollSky!.style.setProperty("--past", ui.sky!.style.getPropertyValue("--past"));
    setWheels();
    typed.value = clock(value);
    // With a mouse there is a keyboard, so typing works at once. On a phone it would cover the wheels.
    if (matchMedia("(pointer: fine)").matches) {
      typed.focus();
      typed.select();
    } else wheels[0]!.node.focus();
  }
  ui.face!.addEventListener("click", () => roll(true));
  ui.back!.addEventListener("click", () => roll(false));
  ui.roll!.addEventListener("click", (event) => event.target === ui.roll && roll(false));
  ui.set!.addEventListener("click", () => {
    setMinutes(draft);
    roll(false);
  });
  typed.addEventListener("input", () => {
    const minutes = readTime(typed.value, draft, twelveHour);
    if (minutes === null) return;
    draft = minutes;
    setWheels();
  });
  typed.addEventListener("blur", () => (typed.value = clock(on(value, 0, draft))));
  typed.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !(ui.set as HTMLButtonElement).disabled) ui.set!.click();
  });

  /* Opening and closing */

  function close(): void {
    if (calm()) return dialog.close();
    dialog.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(24px)" }], { duration: 140, easing: "ease-in", fill: "forwards" });
    // A timer, not the animation's end: browsers pause animations in a tab nobody is looking at.
    setTimeout(() => dialog.close(), 140);
  }
  ui.close!.addEventListener("click", () => close());
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    if (ui.roll!.hidden) close();
    else roll(false);
  });
  // Only a press that starts and ends outside closes it, so letting go of the sun out there does not.
  let outside = false;
  dialog.addEventListener("pointerdown", (event) => (outside = event.target === dialog));
  dialog.addEventListener("click", (event) => event.target === dialog && outside && close());
  dialog.addEventListener("close", () => {
    dialog.remove();
    options.onClose(picked);
  });
  ui.done!.addEventListener("click", () => {
    const first = soonest();
    if (value.getTime() < Date.now() + 90_000) return choose(first);
    picked = true;
    options.onPick(value);
    close();
  });

  document.body.append(dialog);
  choose(value);
  moved = false;
  drawTime();
  dialog.showModal();
}
