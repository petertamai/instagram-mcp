// instagram-mcp/src/server/gate.ts
// The owner's password. Each browser is asked once and then remembered by a signed cookie.
// Until a password is chosen the gate stands open, so an install from before passwords keeps working.
import { hasPassword, PASSWORD_HASH, PASSWORD_MIN, PUBLIC_URL, SESSION_COOKIE, SESSION_TTL_S } from "./config";
import { safeEqual, sign } from "./crypto";
import { loadSettings, saveSetting, sql } from "./db";
import { rateLimited, readBody, readCookie, redirect } from "./http";
import { log } from "./log";
import { loginPage } from "./pages";

// The hash is part of what is signed, so a new password signs every other browser out.
const seal = (until: string): string => sign(`session.${until}.${PASSWORD_HASH}`);

export function signedIn(req: Request): boolean {
  const [until = "", seen = ""] = readCookie(req, SESSION_COOKIE).split(".");
  return hasPassword() && Number(until) > Date.now() && safeEqual(seen, seal(until));
}

export const locked = (req: Request): boolean => hasPassword() && !signedIn(req);

export function sessionCookie(): Record<string, string> {
  const until = String(Date.now() + SESSION_TTL_S * 1000);
  const secure = PUBLIC_URL.startsWith("https:") ? " Secure;" : "";
  return { "set-cookie": `${SESSION_COOKIE}=${until}.${seal(until)}; Max-Age=${SESSION_TTL_S}; Path=/; HttpOnly;${secure} SameSite=Lax` };
}

/** Sends the person to the password and, once it is right, back to the page they wanted. */
export const askPassword = (url: URL): Response => redirect(`/login?${new URLSearchParams({ next: url.pathname + url.search })}`);

/** Only a page of this site: a link must not be able to send somebody elsewhere after the password. */
function safeNext(value: string | null): string {
  try {
    const next = new URL(value || "/", PUBLIC_URL);
    if (next.origin === new URL(PUBLIC_URL).origin) return `/${(next.pathname + next.search).replace(/^[/\\]+/, "")}`;
  } catch {
    // Not an address. The home page is always right.
  }
  return "/";
}

export async function handleLogin(req: Request, url: URL, ip: string): Promise<Response> {
  if (req.method === "GET") {
    const next = safeNext(url.searchParams.get("next"));
    return locked(req) ? loginPage({ next }) : redirect(next);
  }
  const form = new URLSearchParams(await readBody(req));
  const next = safeNext(form.get("next"));
  if (!hasPassword()) return redirect(next);
  // The second limit counts everybody together, because an address can be faked and a guesser has many.
  if (rateLimited(`login:${ip}`, 10, 600_000) || rateLimited("login", 100, 900_000)) {
    return loginPage({ next, error: "Too many tries. Wait 15 minutes, then try again.", status: 429 });
  }
  if (!(await Bun.password.verify((form.get("password") ?? "").slice(0, 200), PASSWORD_HASH))) {
    log("warn", "login_failed", {});
    return loginPage({ next, error: "That is not the password. Try again.", status: 401 });
  }
  return redirect(next, sessionCookie());
}

/** Returns what is wrong with it, or nothing. `first` loses to a password that somebody else has just chosen. */
export async function choosePassword(password: string, first: boolean): Promise<string> {
  if (password.trim().length < PASSWORD_MIN) return `Make it at least ${PASSWORD_MIN} characters long.`;
  if (password.length > 200) return "That is too long. Use 200 characters at most.";
  const hash = await Bun.password.hash(password);
  if (first) {
    const won = (await sql`
      insert into settings (key, value) values ('password_hash', ${hash}) on conflict (key) do nothing returning key`) as unknown[];
    if (!won.length) {
      await loadSettings();
      return "Somebody has just chosen a password for this connector.";
    }
  } else await saveSetting("password_hash", hash);
  await loadSettings();
  log("info", "password_set", {});
  return "";
}
