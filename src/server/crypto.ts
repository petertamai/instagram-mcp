// instagram-mcp/src/server/crypto.ts
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { KEY_MIN, TOKEN_ENCRYPTION_KEY } from "./config";
import { fatal } from "./log";

if (TOKEN_ENCRYPTION_KEY.length < KEY_MIN) fatal(`TOKEN_ENCRYPTION_KEY needs at least ${KEY_MIN} characters`);
// Base64 of 32 bytes is used as it is: every login stored before other keys were allowed depends on that.
const decoded = Buffer.from(TOKEN_ENCRYPTION_KEY, "base64");
const ENC_KEY = decoded.length === 32 ? decoded : createHash("sha256").update(TOKEN_ENCRYPTION_KEY).digest();

export const sha256Hex = (value: string): string => createHash("sha256").update(value).digest("hex");
export const sha256Base64Url = (value: string): string => createHash("sha256").update(value).digest("base64url");
export const randomToken = (bytes = 32): string => randomBytes(bytes).toString("base64url");

/** Proves that this server wrote the value, without storing anything. */
export const sign = (value: string): string => createHmac("sha256", ENC_KEY).update(value).digest("base64url");

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", ENC_KEY, iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return `v1.${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${data.toString("base64url")}`;
}

export function decryptSecret(blob: string): string {
  const [version, iv, tag, data] = blob.split(".");
  if (version !== "v1" || !iv || !tag || !data) throw new Error("Stored token has an unknown format");
  const decipher = createDecipheriv("aes-256-gcm", ENC_KEY, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}
