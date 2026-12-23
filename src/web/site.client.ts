// instagram-mcp/src/web/site.client.ts
// Copy buttons, tabs, hidden boxes and checks while typing, on the home, guide and setup pages.
document.addEventListener("click", async (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>("[data-copy]");
  if (!button) return;
  try {
    await navigator.clipboard.writeText(button.dataset.copy ?? "");
    button.textContent = "Copied";
  } catch {
    const code = button.parentElement?.querySelector("code");
    if (code) getSelection()?.selectAllChildren(code);
    button.textContent = "Selected";
  }
  setTimeout(() => (button.textContent = "Copy"), 2000);
});

document.addEventListener("click", (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>("[data-show]");
  const input = button && (document.getElementById(button.dataset.show!) as HTMLInputElement);
  if (!button || !input) return;
  const masked = "masked" in input.dataset;
  const hidden = masked ? input.classList.contains("is-masked") : input.type === "password";
  if (masked) input.classList.toggle("is-masked", !hidden);
  else input.type = hidden ? "text" : "password";
  button.textContent = hidden ? "Hide" : "Show";
  input.focus();
});

/* Says while somebody pastes whether it is the right thing. The server checks again. */
const CHECKS: Record<string, (value: string) => string> = {
  "app-secret": (value) =>
    value.length !== 32
      ? `This is ${value.length} ${value.length === 1 ? "character" : "characters"}. The App secret has 32.`
      : /^[0-9a-f]+$/i.test(value)
        ? ""
        : "The App secret has only numbers and the letters a to f.",
  "login-url": (value) =>
    !/^https:\/\/([a-z]+\.)?(facebook|instagram)\.com\//.test(value)
      ? "This is not the Login URL. Use the Copy button on Meta."
      : /[?&]client_id=\d/.test(value)
        ? ""
        : "Part of the address is missing. Use the Copy button on Meta.",
};
document.addEventListener("input", (event) => {
  const input = event.target as HTMLInputElement;
  const check = CHECKS[input.dataset.check ?? ""];
  const says = document.getElementById(input.getAttribute("aria-describedby") ?? "");
  if (!check || !says) return;
  const value = input.value.trim();
  const wrong = value ? check(value) : "";
  says.textContent = value ? wrong || "Looks right" : "";
  says.classList.toggle("is-bad", Boolean(wrong));
});

const tabs = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
function choose(tab: HTMLButtonElement, focus = false): void {
  for (const other of tabs) {
    const on = other === tab;
    other.setAttribute("aria-selected", String(on));
    other.tabIndex = on ? 0 : -1;
    document.getElementById(other.getAttribute("aria-controls") ?? "")!.hidden = !on;
  }
  if (focus) tab.focus();
}
tabs.forEach((tab, index) => {
  tab.addEventListener("click", () => choose(tab));
  tab.addEventListener("keydown", (event) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (step) choose(tabs[(index + step + tabs.length) % tabs.length]!, true);
  });
});

/* The guide: ticks steps off and remembers them in this browser. */
const progress = document.querySelector<HTMLElement>("[data-progress]");
if (progress) {
  const KEY = "igmcp-guide-done";
  const steps = [...document.querySelectorAll<HTMLElement>("[data-step]")];
  let done = new Set<string>();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    if (Array.isArray(saved)) done = new Set(saved.filter((id): id is string => typeof id === "string"));
  } catch {
    // Storage can be blocked. The guide works without remembering.
  }
  const draw = (): void => {
    for (const step of steps) {
      const on = done.has(step.dataset.step!);
      step.classList.toggle("is-done", on);
      step.querySelector(".igmcp-done")!.setAttribute("aria-pressed", String(on));
    }
    const count = steps.filter((step) => done.has(step.dataset.step!)).length;
    progress.hidden = count === 0;
    progress.querySelector("i")!.style.width = `${(count / steps.length) * 100}%`;
    progress.querySelector("p")!.textContent = count === steps.length ? "All done" : `${count} of ${steps.length} done`;
  };
  for (const step of steps) {
    step.querySelector(".igmcp-done")!.addEventListener("click", () => {
      const id = step.dataset.step!;
      if (!done.delete(id)) done.add(id);
      try {
        localStorage.setItem(KEY, JSON.stringify([...done]));
      } catch {
        // See above.
      }
      draw();
    });
  }
  draw();
}
