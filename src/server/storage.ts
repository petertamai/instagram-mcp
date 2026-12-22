// instagram-mcp/src/server/storage.ts
// Minimal S3 client (Signature V4): only the calls this app needs, including multipart
// uploads that arrive one part per request.
import { createHash, createHmac } from "node:crypto";
import { S3_ACCESS_KEY_ID, S3_BUCKET, S3_ENDPOINT, S3_REGION, S3_SECRET_ACCESS_KEY, S3_URL_STYLE } from "./config";

const hex = (data: string | Uint8Array): string => createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Buffer, data: string): Buffer => createHmac("sha256", key).update(data).digest();
const encode = (value: string): string =>
  encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

function target(key: string): { host: string; path: string; origin: string } {
  const endpoint = new URL(S3_ENDPOINT);
  const path = key.split("/").map(encode).join("/");
  if (S3_URL_STYLE === "path") return { host: endpoint.host, path: `/${S3_BUCKET}/${path}`, origin: endpoint.origin };
  const host = `${S3_BUCKET}.${endpoint.host}`;
  return { host, path: `/${path}`, origin: `${endpoint.protocol}//${host}` };
}

const canonicalQuery = (query: Record<string, string>): string =>
  Object.keys(query)
    .sort()
    .map((name) => `${encode(name)}=${encode(query[name]!)}`)
    .join("&");

function sign(day: string, text: string): string {
  const key = hmac(hmac(hmac(hmac(`AWS4${S3_SECRET_ACCESS_KEY}`, day), S3_REGION), "s3"), "aws4_request");
  return createHmac("sha256", key).update(text).digest("hex");
}

const timestamp = (): string => new Date().toISOString().replace(/[-:]|\.\d{3}/g, "");

async function call(
  method: string,
  key: string,
  query: Record<string, string> = {},
  body?: Uint8Array | string,
  headers: Record<string, string> = {},
): Promise<Response> {
  const { host, path, origin } = target(key);
  const now = timestamp();
  const day = now.slice(0, 8);
  const payload = hex(body ?? "");
  const all: Record<string, string> = { ...headers, host, "x-amz-content-sha256": payload, "x-amz-date": now };
  const names = Object.keys(all).sort();
  const signed = names.join(";");
  const canonical = [
    method,
    path,
    canonicalQuery(query),
    ...names.map((name) => `${name}:${all[name]!.trim()}`),
    "",
    signed,
    payload,
  ].join("\n");
  const scope = `${day}/${S3_REGION}/s3/aws4_request`;
  const signature = sign(day, ["AWS4-HMAC-SHA256", now, scope, hex(canonical)].join("\n"));
  const { host: _host, ...sent } = all;
  const search = canonicalQuery(query);
  const res = await fetch(`${origin}${path}${search ? `?${search}` : ""}`, {
    method,
    body: body as BodyInit | undefined,
    headers: {
      ...sent,
      authorization: `AWS4-HMAC-SHA256 Credential=${S3_ACCESS_KEY_ID}/${scope}, SignedHeaders=${signed}, Signature=${signature}`,
    },
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok && !(method === "DELETE" && res.status === 404)) {
    throw new Error(`Storage ${method} failed with HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
  return res;
}

/** A temporary public address for one file, so Instagram can download it. */
export function presignedUrl(key: string, seconds: number): string {
  const { host, path, origin } = target(key);
  const now = timestamp();
  const scope = `${now.slice(0, 8)}/${S3_REGION}/s3/aws4_request`;
  const query: Record<string, string> = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${S3_ACCESS_KEY_ID}/${scope}`,
    "X-Amz-Date": now,
    "X-Amz-Expires": String(seconds),
    "X-Amz-SignedHeaders": "host",
  };
  const canonical = ["GET", path, canonicalQuery(query), `host:${host}`, "", "host", "UNSIGNED-PAYLOAD"].join("\n");
  const signature = sign(now.slice(0, 8), ["AWS4-HMAC-SHA256", now, scope, hex(canonical)].join("\n"));
  return `${origin}${path}?${canonicalQuery(query)}&X-Amz-Signature=${signature}`;
}

export async function putObject(key: string, body: Uint8Array, contentType: string): Promise<void> {
  await call("PUT", key, {}, body, { "content-type": contentType });
}

export async function getObject(key: string): Promise<Response> {
  return call("GET", key);
}

export async function objectSize(key: string): Promise<number> {
  return Number((await call("HEAD", key)).headers.get("content-length") ?? "-1");
}

export async function deleteObject(key: string): Promise<void> {
  await call("DELETE", key);
}

export async function startMultipart(key: string, contentType: string): Promise<string> {
  const xml = await (await call("POST", key, { uploads: "" }, "", { "content-type": contentType })).text();
  const id = /<UploadId>([^<]+)<\/UploadId>/.exec(xml)?.[1];
  if (!id) throw new Error("Storage did not return an upload id");
  return id;
}

export async function putPart(key: string, uploadId: string, part: number, body: Uint8Array): Promise<string> {
  const res = await call("PUT", key, { partNumber: String(part), uploadId }, body);
  const etag = res.headers.get("etag");
  if (!etag) throw new Error("Storage did not confirm the part");
  return etag;
}

export async function finishMultipart(key: string, uploadId: string, etags: string[]): Promise<void> {
  const parts = etags
    .map((etag, i) => `<Part><PartNumber>${i + 1}</PartNumber><ETag>${etag.replace(/&/g, "&amp;")}</ETag></Part>`)
    .join("");
  const res = await call("POST", key, { uploadId }, `<CompleteMultipartUpload>${parts}</CompleteMultipartUpload>`);
  const xml = await res.text();
  // S3 can answer 200 and still report an error in the body.
  if (xml.includes("<Error>")) throw new Error(`Storage could not join the parts: ${xml.slice(0, 300)}`);
}

export async function abortMultipart(key: string, uploadId: string): Promise<void> {
  await call("DELETE", key, { uploadId });
}

/** The address browsers load videos from, for the page's content security policy. */
export const storageOrigin = (): string => (S3_ENDPOINT && S3_BUCKET ? target("x").origin : "");
