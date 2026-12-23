// instagram-mcp/src/server/config.ts

export const env = (name: string, fallback = ""): string => (Bun.env[name] ?? fallback).trim();

export const PORT = Number(env("PORT", "8080"));
export const PUBLIC_URL = (
  env("PUBLIC_URL") ||
  (env("RAILWAY_PUBLIC_DOMAIN") ? `https://${env("RAILWAY_PUBLIC_DOMAIN")}` : `http://localhost:${PORT}`)
).replace(/\/+$/, "");
export const DATABASE_URL = env("DATABASE_URL");
export const TOKEN_ENCRYPTION_KEY = env("TOKEN_ENCRYPTION_KEY");
export const KEY_MIN = 32;
export const SERVICE_NAME = env("SERVICE_NAME", "Instagram MCP");
// Shown on the Terms and Privacy pages. Both are optional: whoever hosts this connector sets them.
// The contact email and the Meta app details below can also be saved on the /setup page; saved values win.
export let CONTACT_EMAIL = env("CONTACT_EMAIL");
export const OPERATOR_NAME = env("OPERATOR_NAME");
export const LEGAL_UPDATED = "22 December 2026";

export let IG_APP_ID = env("INSTAGRAM_APP_ID") || env("META_APP_ID");
export let IG_APP_SECRET = env("INSTAGRAM_APP_SECRET") || env("META_APP_SECRET");
// Set for Meta apps that use "API setup with Unified login"; leave empty for older "Instagram login" apps.
export let IG_CONFIG_ID = env("INSTAGRAM_CONFIG_ID");
// Claims a new install and lets the owner back in. Whoever deploys the connector generates it and opens /setup?key=<value>.
// While it is empty, the first visitor of a new install may choose the password.
export const SETUP_KEY = env("SETUP_KEY");
// Set by the owner on the first setup screen and stored only as a hash. Empty means nobody has chosen one yet.
export let PASSWORD_HASH = "";
export const hasPassword = (): boolean => Boolean(PASSWORD_HASH);
export const SESSION_COOKIE = "igmcp_in";
export const SESSION_TTL_S = 365 * 24 * 60 * 60;
export const PASSWORD_MIN = 8;
export const IG_SCOPES = env(
  "INSTAGRAM_SCOPES",
  "instagram_business_basic,instagram_business_content_publish,instagram_business_manage_comments,instagram_business_manage_insights,instagram_business_manage_messages",
);
export const IG_API_VERSION = env("INSTAGRAM_API_VERSION", "v26.0");
export const IG_AUTHORIZE_URL = env("IG_AUTHORIZE_URL", "https://www.instagram.com/oauth/authorize");
export const IG_TOKEN_URL = env("IG_TOKEN_URL", "https://api.instagram.com/oauth/access_token");
export const IG_GRAPH_URL = env("IG_GRAPH_URL", "https://graph.instagram.com").replace(/\/+$/, "");
export const FB_AUTHORIZE_URL = env("FB_AUTHORIZE_URL", "https://www.facebook.com/dialog/oauth");
export const FB_GRAPH_URL = env("FB_GRAPH_URL", "https://graph.facebook.com").replace(/\/+$/, "");
export const WEBHOOK_VERIFY_TOKEN = env("META_WEBHOOK_VERIFY_TOKEN");

export type LoginMode = "instagram" | "unified";
export const loginMode = (): LoginMode => (IG_CONFIG_ID ? "unified" : "instagram");
export const NEVER_EXPIRES = new Date("2099-12-31T00:00:00Z");
export const STATE_COOKIE = "igmcp_state";

export const MCP_PATH = "/mcp";
export const RESOURCE_URL = `${PUBLIC_URL}${MCP_PATH}`;
export const IG_REDIRECT_URI = `${PUBLIC_URL}/auth/instagram/callback`;
export const MCP_SCOPE = "instagram";

export const ACCESS_TOKEN_TTL_S = 60 * 60;
export const REFRESH_TOKEN_TTL_S = 90 * 24 * 60 * 60;
export const AUTH_REQUEST_TTL_S = 15 * 60;
export const AUTH_CODE_TTL_S = 5 * 60;
export const ACCOUNT_PICK_TTL_S = 10 * 60;
export const IG_REFRESH_WINDOW_MS = 15 * 24 * 60 * 60 * 1000;
export const IG_MIN_REFRESH_AGE_MS = 24 * 60 * 60 * 1000;
export const IG_HTTP_TIMEOUT_MS = 30_000;
export const CONTAINER_POLL_BUDGET_MS = 50_000;
export const CONTAINER_POLL_INTERVAL_MS = 3_000;
export const MAX_BODY_BYTES = 256 * 1024;

export const SUPPORTED_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

export const igConfigured = (): boolean => Boolean(IG_APP_ID && IG_APP_SECRET);

/** Owner settings saved on the setup page win over the environment variables. */
export function applySettings(saved: { appId?: string; appSecret?: string; configId?: string; contactEmail?: string; passwordHash?: string }): void {
  if (saved.appId !== undefined) IG_APP_ID = saved.appId;
  if (saved.appSecret !== undefined) IG_APP_SECRET = saved.appSecret;
  if (saved.configId !== undefined) IG_CONFIG_ID = saved.configId;
  if (saved.contactEmail !== undefined) CONTACT_EMAIL = saved.contactEmail;
  if (saved.passwordHash !== undefined) PASSWORD_HASH = saved.passwordHash;
}

// Object storage for photos and videos waiting to be posted (any S3-compatible bucket).
export const S3_ENDPOINT = env("S3_ENDPOINT").replace(/\/+$/, "");
export const S3_BUCKET = env("S3_BUCKET");
export const S3_REGION = env("S3_REGION", "auto");
export const S3_ACCESS_KEY_ID = env("S3_ACCESS_KEY_ID");
export const S3_SECRET_ACCESS_KEY = env("S3_SECRET_ACCESS_KEY");
export const S3_URL_STYLE = env("S3_URL_STYLE", "virtual");
export const storageConfigured = (): boolean =>
  Boolean(S3_ENDPOINT && S3_BUCKET && S3_ACCESS_KEY_ID && S3_SECRET_ACCESS_KEY);

export const DRAFT_TTL_DAYS = 7;
export const MAX_SCHEDULE_DAYS = 60;
export const MAX_OPEN_POSTS = 60;
export const MAX_ITEMS = 20;
export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 300 * 1024 * 1024;
export const PART_BYTES = 8 * 1024 * 1024;
export const CAPTION_MAX = 2200;
export const HASHTAG_MAX = 30;
export const MENTION_MAX = 20;
