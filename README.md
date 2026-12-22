# Instagram MCP

Post to Instagram by asking Claude. Say what you want to post, open the link you get, add photos or a video, and press one button. It goes out now or at the time you pick.

It also reads your posts, comments and insights, and answers comments.

## What is inside

| Folder | What it does |
|---|---|
| `src/server` | The MCP server, login, setup page, drafts, uploads and the worker that publishes on time |
| `src/web` | What people see: styles, the post page, emoji, photo and video preparation |
| `scripts/build.ts` | Builds everything into one file, `dist/server.js` |
| `railway/loader.ts` | Starts that file inside a Railway Function |
| `Dockerfile` | Runs the same app anywhere that runs containers |

It needs Bun, a PostgreSQL database and an S3-compatible bucket. All settings are in `.env.example`.

    bun install
    bun run build
    bun run start

## For the AI doing the setup

The person should only have to log in to Railway and paste two values from Meta. Do the rest yourself:

1. Create a Railway project with Postgres, a storage bucket and a service that runs this repository's `Dockerfile`.
2. Generate `TOKEN_ENCRYPTION_KEY` (32 random bytes, base64) and `SETUP_KEY` (long random text). Set every variable from `.env.example`, using references for the database and the bucket.
3. Give the service a public domain and set `PUBLIC_URL` to it. Check that `/health` answers.
4. Give the person the link `PUBLIC_URL/setup?key=SETUP_KEY` straight away. They choose a password first, then the page walks them through Meta. Never ask for the password or the Meta app secret in the chat.
5. Point them to `PUBLIC_URL/guide` if they get stuck: it is the full step-by-step guide with every link.
6. When the page says it is ready, give them `PUBLIC_URL/mcp` to add as a connector.

## Who can log in

The owner chooses one password on the first setup screen. Setup, connecting an AI app and every post link ask for it once per browser, and that browser is remembered for a year. Only a hash of it is stored. Until it is chosen, the first person to open a new install can claim it, so choose it as soon as the install is up. A forgotten password is replaced at `PUBLIC_URL/setup?password=new&key=SETUP_KEY`, which also signs out every browser.

A new Meta app works for the Instagram accounts of people who have a role on it. For anyone else to log in, the app needs Meta's App Review (Advanced Access) and business verification.

## Good to know

- A post link opens one post and nothing else. Without the password it opens nothing.
- Photos and videos are deleted from the bucket after posting. Unfinished drafts are deleted after 7 days.
- Limits come from Instagram: 20 items a post, video from 3 seconds to 15 minutes, up to 300 MB and 1920 pixels wide.
- This project is not made or endorsed by Meta, Instagram or Anthropic.
