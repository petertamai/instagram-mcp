// instagram-mcp/src/server/pages.ts
// Every screen a person can see, except the post page's behaviour (src/web/compose.client.ts).
import { assetUrl } from "./assets";
import { CONTACT_EMAIL, igConfigured, LEGAL_UPDATED, MAX_SCHEDULE_DAYS, OPERATOR_NAME, PASSWORD_MIN, PUBLIC_URL, RESOURCE_URL, SERVICE_NAME } from "./config";
import { escapeHtml, SECURITY_HEADERS } from "./http";
import type { IgAccount } from "./instagram";
import { storageOrigin } from "./storage";

const MARK = `<svg class="igmcp-mark" viewBox="0 0 36 36" aria-hidden="true"><path fill="#FFD21F" d="M8 2h20a7 7 0 0 1 7 7v13a7 7 0 0 1-7 7H17l-8 6v-6H8a7 7 0 0 1-7-7V9a7 7 0 0 1 7-7Z"/><path fill="#17181C" d="M7 23.5 13.6 14a1.6 1.6 0 0 1 2.6 0l3.5 5 1.9-2.4a1.6 1.6 0 0 1 2.5 0l5 6.9Z"/></svg>`;
const icon = (path: string): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const ICONS = {
  look: icon('<path d="M4 19V9M10 19V5M16 19v-7M22 19H2"/>'),
  talk: icon('<path d="M21 12a8 8 0 0 1-8 8H4l1.8-3A8 8 0 1 1 21 12Z"/>'),
  post: icon('<path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>'),
};

interface LayoutOptions {
  title: string;
  body: string;
  status?: number;
  scripts?: Array<"compose.js" | "site.js">;
  form?: boolean;
  bare?: boolean;
  /** The page converts video, which needs a worker and WebAssembly. */
  media?: boolean;
  headers?: Record<string, string>;
}

export function layout({ title, body, status = 200, scripts = [], form = false, bare = false, media = false, headers = {} }: LayoutOptions): Response {
  const top = bare
    ? ""
    : `<header class="igmcp-top"><a href="${escapeHtml(PUBLIC_URL)}">${MARK}<span>${escapeHtml(SERVICE_NAME)}</span></a><a class="igmcp-top__guide" href="/guide">Guide</a></header>`;
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#000000" media="(prefers-color-scheme: dark)">
<title>${escapeHtml(title)}</title>
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(MARK.replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" '))}">
<link rel="preload" href="/assets/nunito-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${assetUrl("app.css")}">
${scripts.map((name) => `<script type="module" src="${assetUrl(name)}"></script>`).join("\n")}
</head>
<body>${top}${body}</body>
</html>`;
  const csp = [
    "default-src 'none'",
    "style-src 'self'",
    `script-src 'self'${media ? " 'wasm-unsafe-eval'" : ""}`,
    `worker-src ${media ? "blob:" : "'none'"}`,
    "font-src 'self'",
    "connect-src 'self'",
    "img-src 'self' blob: data:",
    `media-src 'self' blob: ${storageOrigin()}`.trim(),
    "base-uri 'none'",
    "frame-ancestors 'none'",
    `form-action ${form ? "'self'" : "'none'"}`,
  ].join("; ");
  return new Response(html, {
    status,
    headers: {
      ...SECURITY_HEADERS,
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": csp,
      ...headers,
    },
  });
}

const stage = (inner: string): string => `<main class="igmcp-stage"><div class="igmcp-stage__in">${inner}</div></main>`;
export const outside = (href: string, text: string): string =>
  `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(text)}</a>`;
export const copy = (value: string): string =>
  `<div class="igmcp-copy"><code>${escapeHtml(value)}</code><button type="button" data-copy="${escapeHtml(value)}">Copy</button></div>`;

export function messagePage(title: string, message: string, status = 400, action?: { href: string; label: string }): Response {
  const button = action ? `<a class="igmcp-btn" href="${escapeHtml(action.href)}">${escapeHtml(action.label)}</a>` : "";
  return layout({
    title,
    status,
    body: stage(`<h1>${escapeHtml(title)}</h1><p class="igmcp-lead">${escapeHtml(message)}</p>${button}`),
  });
}

/* Login */

export function connectPage(options: {
  target: string;
  appName: string;
  appHost: string;
  unified: boolean;
  headers: Record<string, string>;
}): Response {
  const app = escapeHtml(options.appName.slice(0, 60));
  const help = options.unified
    ? `<details class="igmcp-help"><summary>My Instagram is not in the list</summary><ol>
<li>In the Instagram app, make sure your account is a professional one (Business or Creator). It is free.</li>
<li>Open ${outside("https://business.facebook.com/settings", "your Meta business portfolio")}, choose Accounts, then Instagram accounts, then Add.</li>
<li>Come back here and tap the yellow button again.</li></ol><p><a href="/guide" target="_blank" rel="noopener">Open the full guide</a></p></details>`
    : "";
  return layout({
    title: "Connect your Instagram",
    headers: options.headers,
    body: stage(`<h1>Connect your Instagram</h1>
<p class="igmcp-lead"><strong>${app}</strong> will be able to:</p>
<ul class="igmcp-can">
<li>${ICONS.look}<span>See your posts and how they perform</span></li>
<li>${ICONS.talk}<span>Read and answer comments</span></li>
<li>${ICONS.post}<span>Publish the posts you ask for</span></li>
</ul>
<a class="igmcp-btn" href="${escapeHtml(options.target)}">Continue</a>
<p class="igmcp-small">${options.unified ? "You choose Instagram or Facebook and log in on Meta's own page" : "You log in on Instagram's own page"}, so we never see your password. Afterwards you go back to ${escapeHtml(options.appHost)}. If you did not start this, close this page.</p>
${help}`),
  });
}

export function accountPickerPage(pick: string, accounts: IgAccount[]): Response {
  const buttons = accounts
    .map((account) => {
      const query = new URLSearchParams({ pick, account: account.id });
      return `<a class="igmcp-btn igmcp-btn--plain" href="/auth/instagram/select?${escapeHtml(query.toString())}">@${escapeHtml(account.username ?? account.id)}</a>`;
    })
    .join("");
  return layout({ title: "Which account?", body: stage(`<h1>Which account do you want to use?</h1>${buttons}`) });
}

/* Home */

const SCENE = `<svg viewBox="0 0 300 300" aria-hidden="true"><rect width="300" height="300" fill="#8FD3F4"/><circle cx="214" cy="84" r="34" fill="#FFF3B8"/><path fill="#1F8FB8" d="M0 158h300v74H0z"/><path fill="#46AFCF" d="M0 190c40-12 60 10 100 0s60-10 100 0 60 10 100 0v46H0z"/><path fill="#F3DDAE" d="M0 226c70-22 190-18 300 6v68H0z"/><path fill="#17181C" d="M86 262 74 150l8-1 14 112z"/><path fill="#E8503A" d="M20 160c14-36 82-50 116-18-22-6-44-4-58 4-18-4-40 2-58 14Z"/></svg>`;

export function homePage(): Response {
  const setupNote = igConfigured()
    ? ""
    : `<p class="igmcp-note">Not switched on yet. <a href="/setup">Finish the setup</a>.</p>`;
  return layout({
    title: SERVICE_NAME,
    scripts: ["site.js"],
    body: `<main class="igmcp-hero">
<div>
<h1>Post to Instagram by asking Claude</h1>
<p class="igmcp-lead">Say what you want to post. You get a link, drop in your photos or video, and it goes out now or whenever you choose.</p>
${setupNote}
<a class="igmcp-btn igmcp-hero__cta" href="/guide">First time? Start here</a>
<h2 class="igmcp-hero__sub">Already set up? Add it to your app</h2>
<div class="igmcp-tabs" role="tablist" aria-label="Where you use it">
<button role="tab" id="t-claude" aria-controls="p-claude" aria-selected="true">Claude</button>
<button role="tab" id="t-code" aria-controls="p-code" aria-selected="false" tabindex="-1">Claude Code</button>
<button role="tab" id="t-other" aria-controls="p-other" aria-selected="false" tabindex="-1">Other apps</button>
</div>
<section class="igmcp-panel" role="tabpanel" id="p-claude" aria-labelledby="t-claude">
<ol><li>Copy this address.${copy(RESOURCE_URL)}</li>
<li>${outside("https://claude.ai/plugins", "Open Plugins in Claude")}, press Add, then Add custom connector, and paste it.</li>
<li>Press Connect and log in.</li></ol>
</section>
<section class="igmcp-panel" role="tabpanel" id="p-code" aria-labelledby="t-code" hidden>
<ol><li>Run this in your terminal.${copy(`claude mcp add --transport http instagram ${RESOURCE_URL}`)}</li>
<li>Start Claude Code, type /mcp, choose instagram and log in.</li></ol>
</section>
<section class="igmcp-panel" role="tabpanel" id="p-other" aria-labelledby="t-other" hidden>
<ol><li>Add this as a remote MCP server (Streamable HTTP) in any app that supports logging in to one.${copy(RESOURCE_URL)}</li>
<li>Log in when it asks.</li></ol>
</section>
</div>
<div class="igmcp-demo" role="img" aria-label="Example: you ask Claude to post a beach photo tomorrow at nine, and it is scheduled.">
<p class="igmcp-demo__say">Post my beach photo tomorrow at 9 in the morning</p>
<div class="igmcp-demo__card">${SCENE}<p>First swim of the year 🌊☀️</p></div>
</div>
</main>
<footer class="igmcp-foot"><a href="/guide">Guide</a><a href="/terms">Terms</a><a href="/privacy">Privacy</a><span>Not made by Meta, Instagram or Anthropic.</span></footer>`,
  });
}

/* The post page */

export function composePage(options: { link: string; username: string; state: unknown }): Response {
  const data = JSON.stringify({ base: `/p/${options.link}`, username: options.username, max_days: MAX_SCHEDULE_DAYS, emoji: assetUrl("emoji.txt"), convert: assetUrl("convert.js"), convert_aac: assetUrl("convert-aac.js"), post: options.state });
  return layout({
    title: "Your post",
    bare: true,
    media: true,
    scripts: ["compose.js"],
    body: `<div id="app" data-boot="${escapeHtml(data)}"><noscript>${stage("<h1>Please turn on JavaScript</h1><p class=\"igmcp-lead\">This page needs it to upload your photos.</p>")}</noscript></div>`,
  });
}

/* The owner's password */

const passwordField = (name: string, hint: string, extra: string): string =>
  `<label class="igmcp-label" for="password">${hint}</label>
<div class="igmcp-secret"><input class="igmcp-input" id="password" name="${name}" type="password" required maxlength="200" autofocus ${extra}><button type="button" data-show="password">Show</button></div>`;
const problem = (error?: string): string => `<p class="igmcp-wrong" role="alert">${error ? escapeHtml(error) : "&nbsp;"}</p>`;

export function loginPage(options: { next: string; error?: string; status?: number }): Response {
  return layout({
    title: "Your password",
    status: options.status ?? 200,
    scripts: ["site.js"],
    form: true,
    body: stage(`<h1>Type your password</h1>
<p class="igmcp-lead">Only once in this browser. It is remembered for a year.</p>
<form method="post" action="/login">
<input type="hidden" name="next" value="${escapeHtml(options.next)}">
${passwordField("password", "Password", 'autocomplete="current-password"')}
${problem(options.error)}
<button class="igmcp-btn" type="submit">Continue</button>
</form>
<details class="igmcp-help"><summary>I forgot it</summary><ol>
<li>Log in to Railway, open this project and click the connector.</li>
<li>Open Variables and copy the value of SETUP_KEY.</li>
<li>Open this address with that value at the end, and choose a new password.${copy(`${PUBLIC_URL}/setup?password=new&key=`)}</li>
</ol></details>`),
  });
}

export function passwordPage(options: { key: string; first: boolean; error?: string }): Response {
  return layout({
    title: options.first ? "Choose a password" : "Change your password",
    status: options.error ? 400 : 200,
    scripts: ["site.js"],
    form: true,
    body: stage(`<h1>${options.first ? "Choose a password" : "Change your password"}</h1>
<p class="igmcp-lead">${options.first ? "It keeps this connector yours. Nobody can post or change anything without it." : "Every other browser will ask for the new one."}</p>
<form method="post" action="/setup">
<input type="hidden" name="key" value="${escapeHtml(options.key)}">
${passwordField("new_password", `At least ${PASSWORD_MIN} characters`, `minlength="${PASSWORD_MIN}" autocomplete="new-password"`)}
${problem(options.error)}
<button class="igmcp-btn" type="submit">Save and continue</button>
</form>
<p class="igmcp-small">A few words in a row are easy to remember and hard to guess. This browser will not ask again for a year.</p>`),
  });
}

/* Setup, for whoever runs the connector */

export function setupPage(options: { key: string; redirectUri: string; ready: boolean; error?: string; saved?: boolean }): Response {
  const { key, redirectUri, ready, error, saved } = options;
  const note = error
    ? `<p class="igmcp-note" role="alert">${escapeHtml(error)}</p>`
    : saved
      ? `<div class="igmcp-note igmcp-note--good" role="status">Saved. Your connector is ready.</div>
<p>Add this address in Claude, then press Connect:</p>${copy(RESOURCE_URL)}${
          key ? `<p>Keep this private link somewhere safe. It lets you in if you ever forget your password:</p>${copy(`${PUBLIC_URL}/setup?key=${encodeURIComponent(key)}`)}` : ""
        }`
      : ready
        ? `<p class="igmcp-note igmcp-note--good">Everything is set up. You only need this page to change something.</p>`
        : "";
  return layout({
    title: "Setup",
    status: error ? 400 : 200,
    scripts: ["site.js"],
    form: true,
    body: `<main class="igmcp-doc">
<h1>Set up your connector</h1>
<p class="igmcp-lead">You do this once, and it is free. It is easiest on a computer.</p>
<p><a class="igmcp-go-link" href="/guide">Show me every step with pictures</a></p>
${note}
<ol class="igmcp-steps">
<li><h2>Make an app on Meta</h2><p>${outside("https://developers.facebook.com/apps", "Open Meta for Developers")} and press Create App. Give it a name and press Next. Press "Content management" on the left, tick "Manage messaging &amp; content on Instagram", press Next and pick your business portfolio.</p></li>
<li><h2>Open the login settings</h2><p>In your new app, go to Use cases, then Customize, then "API setup with Unified login" in the list on the left. Create a configuration, then press Preview, Edit permissions, and add instagram_manage_insights.</p><p>If your app has "API setup with Instagram login" instead, use that. With it, Claude sees all your comments; the Unified login can miss some.</p></li>
<li><h2>Paste this address into "Register a new redirect URL"</h2><p>It is further down the same page. For Instagram login it is under Business login settings, OAuth redirect URIs. Press Save there.</p>${copy(redirectUri)}</li>
<li><h2>Bring two things back here</h2>
<form method="post" action="/setup" autocomplete="off">
<input type="hidden" name="key" value="${escapeHtml(key)}">
<label class="igmcp-label" for="login-url">Login URL</label>
<p class="igmcp-small">Same page on Meta, under Login URL. It starts with https://www.facebook.com/dialog/oauth, or for Instagram login with https://www.instagram.com/oauth/authorize</p>
<input class="igmcp-input" id="login-url" name="login_url" type="text" required maxlength="2000">
<label class="igmcp-label" for="app-secret">App secret</label>
<p class="igmcp-small">On Meta: App settings, then Basic, then Show. For Instagram login, take the Instagram app secret from the top of its setup page instead.</p>
<input class="igmcp-input" id="app-secret" name="app_secret" type="password" required maxlength="200">
<label class="igmcp-label" for="contact-email">Your email</label>
<p class="igmcp-small">Shown on your Privacy and Terms pages. Meta wants to see one.</p>
<input class="igmcp-input" id="contact-email" name="contact_email" type="email" maxlength="200" value="${escapeHtml(CONTACT_EMAIL)}">
<p class="igmcp-small">&nbsp;</p>
<button class="igmcp-btn" type="submit">Save</button>
</form></li>
<li><h2>Publish the app on Meta</h2><p>In the menu on the left press App settings, then Basic. Paste these three addresses there:</p>
<p class="igmcp-label">Privacy policy</p>${copy(`${PUBLIC_URL}/privacy`)}
<p class="igmcp-label">Terms of service</p>${copy(`${PUBLIC_URL}/terms`)}
<p class="igmcp-label">User data deletion (first change the list to "Data deletion callback URL")</p>${copy(`${PUBLIC_URL}/meta/data-deletion`)}
<p>Press Save changes at the bottom. Then press Publish in the menu on the left, and Publish again.</p>
<p>Until Meta has reviewed the app, only people with a role on it can log in.</p></li>
</ol>
<p class="igmcp-small">The app secret is stored encrypted and never shown again. <a href="/setup?${escapeHtml(new URLSearchParams({ password: "new", ...(key ? { key } : {}) }).toString())}">Change your password</a></p>
</main>`,
  });
}

/* Legal */

function legalPage(title: string, intro: string, sections: Array<[string, string]>): Response {
  const operator = OPERATOR_NAME
    ? `This connector is run by ${escapeHtml(OPERATOR_NAME)}.`
    : "This connector is run by the person or organisation that set it up at this address (the operator).";
  const contact = CONTACT_EMAIL
    ? ` Contact: <a href="mailto:${escapeHtml(CONTACT_EMAIL)}">${escapeHtml(CONTACT_EMAIL)}</a>.`
    : " To reach the operator, use the contact details they gave you when they shared this connector.";
  return layout({
    title: `${title} - ${SERVICE_NAME}`,
    body: `<main class="igmcp-doc"><h1>${escapeHtml(title)}</h1><p class="igmcp-lead">${intro}</p>
${sections.map(([heading, html]) => `<h2>${escapeHtml(heading)}</h2>${html}`).join("\n")}
<h2>Who runs this and how to reach them</h2><p>${operator}${contact}</p>
<p>This connector is independent software. It is not made, endorsed or supported by Meta, Instagram or Anthropic.</p></main>
<footer class="igmcp-foot"><a href="/terms">Terms</a><a href="/privacy">Privacy</a><span>Last updated ${LEGAL_UPDATED}</span></footer>`,
  });
}

const list = (...items: string[]): string => `<ul>${items.map((item) => `<li>${item}</li>`).join("")}</ul>`;

export function privacyPage(): Response {
  return legalPage(
    "Privacy policy",
    `${escapeHtml(SERVICE_NAME)} lets you use your Instagram professional account from an AI assistant such as Claude. This page says what data it handles and what you can do about it.`,
    [
      ["What is stored", list(
        "Your Instagram account ID, username and account type.",
        "An Instagram access token, encrypted, so the connector can act for you.",
        "Sign-in tokens for the AI assistant you connected, stored as one-way hashes.",
        "Drafts and scheduled posts you make with a post link: the caption, the time, and the photos and videos you add.",
        "Private messages you send to people who commented: their username, your message and whether it was sent, so nobody gets it twice.",
        "Technical logs: the time, the name of the tool that was used and whether it worked. Logs do not contain your content or your tokens.",
      )],
      ["How long photos, videos and drafts are kept", "<p>Photos and videos are deleted from this connector soon after the post is published. Drafts you do not finish are deleted after 7 days, and a scheduled post that could not be published is deleted 7 days after its time. The text and status of a published post are kept for 30 days so you can check it. The record of a private message to a commenter is deleted within about 40 days.</p>"],
      ["What is not stored", "<p>Your existing posts, comments, insights and messages are fetched from Instagram only when you ask for them. They pass through the connector to your AI assistant and are not kept. The connector never sees your Instagram or Facebook password.</p>"],
      ["Post links", "<p>Each post link is private and cannot be guessed. Anyone who has it can see, change and publish that one post, so share it only with people who may do that.</p>"],
      ["Why the data is used", "<p>Only to do what you ask: read your profile, posts and insights, manage comments and messages, and publish content on your account. Your data is not sold, not used for advertising and not used to build profiles.</p>"],
      ["Who receives it", list(
        "Meta (Instagram), to carry out each request on your account.",
        "The AI assistant you connected, which receives the results of your requests.",
        "The hosting provider the operator uses to run this connector, its database and its file storage.",
      )],
      ["How to delete your data", list(
        "Ask your AI assistant to disconnect your Instagram account. This deletes everything stored about you, including drafts, scheduled posts and the record of private messages.",
        "Or remove this app in your Instagram or Meta business settings. Meta then tells the connector to delete your data.",
        "Or ask the operator, using the contact details below. You can also ask for a copy of your data, or to correct it.",
      )],
      ["Changes", "<p>If this policy changes, the new version is published on this page with a new date.</p>"],
    ],
  );
}

export function termsPage(): Response {
  return legalPage(
    "Terms of use",
    `By connecting your Instagram account to ${escapeHtml(SERVICE_NAME)} you agree to these terms.`,
    [
      ["What the connector does", "<p>It links an AI assistant, such as Claude, to your Instagram professional account so the assistant can read your profile, posts and insights, manage comments, and publish or schedule content when you ask it to.</p>"],
      ["Your account and your responsibility", list(
        "Connect only an Instagram account that you own or are allowed to manage.",
        "Publishing and comment actions happen on your account, in public. You are responsible for everything posted, replied to, hidden or deleted through the connector, including what your AI assistant does on your instructions and what anyone does with a post link you shared.",
        "Add only photos, videos and text that you have the right to publish.",
      )],
      ["Rules of use", list(
        "Follow Instagram's Terms of Use and Community Guidelines and Meta's Platform Terms.",
        "Do not use the connector for spam, harassment, deception or anything unlawful.",
        "Do not try to break, overload or get around the limits of the connector or of Instagram.",
      )],
      ["Availability", "<p>The connector is provided as it is, without any promise that it will always work, be free of errors or stay available. A scheduled post can go out late or fail, so check important ones. Instagram can change or limit what the connector is able to do at any time.</p>"],
      ["Liability", "<p>As far as the law allows, the operator is not liable for losses that come from using the connector, including lost content, lost reach, account restrictions or actions taken on your account through it. Nothing in these terms removes rights that the law does not allow to be removed.</p>"],
      ["Stopping", "<p>You can stop at any time by disconnecting, as described in the privacy policy. The operator may suspend or end access, for example if these terms are broken or the connector is shut down.</p>"],
      ["Changes", "<p>If these terms change, the new version is published on this page with a new date. Using the connector after that date means you accept the new version.</p>"],
    ],
  );
}
