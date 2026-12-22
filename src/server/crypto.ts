// instagram-mcp/src/server/crypto.ts
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { TOKEN_ENCRYPTION_KEY } from "./config";
import { fatal } from "./log";

if (!TOKEN_ENCRYPTION_KEY) fatal("TOKEN_ENCRYPTION_KEY is required (base64 of 32 random bytes)");
const ENC_KEY = Buffer.from(TOKEN_ENCRYPTION_KEY, "base64");
if (ENC_KEY.length !== 32) fatal("TOKEN_ENCRYPTION_KEY must decode to exactly 32 bytes");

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
