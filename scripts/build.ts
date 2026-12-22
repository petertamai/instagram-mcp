// instagram-mcp/scripts/build.ts
// Builds the browser code, then one server file with everything inside: dist/server.js
import { mkdir } from "node:fs/promises";

const root = new URL("..", import.meta.url).pathname;
await mkdir(`${root}dist`, { recursive: true });

async function bundle(entry: string, target: "browser" | "bun", name: string): Promise<void> {
  const result = await Bun.build({ entrypoints: [root + entry], target, minify: true });
  if (!result.success) throw new AggregateError(result.logs, `${entry} did not build`);
  await Bun.write(`${root}dist/${name}`, await result.outputs[0]!.text());
}

await bundle("src/web/site.client.ts", "browser", "site.txt");
await bundle("src/web/compose.client.ts", "browser", "compose.txt");
await bundle("src/web/convert.ts", "browser", "convert.txt");
await bundle("src/web/convert-aac.ts", "browser", "convert-aac.txt");
for (const font of ["nunito-latin", "nunito-latin-ext"]) {
  const bytes = await Bun.file(`${root}src/web/${font}.woff2`).arrayBuffer();
  await Bun.write(`${root}dist/${font}.txt`, Buffer.from(bytes).toString("base64"));
}
await bundle("src/server/main.ts", "bun", "server.js");
const server = Bun.file(`${root}dist/server.js`);
const hash = new Bun.CryptoHasher("sha256").update(await server.arrayBuffer()).digest("hex");
console.log(`dist/server.js ${(server.size / 1024).toFixed(0)} KB sha256 ${hash}`);
