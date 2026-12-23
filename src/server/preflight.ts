// instagram-mcp/src/server/preflight.ts
// Checks every setting before anything else starts, so a new install hears about all problems at once.
// main.ts imports this first. It may only import config and log: the other files need these settings themselves.
import {
  DATABASE_URL, env, KEY_MIN, PUBLIC_URL, S3_ACCESS_KEY_ID, S3_BUCKET, S3_ENDPOINT, S3_SECRET_ACCESS_KEY, TOKEN_ENCRYPTION_KEY,
} from "./config";
import { log } from "./log";

const problems: string[] = [];

if (!DATABASE_URL) {
  problems.push("DATABASE_URL is empty. Add a PostgreSQL database first, then point this at it. On Railway the value is ${{Postgres.DATABASE_URL}}, with the name of your database service.");
} else if (!/^postgres(ql)?:\/\//.test(DATABASE_URL)) {
  problems.push("DATABASE_URL must start with postgres:// or postgresql://. Copy the whole connection address of the database.");
}

if (!TOKEN_ENCRYPTION_KEY) {
  problems.push("TOKEN_ENCRYPTION_KEY is empty. Set it to any random text of 44 characters or more, and never change it afterwards.");
} else if (TOKEN_ENCRYPTION_KEY.length < KEY_MIN) {
  problems.push(`TOKEN_ENCRYPTION_KEY has ${TOKEN_ENCRYPTION_KEY.length} characters and needs at least ${KEY_MIN}. Use random text of 44 characters or more.`);
}

if (!/^https?:\/\/[^\s/]+$/.test(PUBLIC_URL)) {
  problems.push("PUBLIC_URL must be only the address of this server, for example https://example.up.railway.app. On Railway you can leave it out.");
} else if (env("RAILWAY_PROJECT_ID") && !env("PUBLIC_URL") && !env("RAILWAY_PUBLIC_DOMAIN")) {
  problems.push("This service has no public address. On Railway open its Settings, then Networking, press Generate Domain and deploy again.");
}

// Without any of these the connector runs and only uploads are off. Some of them is always a mistake.
const storage = { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY };
const missing = Object.entries(storage).filter(([, value]) => !value).map(([name]) => name);
if (missing.length && missing.length < Object.keys(storage).length) {
  problems.push(`The storage bucket is only partly set. Still empty: ${missing.join(", ")}.`);
}

if (problems.length) {
  log("error", "startup_failed", {
    message: `${problems.length === 1 ? "One setting needs" : `${problems.length} settings need`} fixing before this can start`,
    problems,
  });
  process.exit(1);
}
