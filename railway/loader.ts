// instagram-mcp/railway/loader.ts
// The Railway Function itself. A function file may hold 96 KB, and the app is bigger, so this
// starts the release named by RELEASE_SHA256 from the database. While that release is missing it
// waits for it at PUT /release, and takes only the exact file whose SHA-256 matches the variable.
import { SQL } from "bun";
import { createHash } from "node:crypto";

const wanted = (Bun.env.RELEASE_SHA256 ?? "").trim().toLowerCase();
if (!/^[0-9a-f]{64}$/.test(wanted)) throw new Error("RELEASE_SHA256 must be the SHA-256 of dist/server.js");
if (!Bun.env.DATABASE_URL) throw new Error("DATABASE_URL is required");

const MAX_BYTES = 8 * 1024 * 1024;
const hashOf = (text: string): string => createHash("sha256").update(text).digest("hex");
const sql = new SQL(Bun.env.DATABASE_URL, { max: 1 });
await sql`create table if not exists releases (sha256 text primary key, body text not null, created_at timestamptz not null default now())`;

async function stored(): Promise<string | null> {
  const rows = (await sql`select body from releases where sha256 = ${wanted}`) as Array<{ body: string }>;
  return rows[0] && hashOf(rows[0].body) === wanted ? rows[0].body : null;
}

function receive(): Promise<string> {
  console.log(JSON.stringify({ level: "warn", event: "waiting_for_release", sha256: wanted }));
  return new Promise((resolve) => {
    const server = Bun.serve({
      port: Number(Bun.env.PORT ?? "8080"),
      hostname: "0.0.0.0",
      maxRequestBodySize: MAX_BYTES,
      async fetch(req) {
        const path = new URL(req.url).pathname;
        if (path !== "/release" || req.method !== "PUT") {
          return new Response("Updating. Try again in a minute.", { status: 503, headers: { "retry-after": "60" } });
        }
        const body = await req.text();
        if (hashOf(body) !== wanted) return new Response("This is not the expected release", { status: 403 });
        await sql`insert into releases (sha256, body) values (${wanted}, ${body}) on conflict (sha256) do nothing`;
        await sql`delete from releases where sha256 not in (select sha256 from releases order by created_at desc limit 5)`;
        setTimeout(() => void server.stop().then(() => resolve(body)), 100);
        return new Response("Stored. Starting.");
      },
    });
  });
}

const code = (await stored()) ?? (await receive());
await sql.end();
const file = `/tmp/instagram-mcp-${wanted.slice(0, 16)}.mjs`;
await Bun.write(file, code);
await import(file);
