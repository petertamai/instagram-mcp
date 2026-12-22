// instagram-mcp/src/server/setup.ts
import { API_VERSION_PREFIX, httpJson } from "./instagram";
import { FB_GRAPH_URL, hasPassword, IG_REDIRECT_URI, igConfigured, SETUP_KEY } from "./config";
import { encryptSecret, safeEqual } from "./crypto";
import { loadSettings, saveSetting } from "./db";
import { askPassword, choosePassword, locked, sessionCookie, signedIn } from "./gate";
import { readBody, redirect } from "./http";
import { log } from "./log";
import { messagePage, passwordPage, setupPage } from "./pages";

const show = (key: string, result: { error?: string; saved?: boolean } = {}): Response =>
  setupPage({ key, redirectUri: IG_REDIRECT_URI, ready: igConfigured(), ...result });

const keyFits = (supplied: string): boolean => Boolean(SETUP_KEY) && safeEqual(supplied, SETUP_KEY);
// A fresh install has no owner yet, so its first visitor may choose the password.
// ponytail: first visitor claims the install; after that it takes the password or the private setup key.
const unclaimed = (): boolean => !igConfigured() && !hasPassword();
const setupAllowed = (req: Request, supplied: string): boolean => unclaimed() || signedIn(req) || keyFits(supplied);

function refuse(req: Request, url: URL): Response {
  if (locked(req)) return askPassword(new URL("/setup", url));
  return messagePage("This connector is already set up", "To change something, open your private setup link. Check that you copied the whole link.", 403);
}

export async function handleSetup(req: Request, url: URL): Promise<Response> {
  if (req.method === "GET") {
    const key = url.searchParams.get("key") ?? "";
    if (!setupAllowed(req, key)) return refuse(req, url);
    if (!hasPassword() || url.searchParams.has("password")) return passwordPage({ key, first: !hasPassword() });
    return show(key);
  }

  const form = new URLSearchParams(await readBody(req));
  const key = form.get("key") ?? "";
  if (!setupAllowed(req, key)) return refuse(req, url);

  const password = form.get("new_password");
  if (password !== null) {
    const first = !hasPassword();
    const error = await choosePassword(password, first);
    return error ? passwordPage({ key, first, error }) : redirect("/setup", sessionCookie());
  }
  if (!hasPassword()) return passwordPage({ key, first: true });

  let appId = "";
  let configId = "";
  let instagramLogin = false;
  try {
    const loginUrl = new URL((form.get("login_url") ?? "").trim());
    // Instagram Login has no configuration: an empty config_id is what selects it (see loginMode).
    instagramLogin = /^(www\.)?instagram\.com$/.test(loginUrl.hostname);
    appId = loginUrl.searchParams.get("client_id") ?? "";
    configId = loginUrl.searchParams.get("config_id") ?? "";
  } catch {
    return show(key, { error: "That is not a Login URL. Copy the whole address that starts with https://www.instagram.com/oauth/authorize or https://www.facebook.com/dialog/oauth" });
  }
  if (instagramLogin) {
    configId = "";
    if (!/^[0-9]{5,32}$/.test(appId)) {
      return show(key, { error: "The Login URL is missing client_id. Copy it again from the page API setup with Instagram login, under Business login settings." });
    }
  } else if (!/^[0-9]{5,32}$/.test(appId) || !/^[0-9]{5,32}$/.test(configId)) {
    return show(key, { error: "The Login URL is missing client_id or config_id. Copy it again from the page API setup with Unified login, after you have chosen a configuration." });
  }
  const appSecret = (form.get("app_secret") ?? "").trim();
  if (!/^[A-Za-z0-9]{16,128}$/.test(appSecret)) {
    return show(key, { error: "That does not look like an app secret. It is a string of letters and numbers on Meta, next to the app ID." });
  }
  const contactEmail = (form.get("contact_email") ?? "").trim();
  if (contactEmail && !/^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$/.test(contactEmail)) {
    return show(key, { error: "That email address does not look right." });
  }

  // Ask Meta whether this secret belongs to this app, so a mix-up shows here and not at the first login.
  // Meta has no such check for an Instagram app ID, so there a wrong secret shows at the first login.
  if (!instagramLogin) {
    const query = new URLSearchParams({ client_id: appId, client_secret: appSecret, grant_type: "client_credentials" });
    let check: { status: number; body: any };
    try {
      check = await httpJson(`${FB_GRAPH_URL}/${API_VERSION_PREFIX}oauth/access_token?${query.toString()}`, {
        method: "GET",
        headers: { accept: "application/json" },
      });
    } catch {
      return show(key, { error: "Meta could not be reached to check these details. Nothing was saved. Please try again in a minute." });
    }
    if (check.status >= 400 || !check.body?.access_token) {
      return show(key, { error: "Meta says this app secret does not belong to the app in the Login URL. Copy both again from the same app. Nothing was saved." });
    }
  }

  // The password may have changed while Meta was answering.
  if (!setupAllowed(req, key)) return refuse(req, url);
  await saveSetting("app_id", appId);
  await saveSetting("app_secret", encryptSecret(appSecret));
  await saveSetting("config_id", configId);
  await saveSetting("contact_email", contactEmail);
  await loadSettings();
  log("info", "setup_saved", { app_id: appId, login: instagramLogin ? "instagram" : "unified", config_id: configId, contact_email_set: Boolean(contactEmail) });
  return show(SETUP_KEY, { saved: true });
}
