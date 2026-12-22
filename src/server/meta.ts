// instagram-mcp/src/server/meta.ts
import { createHmac } from "node:crypto";
import { PUBLIC_URL, IG_APP_SECRET, WEBHOOK_VERIFY_TOKEN } from "./config";
import { log } from "./log";
import { randomToken, safeEqual } from "./crypto";
import { sql, deleteUserData } from "./db";
import { SECURITY_HEADERS, json, readBody } from "./http";
import { messagePage } from "./pages";

export function parseSignedRequest(signedRequest: string): { user_id?: string } | null {
  const [signature, payload] = signedRequest.split(".");
  if (!signature || !payload || !IG_APP_SECRET) return null;
  const expected = createHmac("sha256", IG_APP_SECRET).update(payload).digest("base64url");
  if (!safeEqual(expected, signature.replace(/=+$/, ""))) return null;
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

export async function handleMetaCallback(req: Request, kind: "deauthorize" | "data-deletion"): Promise<Response> {
  const form = new URLSearchParams(await readBody(req));
  const data = parseSignedRequest(form.get("signed_request") ?? "");
  if (!data?.user_id) return json({ error: "invalid_signed_request" }, 400);
  const removed = await deleteUserData(String(data.user_id));
  log("info", "meta_callback", { kind, removed });
  if (kind === "deauthorize") return json({ ok: true });
  const confirmationCode = randomToken(12);
  await sql`insert into deletion_requests (confirmation_code) values (${confirmationCode})`;
  return json({ url: `${PUBLIC_URL}/deletion-status?code=${confirmationCode}`, confirmation_code: confirmationCode });
}

/** Meta webhook endpoint. The dashboard needs one to verify; events are acknowledged and not stored. */
export async function handleWebhook(req: Request, url: URL): Promise<Response> {
  if (req.method === "GET") {
    const q = url.searchParams;
    const supplied = q.get("hub.verify_token") ?? "";
    if (q.get("hub.mode") === "subscribe" && WEBHOOK_VERIFY_TOKEN && safeEqual(supplied, WEBHOOK_VERIFY_TOKEN)) {
      return new Response(q.get("hub.challenge") ?? "", { status: 200, headers: { "content-type": "text/plain", ...SECURITY_HEADERS } });
    }
    return json({ error: "forbidden" }, 403);
  }
  const body = await readBody(req);
  const signature = req.headers.get("x-hub-signature-256") ?? "";
  const expected = `sha256=${createHmac("sha256", IG_APP_SECRET).update(body).digest("hex")}`;
  if (!IG_APP_SECRET || !safeEqual(signature, expected)) return json({ error: "invalid_signature" }, 401);
  return json({ ok: true });
}

export async function handleDeletionStatus(url: URL): Promise<Response> {
  const code = url.searchParams.get("code") ?? "";
  const rows = (await sql`select created_at from deletion_requests where confirmation_code = ${code}`) as Array<{
    created_at: Date;
  }>;
  if (!rows[0]) return messagePage("Deletion request not found", "No deletion request matches this code.", 404);
  return messagePage(
    "Your data has been deleted",
    `The stored Instagram token and sign-in data for this account were deleted on ${new Date(rows[0].created_at).toISOString().slice(0, 10)}.`,
    200,
  );
}
