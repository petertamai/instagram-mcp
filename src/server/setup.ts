// instagram-mcp/src/server/setup.ts
// The owner's setup: claim the install, then one step per screen until the connector works.
import { API_VERSION_PREFIX, httpJson } from "./instagram";
import { FB_GRAPH_URL, hasPassword, igConfigured, SETUP_KEY } from "./config";
import { encryptSecret, safeEqual } from "./crypto";
import { loadSettings, saveSetting } from "./db";
import { askPassword, choosePassword, locked, sessionCookie, signedIn } from "./gate";
import { guideStep } from "./guide";
import { readBody, redirect } from "./http";
import { log } from "./log";
import { appSecretStep, connectStep, keyPage, loginUrlStep, messagePage, passwordPage, setupPage } from "./pages";

const STEPS = ["register", "create-app", "open-setup", "configuration", "redirect", "login-url", "app-secret", "publish", "connect"] as const;
type StepId = (typeof STEPS)[number];

export interface LoginUrl {
  appId: string;
  configId: string;
  instagram: boolean;
}

// Every message under a box has to fit in two lines on a phone: that much room is kept free for it.
/** Reads the app out of the Login URL that Meta shows, or says what is wrong with it. */
export function readLoginUrl(text: string): LoginUrl | string {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return "This is not the Login URL. Use the Copy button on Meta.";
  }
  // Instagram Login has no configuration: an empty config_id is what selects it (see loginMode).
  const instagram = /^(www\.)?instagram\.com$/.test(url.hostname);
  if (!instagram && !/(^|\.)facebook\.com$/.test(url.hostname)) return "That address is not from Meta. Use the Copy button there.";
  const appId = url.searchParams.get("client_id") ?? "";
  const configId = instagram ? "" : (url.searchParams.get("config_id") ?? "");
  if (!/^[0-9]{5,32}$/.test(appId)) return "Part of the address is missing. Use the Copy button on Meta.";
  if (!instagram && !/^[0-9]{5,32}$/.test(configId)) {
    return "Choose a configuration on that page first, then copy it again.";
  }
  return { appId, configId, instagram };
}

/** A Login URL put into a link by hand is often not encoded, and would then end at its first "&". */
function loginUrlFrom(url: URL): string {
  const raw = url.search.split(/[?&]login_url=/)[1] ?? "";
  return (/^https?:\/\//.test(raw) ? raw : (url.searchParams.get("login_url") ?? "")).slice(0, 2000);
}

const keyFits = (supplied: string): boolean => Boolean(SETUP_KEY) && safeEqual(supplied, SETUP_KEY);
// ponytail: only an install without a SETUP_KEY goes to its first visitor, because nobody could prove it is theirs.
const freeToClaim = (): boolean => !SETUP_KEY && !igConfigured() && !hasPassword();
const setupAllowed = (req: Request, supplied: string): boolean => freeToClaim() || signedIn(req) || keyFits(supplied);

function refuse(req: Request, url: URL, key: string): Response {
  if (locked(req) && !key) return askPassword(url);
  if (SETUP_KEY) return keyPage({ loginUrl: loginUrlFrom(url), newPassword: url.searchParams.has("password"), wrong: Boolean(key) });
  return messagePage("This connector is already set up", "To change something, set SETUP_KEY where the connector runs, then open this page again.", 403);
}

interface View {
  key: string;
  loginUrl?: string;
  contactEmail?: string;
  error?: string;
}

function show(wanted: string | null, { key, loginUrl = "", contactEmail, error }: View): Response {
  const app = loginUrl ? readLoginUrl(loginUrl) : "";
  const ready = igConfigured();
  let id = STEPS.find((step) => step === wanted) ?? (loginUrl ? "app-secret" : ready ? "connect" : "register");
  if (!ready && (id === "publish" || id === "connect")) id = "app-secret";
  if (id === "app-secret" && typeof app === "string") {
    id = "login-url";
    error ??= app || undefined;
  }
  const link = (step: StepId): string =>
    `/setup?${new URLSearchParams({ step, ...(loginUrl ? { login_url: loginUrl } : {}), ...(key ? { key } : {}) })}`;
  const index = STEPS.indexOf(id);
  const step =
    id === "login-url"
      ? loginUrlStep({ key, loginUrl, error })
      : id === "app-secret"
        ? appSecretStep({ key, loginUrl, app: app as LoginUrl, contactEmail, error })
        : id === "connect"
          ? connectStep()
          : guideStep(id);
  return setupPage({
    ...step,
    key,
    number: index + 1,
    total: STEPS.length,
    back: index ? link(STEPS[index - 1]!) : undefined,
    next: step.form || id === "connect" ? undefined : link(STEPS[index + 1]!),
    good: ready && id === "publish" ? "Saved. The hard part is done." : ready && id === "connect" ? "Your connector is ready." : undefined,
    status: error ? 400 : 200,
  });
}

export async function handleSetup(req: Request, url: URL): Promise<Response> {
  if (req.method === "GET") {
    const key = url.searchParams.get("key") ?? "";
    if (!setupAllowed(req, key)) return refuse(req, url, key);
    const loginUrl = loginUrlFrom(url);
    if (!hasPassword() || url.searchParams.has("password")) return passwordPage({ key, loginUrl, first: !hasPassword() });
    return show(url.searchParams.get("step"), { key: signedIn(req) ? "" : key, loginUrl });
  }

  const form = new URLSearchParams(await readBody(req));
  const key = form.get("key") ?? "";
  if (!setupAllowed(req, key)) return refuse(req, url, key);
  const loginUrl = (form.get("login_url") ?? "").trim().slice(0, 2000);

  const password = form.get("new_password");
  if (password !== null) {
    const first = !hasPassword();
    const error = await choosePassword(password, first);
    if (error) return passwordPage({ key, loginUrl, first, error });
    return redirect(`/setup${loginUrl ? `?${new URLSearchParams({ login_url: loginUrl })}` : ""}`, sessionCookie());
  }
  if (!hasPassword()) return passwordPage({ key, loginUrl, first: true });

  const contactEmail = (form.get("contact_email") ?? "").trim();
  const wrong = (error: string): Response => show("app-secret", { key, loginUrl, contactEmail, error });
  const app = readLoginUrl(loginUrl);
  if (typeof app === "string") return wrong(app);
  const appSecret = (form.get("app_secret") ?? "").trim();
  if (!/^[A-Za-z0-9]{16,128}$/.test(appSecret)) {
    return wrong("That is not the App secret. It has 32 letters and numbers.");
  }
  if (contactEmail && !/^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$/.test(contactEmail)) return wrong("That email address does not look right.");

  // Ask Meta whether this secret belongs to this app, so a mix-up shows here and not at the first login.
  // Meta has no such check for an Instagram app ID, so there a wrong secret shows at the first login.
  if (!app.instagram) {
    const query = new URLSearchParams({ client_id: app.appId, client_secret: appSecret, grant_type: "client_credentials" });
    let check: { status: number; body: any };
    try {
      check = await httpJson(`${FB_GRAPH_URL}/${API_VERSION_PREFIX}oauth/access_token?${query.toString()}`, {
        method: "GET",
        headers: { accept: "application/json" },
      });
    } catch {
      return wrong("Meta did not answer, so nothing is saved. Try again in a minute.");
    }
    if (check.status >= 400 || !check.body?.access_token) {
      return wrong("This App secret belongs to another app. Nothing was saved.");
    }
  }

  // The password may have changed while Meta was answering.
  if (!setupAllowed(req, key)) return refuse(req, url, key);
  await saveSetting("app_id", app.appId);
  await saveSetting("app_secret", encryptSecret(appSecret));
  await saveSetting("config_id", app.configId);
  await saveSetting("contact_email", contactEmail);
  await loadSettings();
  log("info", "setup_saved", { app_id: app.appId, login: app.instagram ? "instagram" : "unified", config_id: app.configId, contact_email_set: Boolean(contactEmail) });
  return redirect(`/setup?${new URLSearchParams({ step: "publish", ...(key ? { key } : {}) })}`);
}
