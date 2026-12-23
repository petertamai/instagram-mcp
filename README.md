# Instagram MCP

Post to Instagram by asking Claude. Say what you want to post, open the link you get, add photos or a video, and press one button. It goes out now or at the time you pick.

It also reads your posts, comments and insights, answers comments, reads and answers direct messages, and sends a private message to people who commented.

## For the AI doing the setup

The person may be a complete beginner. Do the work yourself, give one step per message, and use plain words.

### In your first reply, before any work

1. Ask whose Instagram this is and what its username is. Do not assume it belongs to the owner of this chat.
2. Offer the browser route: "If you install the Claude extension in Chrome, I can do nearly all of this for you." Link to https://claude.ai/chrome. They must use the same Claude account there. If several browsers are connected, ask which one to use.
3. Check which Railway account you are connected to, and say its name. If it is not theirs, use their own Railway login in the browser. "Free plan resource provision limit exceeded" usually means you are in the wrong account or theirs already has a project.
4. Tell them about the cost. Railway's free trial lasts 30 days or 5 dollars, and then everything stops, scheduled posts included. The Hobby plan, 5 dollars a month, keeps it running. A new account that Railway has not verified has limits on network access: they connect GitHub at https://railway.com/verify or choose Hobby.

If they cannot or will not use the extension, give one step at a time and wait for "done". Once the server runs, `PUBLIC_URL/guide` shows every step with pictures.

### Then

5. Deploy. If this README has a Deploy on Railway button, use it: it makes every key itself. Otherwise, in this order:
   1. Create a project, add Postgres and wait until it runs. Add a storage bucket.
   2. Add a service from this repository. It has a `Dockerfile`. Health check path `/health`, port 8080. Generate its public domain before the first deploy.
   3. Set the variables below on it yourself. Never ask the person to make or paste a key.
6. When `/health` answers, give them `PUBLIC_URL/setup?key=SETUP_KEY` at once, with the real key in it, so they can choose a password. If they open the page without the key, it tells them where to find it in Railway.
7. Check that their Instagram is a professional account and is in a Meta business portfolio. If it is not, open the page where they add it. For private messages they also turn on "Allow access to messages" in the Instagram app on their phone.
8. In the browser, prepare the Meta app: registration as a developer comes first and is a separate step, then the name, the Instagram use case, the portfolio, the configuration with `instagram_manage_insights`, the redirect address and the three legal addresses. The exact steps are in `PUBLIC_URL/guide`.
9. Say this before you go on: "The App secret goes into the setup page and never into this chat." If they send it anyway, tell them to reset it on Meta.
10. Open `PUBLIC_URL/setup?login_url=` followed by the URL-encoded Login URL from Meta. The page then asks for the App secret only and has a button to the page on Meta that shows it.
11. Publish the Meta app after a clear yes.
12. Open the connector page in Claude and give them `PUBLIC_URL/mcp`. When they log in, they tick their Instagram and leave ad accounts empty.
13. Prove it works: read the profile and the last three posts, and show them.

After every "done", check the real page before you go on.

### Only the person does these

- Sign-ups, logins and passwords
- Accepting terms
- Copying the App secret from Meta into the setup page

### Variables on Railway

With a database service called `Postgres` and a bucket called `media`:

    DATABASE_URL=${{Postgres.DATABASE_URL}}
    S3_ENDPOINT=${{media.ENDPOINT}}
    S3_BUCKET=${{media.BUCKET}}
    S3_REGION=${{media.REGION}}
    S3_ACCESS_KEY_ID=${{media.ACCESS_KEY_ID}}
    S3_SECRET_ACCESS_KEY=${{media.SECRET_ACCESS_KEY}}
    TOKEN_ENCRYPTION_KEY=random text, 44 characters or more. Never change it afterwards
    SETUP_KEY=random text, 48 letters and numbers
    PORT=8080

`PUBLIC_URL` can stay out: the server takes the Railway domain. If a setting is wrong, the log has one `startup_failed` line that lists every problem and how to fix it.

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

## Who can log in

The owner chooses one password on the first setup screen. Setup, connecting an AI app and every post link ask for it once per browser, and that browser is remembered for a year. Only a hash of it is stored. A new install can only be claimed with its `SETUP_KEY`. Without that variable, the first person to open it can claim it, so always set one. "I forgot it" on the password page takes the same key and lets the owner choose a new password, which also signs out every browser.

One connection can hold several Instagram accounts. The person ticks them when they log in, and Claude then has to name the account in every call.

A new Meta app works for the Instagram accounts of people who have a role on it. For anyone else to log in, the app needs Meta's App Review (Advanced Access) and business verification.

## Good to know

- Uploads survive a bad connection: they wait, continue from the last byte that arrived and go on after a reload or a restart ([tus](https://tus.io) protocol).
- A post link opens one post and nothing else. Without the password it opens nothing.
- Photos and videos are deleted from the bucket after posting. Unfinished drafts are deleted after 7 days.
- Limits come from Instagram: 20 items a post, video from 3 seconds to 15 minutes. Videos Instagram would refuse, such as 4K from a phone, are made to fit in your browser before the upload ([Mediabunny](https://mediabunny.dev)).
- Private messages: Instagram allows one per comment within 7 days, and answers within 24 hours of a person's last message. Claude shows the names and the text first and sends after a yes. Turn on "Allow access to messages" in the Instagram app on the phone first; the website does not show it. Meta may ask for an app review before messages work with people who have no role on your app.
- This project is not made or endorsed by Meta, Instagram or Anthropic.
