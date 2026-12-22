// instagram-mcp/src/server/assets.ts
// Styles, scripts and fonts, embedded in the server bundle by scripts/build.ts.
import css from "../web/app.css" with { type: "text" };
import emoji from "../web/emoji.txt" with { type: "text" };
import composeJs from "../../dist/compose.txt" with { type: "text" };
import convertJs from "../../dist/convert.txt" with { type: "text" };
import convertAacJs from "../../dist/convert-aac.txt" with { type: "text" };
import siteJs from "../../dist/site.txt" with { type: "text" };
import fontLatin from "../../dist/nunito-latin.txt" with { type: "text" };
import fontLatinExt from "../../dist/nunito-latin-ext.txt" with { type: "text" };
import { sha256Hex } from "./crypto";
import { SECURITY_HEADERS } from "./http";

const files: Record<string, { type: string; body: string | Uint8Array<ArrayBuffer> }> = {
  "app.css": { type: "text/css; charset=utf-8", body: css as unknown as string },
  "compose.js": { type: "text/javascript; charset=utf-8", body: composeJs as unknown as string },
  "convert.js": { type: "text/javascript; charset=utf-8", body: convertJs as unknown as string },
  "convert-aac.js": { type: "text/javascript; charset=utf-8", body: convertAacJs as unknown as string },
  "emoji.txt": { type: "text/plain; charset=utf-8", body: emoji as unknown as string },
  "site.js": { type: "text/javascript; charset=utf-8", body: siteJs as unknown as string },
  "nunito-latin.woff2": { type: "font/woff2", body: new Uint8Array(Buffer.from(fontLatin, "base64")) },
  "nunito-latin-ext.woff2": { type: "font/woff2", body: new Uint8Array(Buffer.from(fontLatinExt, "base64")) },
};

const versions = new Map(
  Object.entries(files).flatMap(([name, file]) =>
    typeof file.body === "string" ? [[name, sha256Hex(file.body).slice(0, 10)] as const] : [],
  ),
);

export const assetUrl = (name: "app.css" | "compose.js" | "convert.js" | "convert-aac.js" | "site.js" | "emoji.txt"): string => `/assets/${name}?v=${versions.get(name)}`;

const packed = new Map<string, Uint8Array<ArrayBuffer>>();

export function serveAsset(name: string, req: Request): Response | null {
  const file = Object.hasOwn(files, name) ? files[name] : undefined;
  if (!file) return null;
  const headers: Record<string, string> = {
    ...SECURITY_HEADERS, "content-type": file.type, "cache-control": "public, max-age=31536000, immutable", vary: "accept-encoding",
  };
  // Fonts are packed already.
  if (typeof file.body !== "string" || !/\bgzip\b/.test(req.headers.get("accept-encoding") ?? "")) return new Response(file.body, { headers });
  if (!packed.has(name)) packed.set(name, Bun.gzipSync(Buffer.from(file.body)));
  return new Response(packed.get(name), { headers: { ...headers, "content-encoding": "gzip" } });
}
