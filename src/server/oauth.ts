// instagram-mcp/src/server/oauth.ts
import { PUBLIC_URL, SERVICE_NAME, IG_APP_ID, IG_CONFIG_ID, IG_SCOPES, IG_AUTHORIZE_URL, FB_AUTHORIZE_URL, type LoginMode, loginMode, STATE_COOKIE, RESOURCE_URL, IG_REDIRECT_URI, MCP_SCOPE, ACCESS_TOKEN_TTL_S, REFRESH_TOKEN_TTL_S, AUTH_REQUEST_TTL_S, AUTH_CODE_TTL_S, ACCOUNT_PICK_TTL_S, igConfigured } from "./config";
import { log, errorMessage } from "./log";
import { sha256Hex, sha256Base64Url, randomToken, safeEqual, encryptSecret, decryptSecret } from "./crypto";
import { sql, purgeExpired } from "./db";
import { json, redirect, readCookie, readBody } from "./http";
import { InstagramError, type Api, graph, exchangeCodeForToken, exchangeUnifiedCode, type IgAccount, listAssignedAccounts } from "./instagram";
import { accountPickerPage, connectPage, goOnPage, messagePage } from "./pages";

export const oauthError = (error: string, description: string, status = 400) =>
  json({ error, error_description: description }, status);

export function protectedResourceMetadata(): Response {
  return json({
    resource: RESOURCE_URL,
    authorization_servers: [PUBLIC_URL],
    scopes_supported: [MCP_SCOPE],
    bearer_methods_supported: ["header"],
    resource_name: SERVICE_NAME,
  });
}

export function authorisationServerMetadata(): Response {
  return json({
    issuer: PUBLIC_URL,
    authorization_endpoint: `${PUBLIC_URL}/authorize`,
    token_endpoint: `${PUBLIC_URL}/token`,
    registration_endpoint: `${PUBLIC_URL}/register`,
    scopes_supported: [MCP_SCOPE],
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"],
    service_documentation: PUBLIC_URL,
  });
}

export function validRedirectUri(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    if (url.hash) return false;
    if (url.protocol === "https:") return true;
    return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
}

export async function handleRegister(req: Request): Promise<Response> {
  let body: any;
  try {
    body = JSON.parse(await readBody(req));
  } catch {
    return oauthError("invalid_client_metadata", "Body must be JSON");
  }
  const uris = body?.redirect_uris;
  if (!Array.isArray(uris) || uris.length === 0 || uris.length > 10 || !uris.every(validRedirectUri)) {
    return oauthError("invalid_redirect_uri", "redirect_uris must be 1 to 10 https addresses");
  }
  const method = body.token_endpoint_auth_method ?? "none";
  if (method !== "none") {
    return oauthError("invalid_client_metadata", "Only public clients (token_endpoint_auth_method none) are supported");
  }
  const clientId = `mcpc_${randomToken(18)}`;
  const clientName = typeof body.client_name === "string" ? body.client_name.slice(0, 200) : null;
  await sql`
    insert into oauth_clients (client_id, client_name, redirect_uris)
    values (${clientId}, ${clientName}, ${JSON.stringify(uris)})`;
  log("info", "client_registered", { client_id: clientId, client_name: clientName });
  return json(
    {
      client_id: clientId,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: clientName ?? undefined,
      redirect_uris: uris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: MCP_SCOPE,
    },
    201,
  );
}

export async function loadClient(clientId: string): Promise<{ client_id: string; client_name: string | null; redirect_uris: string[] } | null> {
  if (!clientId) return null;
  const rows = (await sql`select client_id, client_name, redirect_uris from oauth_clients where client_id = ${clientId}`) as Array<{
    client_id: string;
    client_name: string | null;
    redirect_uris: string;
  }>;
  if (!rows[0]) return null;
  return { client_id: rows[0].client_id, client_name: rows[0].client_name, redirect_uris: JSON.parse(rows[0].redirect_uris) as string[] };
}

export function withQuery(base: string, params: Record<string, string | undefined | null>): string {
  const url = new URL(base);
  for (const [key, value] of Object.entries(params)) if (value) url.searchParams.set(key, value);
  return url.toString();
}

export async function handleAuthorize(url: URL): Promise<Response> {
  const q = url.searchParams;
  const clientId = q.get("client_id") ?? "";
  const redirectUri = q.get("redirect_uri") ?? "";
  const client = await loadClient(clientId);
  if (!client) {
    return messagePage("Let's start again", "Remove the Instagram connector in Claude, add it once more and click Connect.");
  }
  if (!client.redirect_uris.includes(redirectUri)) {
    return messagePage("Let's start again", "The app that sent you here is not the one that was set up. Remove the connector and add it again.");
  }
  const state = q.get("state");
  const back = (error: string, description: string) =>
    redirect(withQuery(redirectUri, { error, error_description: description, state }));

  if (q.get("response_type") !== "code") return back("unsupported_response_type", "Only the code flow is supported");
  const challenge = q.get("code_challenge") ?? "";
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(challenge) || q.get("code_challenge_method") !== "S256") {
    return back("invalid_request", "PKCE with S256 is required");
  }
  const resource = q.get("resource");
  if (resource && resource.replace(/\/+$/, "") !== RESOURCE_URL && resource.replace(/\/+$/, "") !== PUBLIC_URL) {
    return back("invalid_target", "Unknown resource");
  }
  if (!igConfigured()) {
    return messagePage(
      "Almost ready",
      "Whoever runs this connector still has to finish the setup. If that is you, carry on here.",
      503,
      { href: "/setup", label: "Finish the setup" },
    );
  }

  const igState = randomToken(32);
  await sql`
    insert into oauth_auth_requests (state_hash, client_id, redirect_uri, code_challenge, client_state, scope, resource, expires_at)
    values (${sha256Hex(igState)}, ${clientId}, ${redirectUri}, ${challenge}, ${state}, ${MCP_SCOPE}, ${resource},
            ${new Date(Date.now() + AUTH_REQUEST_TTL_S * 1000)})`;
  // The cookie is a fallback in case Meta does not echo the state parameter back.
  const cookie = {
    "set-cookie": `${STATE_COOKIE}=${igState}; Max-Age=${AUTH_REQUEST_TTL_S}; Path=/auth/instagram; HttpOnly; Secure; SameSite=Lax`,
  };
  const unified = loginMode() === "unified";
  const target = unified
    ? withQuery(FB_AUTHORIZE_URL, {
        client_id: IG_APP_ID,
        config_id: IG_CONFIG_ID,
        redirect_uri: IG_REDIRECT_URI,
        response_type: "code",
        // No prompt=login: it offers "Continue with Instagram", which Meta answers with "Feature unavailable" while the app is not reviewed.
        state: igState,
      })
    : withQuery(IG_AUTHORIZE_URL, {
        client_id: IG_APP_ID,
        redirect_uri: IG_REDIRECT_URI,
        response_type: "code",
        scope: IG_SCOPES,
        state: igState,
      });
  // This page also shows which app is asking, so nobody can slip a login past the person unseen.
  return connectPage({ target, appName: client.client_name ?? "an app", appHost: new URL(redirectUri).host, unified, headers: cookie });
}

export interface PendingRequest {
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  client_state: string | null;
  scope: string;
  resource: string | null;
}

export interface LoginResult {
  igUserId: string;
  username: string | null;
  accountType: string | null;
  appScopedId: string | null;
  token: string;
  expiresAt: Date;
  scopes: string;
  mode: LoginMode;
}

export const backToClient = (request: PendingRequest, params: Record<string, string | null>): Response =>
  redirect(withQuery(request.redirect_uri, { ...params, state: request.client_state }));

/** Stores the Instagram accounts of this connection and returns the address in the AI app to go back to, with a one-time code. */
export async function completeLogin(request: PendingRequest, logins: LoginResult[]): Promise<string> {
  for (const login of logins) await saveLogin(login);
  const ids = logins.map((login) => login.igUserId);
  const authCode = randomToken(32);
  await sql`
    insert into oauth_codes (code_hash, client_id, redirect_uri, code_challenge, ig_user_id, account_ids, scope, resource, expires_at)
    values (${sha256Hex(authCode)}, ${request.client_id}, ${request.redirect_uri}, ${request.code_challenge},
            ${ids[0]!}, ${JSON.stringify(ids)}, ${request.scope}, ${request.resource}, ${new Date(Date.now() + AUTH_CODE_TTL_S * 1000)})`;
  return withQuery(request.redirect_uri, { code: authCode, state: request.client_state });
}

async function saveLogin(login: LoginResult): Promise<void> {
  await sql`
    insert into ig_users (ig_user_id, app_scoped_id, username, account_type, login_mode, token_enc, token_expires_at, token_refreshed_at, scopes)
    values (${login.igUserId}, ${login.appScopedId}, ${login.username}, ${login.accountType}, ${login.mode},
            ${encryptSecret(login.token)}, ${login.expiresAt}, now(), ${login.scopes})
    on conflict (ig_user_id) do update set
      app_scoped_id = excluded.app_scoped_id, username = excluded.username, account_type = excluded.account_type,
      login_mode = excluded.login_mode, token_enc = excluded.token_enc, token_expires_at = excluded.token_expires_at,
      token_refreshed_at = now(), scopes = excluded.scopes, updated_at = now()`;
  log("info", "ig_login_ok", { ig_user_id: login.igUserId, username: login.username, mode: login.mode });
}

export async function handleInstagramCallback(req: Request, url: URL): Promise<Response> {
  const q = url.searchParams;
  const igState = q.get("state") || readCookie(req, STATE_COOKIE);
  const rows = (await sql`
    delete from oauth_auth_requests where state_hash = ${sha256Hex(igState)} and expires_at > now() returning *`) as any[];
  const request: PendingRequest | undefined = rows[0];
  if (!request) {
    return messagePage("That took a little too long", "Go back to Claude and click Connect again.");
  }

  if (q.get("error")) {
    log("info", "ig_login_denied", { reason: q.get("error_reason") ?? q.get("error") });
    return backToClient(request, { error: "access_denied", error_description: "Instagram sign-in was cancelled" });
  }
  const code = (q.get("code") ?? "").replace(/#_$/, "");
  if (!code) return backToClient(request, { error: "server_error", error_description: "Meta returned no code" });

  try {
    if (loginMode() === "unified") {
      const { token, expiresAt } = await exchangeUnifiedCode(code);
      const api: Api = { token, mode: "unified" };
      const accounts = await listAssignedAccounts(api);
      if (accounts.length === 0) {
        log("warn", "ig_login_no_accounts", {});
        return messagePage(
          "Your Instagram did not come through",
          "The login worked, but no Instagram account was ticked. Go back to Claude, click Connect again and tick your account when Meta shows the list. If it is not in the list, add it to your Meta business portfolio first.",
          400,
          { href: "https://business.facebook.com/settings", label: "Open my portfolio" },
        );
      }
      const me = await graph(api, "GET", "me", { fields: "id" }).catch(() => null);
      const appScopedId = me?.id ? String(me.id) : null;
      const scopes = `login configuration ${IG_CONFIG_ID}`;
      if (accounts.length === 1) {
        const account = accounts[0]!;
        return redirect(
          await completeLogin(request, [
            { igUserId: account.id, username: account.username, accountType: null, appScopedId, token, expiresAt, scopes, mode: "unified" },
          ]),
        );
      }
      const pick = randomToken(32);
      const pending: PendingRequest = {
        client_id: request.client_id,
        redirect_uri: request.redirect_uri,
        code_challenge: request.code_challenge,
        client_state: request.client_state,
        scope: request.scope,
        resource: request.resource,
      };
      await sql`
        insert into pending_logins (pick_hash, request, token_enc, token_expires_at, app_scoped_id, accounts, expires_at)
        values (${sha256Hex(pick)}, ${JSON.stringify(pending)}, ${encryptSecret(token)}, ${expiresAt}, ${appScopedId},
                ${JSON.stringify(accounts)}, ${new Date(Date.now() + ACCOUNT_PICK_TTL_S * 1000)})`;
      return accountPickerPage(pick, accounts);
    }

    const { token, expiresAt, scopes } = await exchangeCodeForToken(code);
    const me = await graph({ token, mode: "instagram" }, "GET", "me", { fields: "id,user_id,username,account_type" });
    const igUserId = String(me?.user_id ?? "");
    if (!igUserId) throw new InstagramError("Instagram did not return the account ID");
    return redirect(
      await completeLogin(request, [
        {
          igUserId,
          username: me.username ?? null,
          accountType: me.account_type ?? null,
          appScopedId: me.id ? String(me.id) : null,
          token,
          expiresAt,
          scopes,
          mode: "instagram",
        },
      ]),
    );
  } catch (err) {
    log("error", "ig_login_failed", {
      mode: loginMode(),
      message: errorMessage(err),
      ...(err instanceof InstagramError ? err.details : {}),
    });
    return backToClient(request, { error: "server_error", error_description: "Instagram sign-in failed. Please try again." });
  }
}

/** Unified login with several shared accounts: the person ticked the ones this connection may use. */
export async function handleAccountSelect(req: Request): Promise<Response> {
  const tooLate = (): Response => messagePage("That took a little too long", "Go back to Claude and click Connect again.");
  if (req.method !== "POST") return tooLate();
  const form = new URLSearchParams(await readBody(req));
  const pick = form.get("pick") ?? "";
  const waiting = (await sql`
    select accounts from pending_logins where pick_hash = ${sha256Hex(pick)} and expires_at > now()`) as Array<{ accounts: string }>;
  if (!waiting[0]) return tooLate();
  const shared = JSON.parse(waiting[0].accounts) as IgAccount[];
  const ticked = new Set(form.getAll("account"));
  const accounts = shared.filter((account) => ticked.has(account.id));
  if (!accounts.length) return accountPickerPage(pick, shared, "Tick at least one account.");

  // Taking the row is what makes the choice count once.
  const rows = (await sql`
    delete from pending_logins where pick_hash = ${sha256Hex(pick)} and expires_at > now() returning *`) as any[];
  const pending = rows[0];
  if (!pending) return tooLate();
  const request = JSON.parse(pending.request) as PendingRequest;
  try {
    const target = await completeLogin(
      request,
      accounts.map((account) => ({
        igUserId: account.id,
        username: account.username,
        accountType: null,
        appScopedId: pending.app_scoped_id ?? null,
        token: decryptSecret(pending.token_enc),
        expiresAt: new Date(pending.token_expires_at),
        scopes: `login configuration ${IG_CONFIG_ID}`,
        mode: "unified",
      })),
    );
    return goOnPage(target);
  } catch (err) {
    log("error", "ig_login_failed", { mode: "unified", message: errorMessage(err) });
    return goOnPage(withQuery(request.redirect_uri, { error: "server_error", error_description: "Instagram sign-in failed. Please try again.", state: request.client_state }));
  }
}

/** The accounts of a stored code or token, the first one first. */
const accountIdsOf = (record: { ig_user_id: string; account_ids: string | null }): string[] =>
  record.account_ids ? (JSON.parse(record.account_ids) as string[]) : [record.ig_user_id];

export async function issueTokens(clientId: string, accountIds: string[], scope: string): Promise<Response> {
  const accessToken = `igmcp_at_${randomToken(32)}`;
  const refreshToken = `igmcp_rt_${randomToken(32)}`;
  const now = Date.now();
  const first = accountIds[0]!;
  const all = JSON.stringify(accountIds);
  await sql`
    insert into oauth_tokens (token_hash, kind, client_id, ig_user_id, account_ids, scope, expires_at) values
      (${sha256Hex(accessToken)}, 'access', ${clientId}, ${first}, ${all}, ${scope}, ${new Date(now + ACCESS_TOKEN_TTL_S * 1000)}),
      (${sha256Hex(refreshToken)}, 'refresh', ${clientId}, ${first}, ${all}, ${scope}, ${new Date(now + REFRESH_TOKEN_TTL_S * 1000)})`;
  void purgeExpired();
  return json({
    access_token: accessToken,
    token_type: "Bearer",
    expires_in: ACCESS_TOKEN_TTL_S,
    refresh_token: refreshToken,
    scope,
  });
}

export async function handleToken(req: Request): Promise<Response> {
  const type = req.headers.get("content-type") ?? "";
  if (!type.includes("application/x-www-form-urlencoded")) {
    return oauthError("invalid_request", "Body must be form encoded");
  }
  const form = new URLSearchParams(await readBody(req));
  const grant = form.get("grant_type");
  const clientId = form.get("client_id") ?? "";

  if (grant === "authorization_code") {
    const code = form.get("code") ?? "";
    const verifier = form.get("code_verifier") ?? "";
    const rows = (await sql`
      delete from oauth_codes where code_hash = ${sha256Hex(code)} and expires_at > now() returning *`) as any[];
    const record = rows[0];
    if (!record) return oauthError("invalid_grant", "The code is invalid or has expired");
    if (record.client_id !== clientId) return oauthError("invalid_grant", "The code was issued to another client");
    if (record.redirect_uri !== (form.get("redirect_uri") ?? "")) return oauthError("invalid_grant", "redirect_uri does not match");
    if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || !safeEqual(sha256Base64Url(verifier), record.code_challenge)) {
      return oauthError("invalid_grant", "PKCE verification failed");
    }
    return issueTokens(clientId, accountIdsOf(record), record.scope);
  }

  if (grant === "refresh_token") {
    const refreshToken = form.get("refresh_token") ?? "";
    const rows = (await sql`
      delete from oauth_tokens
      where token_hash = ${sha256Hex(refreshToken)} and kind = 'refresh' and expires_at > now() returning *`) as any[];
    const record = rows[0];
    if (!record) return oauthError("invalid_grant", "The refresh token is invalid or has expired");
    if (record.client_id !== clientId) return oauthError("invalid_grant", "The refresh token was issued to another client");
    const wanted = JSON.stringify(accountIdsOf(record));
    const users = (await sql`select ig_user_id from ig_users where ${wanted}::text::jsonb @> to_jsonb(ig_user_id)`) as Array<{ ig_user_id: string }>;
    const connected = accountIdsOf(record).filter((id) => users.some((user) => user.ig_user_id === id));
    if (!connected.length) return oauthError("invalid_grant", "The Instagram account is no longer connected");
    return issueTokens(clientId, connected, record.scope);
  }

  return oauthError("unsupported_grant_type", "Use authorization_code or refresh_token");
}
