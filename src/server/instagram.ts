// instagram-mcp/src/server/instagram.ts
import { IG_APP_ID, IG_APP_SECRET, IG_SCOPES, IG_API_VERSION, IG_TOKEN_URL, IG_GRAPH_URL, FB_GRAPH_URL, type LoginMode, NEVER_EXPIRES, IG_REDIRECT_URI, IG_REFRESH_WINDOW_MS, IG_MIN_REFRESH_AGE_MS, IG_HTTP_TIMEOUT_MS } from "./config";
import { log, errorMessage } from "./log";
import { encryptSecret, decryptSecret } from "./crypto";
import { sql } from "./db";


export class InstagramError extends Error {
  constructor(
    message: string,
    public details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export type Params = Record<string, string | number | boolean | undefined>;

export function cleanParams(params: Params): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") out[key] = String(value);
  }
  return out;
}

export async function httpJson(url: string, init: RequestInit): Promise<{ status: number; body: any }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), IG_HTTP_TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const text = await res.text();
    let body: any = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = { raw: text.slice(0, 500) };
    }
    return { status: res.status, body };
  } catch (err) {
    const aborted = err instanceof Error && err.name === "AbortError";
    throw new InstagramError(aborted ? "Instagram did not respond in time" : `Could not reach Instagram: ${errorMessage(err)}`);
  } finally {
    clearTimeout(timer);
  }
}

export function raiseIfGraphError(status: number, body: any): void {
  const error = body?.error;
  if (status < 400 && !error) return;
  const message =
    error?.error_user_msg || error?.message || body?.error_message || `Instagram returned HTTP ${status}`;
  throw new InstagramError(String(message), {
    http_status: status,
    code: error?.code ?? body?.code,
    subcode: error?.error_subcode,
    type: error?.type ?? body?.error_type,
    fbtrace_id: error?.fbtrace_id,
  });
}

/** A token plus the Meta login type it came from, which decides the API host. */
export interface Api {
  token: string;
  mode: LoginMode;
}

export const API_VERSION_PREFIX = IG_API_VERSION ? `${IG_API_VERSION}/` : "";

export async function graph(api: Api, method: "GET" | "POST" | "DELETE", path: string, params: Params = {}, payload?: object): Promise<any> {
  const host = api.mode === "unified" ? FB_GRAPH_URL : IG_GRAPH_URL;
  const base = `${host}/${API_VERSION_PREFIX}${path.replace(/^\/+/, "")}`;
  const cleaned = cleanParams(params);
  const headers: Record<string, string> = { authorization: `Bearer ${api.token}`, accept: "application/json" };
  let url = base;
  let body: string | undefined;
  if (payload) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(payload);
  } else if (method === "POST") {
    headers["content-type"] = "application/x-www-form-urlencoded";
    body = new URLSearchParams(cleaned).toString();
  } else if (Object.keys(cleaned).length) {
    url = `${base}?${new URLSearchParams(cleaned).toString()}`;
  }
  const res = await httpJson(url, { method, headers, body });
  raiseIfGraphError(res.status, res.body);
  return res.body;
}

export async function exchangeCodeForToken(code: string): Promise<{ token: string; expiresAt: Date; scopes: string }> {
  const form = new URLSearchParams({
    client_id: IG_APP_ID,
    client_secret: IG_APP_SECRET,
    grant_type: "authorization_code",
    redirect_uri: IG_REDIRECT_URI,
    code,
  });
  const short = await httpJson(IG_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: form.toString(),
  });
  raiseIfGraphError(short.status, short.body);
  const entry = Array.isArray(short.body?.data) ? short.body.data[0] : short.body;
  const shortToken = entry?.access_token;
  if (!shortToken) throw new InstagramError("Instagram did not return an access token");
  const permissions = Array.isArray(entry?.permissions) ? entry.permissions.join(",") : String(entry?.permissions ?? "");

  const query = new URLSearchParams({
    grant_type: "ig_exchange_token",
    client_secret: IG_APP_SECRET,
    access_token: shortToken,
  });
  const long = await httpJson(`${IG_GRAPH_URL}/access_token?${query.toString()}`, {
    method: "GET",
    headers: { accept: "application/json" },
  });
  raiseIfGraphError(long.status, long.body);
  if (!long.body?.access_token) throw new InstagramError("Instagram did not return a long-lived token");
  const expiresIn = Number(long.body.expires_in ?? 60 * 24 * 60 * 60);
  return {
    token: long.body.access_token,
    expiresAt: new Date(Date.now() + expiresIn * 1000),
    scopes: permissions || IG_SCOPES,
  };
}

/** Unified login: exchange the code for a business integration system-user token. */
export async function exchangeUnifiedCode(code: string): Promise<{ token: string; expiresAt: Date }> {
  const attempt = (withRedirectUri: boolean) => {
    const query = new URLSearchParams({ client_id: IG_APP_ID, client_secret: IG_APP_SECRET, code });
    if (withRedirectUri) query.set("redirect_uri", IG_REDIRECT_URI);
    return httpJson(`${FB_GRAPH_URL}/${API_VERSION_PREFIX}oauth/access_token?${query.toString()}`, {
      method: "GET",
      headers: { accept: "application/json" },
    });
  };
  // Meta documents this call without redirect_uri; some configurations still expect it, so retry once with it.
  let res = await attempt(false);
  if (res.status >= 400 || res.body?.error) res = await attempt(true);
  raiseIfGraphError(res.status, res.body);
  const token = res.body?.access_token;
  if (!token) throw new InstagramError("Meta did not return an access token");
  const expiresIn = Number(res.body.expires_in ?? 0);
  return { token, expiresAt: expiresIn > 0 ? new Date(Date.now() + expiresIn * 1000) : NEVER_EXPIRES };
}

export interface IgAccount {
  id: string;
  username: string | null;
}

/** Unified login: the Instagram accounts the person shared with this app. */
export async function listAssignedAccounts(api: Api): Promise<IgAccount[]> {
  const res = await graph(api, "GET", "me/assigned_instagram_accounts", { fields: "id,username", limit: 100 });
  const rows: any[] = Array.isArray(res?.data) ? res.data : [];
  return rows
    .filter((row) => row && /^[0-9]+$/.test(String(row.id ?? "")))
    .map((row) => ({ id: String(row.id), username: typeof row.username === "string" ? row.username : null }));
}

export interface IgUser {
  ig_user_id: string;
  username: string | null;
  login_mode: LoginMode;
  token_enc: string;
  token_expires_at: Date;
  token_refreshed_at: Date;
}

/** Returns a usable Instagram token for the user, refreshing it when it nears expiry. */
export async function instagramTokenFor(user: IgUser): Promise<string> {
  const now = Date.now();
  const expiresAt = new Date(user.token_expires_at).getTime();
  if (expiresAt <= now) {
    throw new InstagramError(
      "Your Instagram connection has expired. Remove this connector in Claude and add it again to sign in to Instagram.",
    );
  }
  const token = decryptSecret(user.token_enc);
  // Unified login tokens are system-user tokens: Meta sets their lifetime in the login configuration.
  if (user.login_mode === "unified") return token;
  const refreshedAt = new Date(user.token_refreshed_at).getTime();
  if (expiresAt - now > IG_REFRESH_WINDOW_MS || now - refreshedAt < IG_MIN_REFRESH_AGE_MS) return token;

  try {
    const query = new URLSearchParams({ grant_type: "ig_refresh_token", access_token: token });
    const res = await httpJson(`${IG_GRAPH_URL}/refresh_access_token?${query.toString()}`, {
      method: "GET",
      headers: { accept: "application/json" },
    });
    raiseIfGraphError(res.status, res.body);
    const fresh = res.body?.access_token;
    if (!fresh) throw new InstagramError("Refresh returned no token");
    const freshExpiry = new Date(now + Number(res.body.expires_in ?? 60 * 24 * 60 * 60) * 1000);
    await sql`
      update ig_users
      set token_enc = ${encryptSecret(fresh)}, token_expires_at = ${freshExpiry}, token_refreshed_at = now(), updated_at = now()
      where ig_user_id = ${user.ig_user_id}`;
    log("info", "ig_token_refreshed", { ig_user_id: user.ig_user_id });
    return fresh;
  } catch (err) {
    log("warn", "ig_token_refresh_failed", { ig_user_id: user.ig_user_id, message: errorMessage(err) });
    return token;
  }
}
