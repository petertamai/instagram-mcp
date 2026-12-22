// instagram-mcp/src/server/setup.ts
import { API_VERSION_PREFIX, httpJson } from "./instagram";
import { FB_GRAPH_URL, IG_REDIRECT_URI, igConfigured, SETUP_KEY } from "./config";
import { encryptSecret, safeEqual } from "./crypto";
import { loadSettings, saveSetting } from "./db";
import { readBody } from "./http";
import { log } from "./log";
import { messagePage, setupPage } from "./pages";

const show = (key: string, result: { error?: string; saved?: boolean } = {}): Response =>
  setupPage({ key, redirectUri: IG_REDIRECT_URI, ready: igConfigured(), ...result });

function setupKeyValid(supplied: string): boolean {
  return Boolean(SETUP_KEY) && safeEqual(supplied, SETUP_KEY);
}

export async function handleSetup(req: Request, url: URL): Promise<Response> {
  if (!SETUP_KEY) {
    return messagePage(
      "The setup page is switched off",
      "Whoever hosts this connector has to set the SETUP_KEY variable first, then open this page with ?key= followed by that value.",
      404,
    );
  }
  if (req.method === "GET") {
    const key = url.searchParams.get("key") ?? "";
    if (!setupKeyValid(key)) return messagePage("This setup link is not valid", "Check that you copied the whole link.", 403);
    return show(key);
  }

  const form = new URLSearchParams(await readBody(req));
  const key = form.get("key") ?? "";
  if (!setupKeyValid(key)) return messagePage("This setup link is not valid", "Check that you copied the whole link.", 403);

  let appId = "";
  let configId = "";
  try {
    const loginUrl = new URL((form.get("login_url") ?? "").trim());
    appId = loginUrl.searchParams.get("client_id") ?? "";
    configId = loginUrl.searchParams.get("config_id") ?? "";
  } catch {
    return show(key, { error: "That is not a Login URL. Copy the whole address that starts with https://www.facebook.com/dialog/oauth" });
  }
  if (!/^[0-9]{5,32}$/.test(appId) || !/^[0-9]{5,32}$/.test(configId)) {
    return show(key, { error: "The Login URL is missing client_id or config_id. Copy it again from the tab API setup with Unified login, after you have chosen a configuration." });
  }
  const appSecret = (form.get("app_secret") ?? "").trim();
  if (!/^[A-Za-z0-9]{16,128}$/.test(appSecret)) {
    return show(key, { error: "That does not look like an app secret. It is a string of letters and numbers under App settings, Basic." });
  }
  const contactEmail = (form.get("contact_email") ?? "").trim();
  if (contactEmail && !/^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$/.test(contactEmail)) {
    return show(key, { error: "That email address does not look right." });
  }

  // Ask Meta whether this secret belongs to this app, so a mix-up shows here and not at the first login.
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

  await saveSetting("app_id", appId);
  await saveSetting("app_secret", encryptSecret(appSecret));
  await saveSetting("config_id", configId);
  await saveSetting("contact_email", contactEmail);
  await loadSettings();
  log("info", "setup_saved", { app_id: appId, config_id: configId, contact_email_set: Boolean(contactEmail) });
  return show(key, { saved: true });
}
