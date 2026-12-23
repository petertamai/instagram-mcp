// instagram-mcp/src/server/main.ts
import "./preflight";
import { serveAsset } from "./assets";
import { IG_API_VERSION, igConfigured, loginMode, MCP_PATH, PORT, PUBLIC_URL, storageConfigured } from "./config";
import { initDatabase, loadSettings } from "./db";
import { askPassword, handleLogin, locked } from "./gate";
import { guidePage } from "./guide";
import { clientIp, CORS_HEADERS, HttpError, json, rateLimited } from "./http";
import { errorMessage, fatal, log } from "./log";
import { handleMcp } from "./mcp";
import { handleDeletionStatus, handleMetaCallback, handleWebhook } from "./meta";
import {
  authorisationServerMetadata, handleAccountSelect, handleAuthorize, handleInstagramCallback, handleRegister, handleToken,
  oauthError, protectedResourceMetadata,
} from "./oauth";
import { composePage, homePage, messagePage, privacyPage, termsPage } from "./pages";
import { handlePostApi, loadByLink, loadUser, mediaOf, publicPost } from "./posts";
import { startPublisher } from "./publisher";
import { handleSetup } from "./setup";

async function showPost(link: string): Promise<Response> {
  const post = await loadByLink(link);
  const user = post ? await loadUser(post.ig_user_id) : null;
  if (!post || !user) return messagePage("This link has expired", "Ask Claude to make you a new one.", 404);
  return composePage({ link, username: user.username ?? "your account", state: publicPost(post, await mediaOf(post.id)) });
}


async function route(req: Request, server: { requestIP(req: Request): { address: string } | null }): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = req.method;

  if (method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (path === "/health") return json({ status: "ok" });
  if (path === MCP_PATH) return handleMcp(req);

  if (method === "GET") {
    if (path === "/") return igConfigured() ? homePage() : Response.redirect(`${PUBLIC_URL}/setup`, 302);
    if (path === "/guide") return guidePage();
    if (path === "/privacy") return privacyPage();
    if (path === "/terms") return termsPage();
    if (path.startsWith("/assets/")) {
      const asset = serveAsset(path.slice(8), req);
      if (asset) return asset;
    }
    if (path === "/deletion-status") return handleDeletionStatus(url);
    if (path === "/.well-known/oauth-protected-resource" || path === `/.well-known/oauth-protected-resource${MCP_PATH}`) {
      return protectedResourceMetadata();
    }
    if (path === "/.well-known/oauth-authorization-server" || path === `/.well-known/oauth-authorization-server${MCP_PATH}`) {
      return authorisationServerMetadata();
    }
  }

  const ip = clientIp(req, server);
  if (path === "/authorize" && method === "GET") {
    if (rateLimited(`authorize:${ip}`, 30, 60_000)) return messagePage("One moment", "Please wait a minute and try again.", 429);
    return locked(req) ? askPassword(url) : handleAuthorize(url);
  }
  if (path === "/auth/instagram/callback" && method === "GET") return handleInstagramCallback(req, url);
  if (path === "/auth/instagram/select" && (method === "GET" || method === "POST")) return handleAccountSelect(req);
  if (path === "/meta/webhook" && (method === "GET" || method === "POST")) return handleWebhook(req, url);
  if (path === "/login" && (method === "GET" || method === "POST")) return handleLogin(req, url, ip);
  if (path === "/setup" && (method === "GET" || method === "POST")) {
    if (rateLimited(`setup:${ip}`, 60, 60_000)) return messagePage("One moment", "Please wait a minute and try again.", 429);
    return handleSetup(req, url);
  }
  if (path.startsWith("/p/")) {
    if (rateLimited(`post:${ip}`, 600, 60_000)) return json({ error: "Too many requests. Wait a minute." }, 429);
    const [link = "", ...rest] = path.slice(3).split("/");
    if (locked(req)) return rest.length ? json({ error: "Reload this page and type your password." }, 401) : askPassword(url);
    if (rest.length) return handlePostApi(req, link, rest);
    if (method === "GET") return showPost(link);
  }
  if (path === "/register" && method === "POST") {
    if (rateLimited(`register:${ip}`, 20, 60_000)) return oauthError("temporarily_unavailable", "Too many requests", 429);
    return handleRegister(req);
  }
  if (path === "/token" && method === "POST") {
    if (rateLimited(`token:${ip}`, 60, 60_000)) return oauthError("temporarily_unavailable", "Too many requests", 429);
    return handleToken(req);
  }
  if (path === "/meta/deauthorize" && method === "POST") return handleMetaCallback(req, "deauthorize");
  if (path === "/meta/data-deletion" && method === "POST") return handleMetaCallback(req, "data-deletion");

  return json({ error: "not_found" }, 404);
}



try {
  // A new install starts the app and the database together, so the database can be a little late.
  for (let tries = 1; ; tries++) {
    try {
      await initDatabase();
      break;
    } catch (error) {
      if (tries === 20) throw error;
      log("warn", "database_not_ready", { tries, error: errorMessage(error) });
      await Bun.sleep(3_000);
    }
  }
  await loadSettings();
  if (storageConfigured()) startPublisher();
  else log("warn", "uploads_off", { message: "S3_* variables are not set" });
} catch (err) {
  fatal(`Database initialisation failed: ${errorMessage(err)}`);
}

const server = Bun.serve({
  port: PORT,
  hostname: "0.0.0.0",
  idleTimeout: 240,
  maxRequestBodySize: 16 * 1024 * 1024,
  async fetch(req, self) {
    try {
      return await route(req, self);
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.message }, err.status);
      log("error", "unhandled_request_error", { path: new URL(req.url).pathname, message: errorMessage(err) });
      return json({ error: "internal_error" }, 500);
    }
  },
  error(err) {
    log("error", "server_error", { message: errorMessage(err) });
    return json({ error: "internal_error" }, 500);
  },
});

log("info", "server_started", {
  port: PORT,
  public_url: PUBLIC_URL,
  instagram_configured: igConfigured(),
  login_mode: loginMode(),
  api_version: IG_API_VERSION || "unversioned",
});

process.on("SIGTERM", () => {
  void server.stop().then(() => process.exit(0));
  setTimeout(() => process.exit(0), 8_000);
});
