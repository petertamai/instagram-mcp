// instagram-mcp/src/server/guide.ts
// The public step-by-step guide, from a plain Instagram account to the first post.
import { DRAWINGS } from "./drawings";
import { IG_REDIRECT_URI, PUBLIC_URL, RESOURCE_URL } from "./config";
import { copy, layout, outside } from "./pages";

interface Step {
  id: string;
  title: string;
  html: string;
}

const go = (href: string, label: string): string =>
  `<p><a class="igmcp-go-link" href="${href}" target="_blank" rel="noopener noreferrer">${label}</a></p>`;

const PORTFOLIO = "https://business.facebook.com/settings";
const META_APPS = "https://developers.facebook.com/apps";

const READY: Step[] = [
  {
    id: "professional",
    title: "Make your Instagram a professional account",
    html: `<p>It is free, and your posts and followers stay as they are. In the Instagram app on your phone:</p>
${DRAWINGS.professional}
<p>Choose Creator or Business. Both work. If it already says professional, skip this.</p>`,
  },
  {
    id: "portfolio",
    title: "Open your Meta business portfolio",
    html: `${go(PORTFOLIO, "Open Meta business settings")}
<p>Log in with your Facebook account. If you have no portfolio yet, Meta offers to create one. Any name is fine.</p>${DRAWINGS.portfolio}`,
  },
  {
    id: "add-instagram",
    title: "Put your Instagram in the portfolio",
    html: `<p>On the same page:</p>${DRAWINGS.addInstagram}
<p>Log in with your Instagram. Do not skip this step: Meta only shows accounts that are in a portfolio, so yours would be missing when you connect.</p>`,
  },
];

const META: Step[] = [
  {
    id: "create-app",
    title: "Create the app",
    html: `${go(META_APPS, "Open Meta for Developers")}
${DRAWINGS.createApp}
<p>Give the app any name. The first time, Meta may ask you to register as a developer. That is free too.</p>`,
  },
  {
    id: "open-setup",
    title: "Open the login settings",
    html: `<p>In your new app, use the menu on the left:</p>
${DRAWINGS.openSetup}
<p>Everything in the next three steps happens on this tab, so keep it open.</p>`,
  },
  {
    id: "configuration",
    title: "Choose what Claude may do",
    html: `<p>Make a new configuration and add this one extra permission, so Claude can see how your posts perform:</p>${copy("instagram_manage_insights")}${DRAWINGS.configuration}`,
  },
  {
    id: "redirect",
    title: "Paste the redirect address",
    html: `<p>Find Redirect URL on the tab, paste this and press Save:</p>${copy(IG_REDIRECT_URI)}${DRAWINGS.redirect}
<p>Not under App settings, Advanced. That box looks similar but does something else.</p>`,
  },
  {
    id: "two-values",
    title: "Copy two things into your setup page",
    html: `<p>Open your private setup link. It ends with /setup?key= and a long code, and the person or AI that installed the connector has it. Paste these two there and press Save.</p>
<p><strong>Login URL</strong>, from the same tab:</p>${DRAWINGS.loginUrl}
<p><strong>App secret</strong>, from the menu on the left:</p>${DRAWINGS.appSecret}
<p>Never send the app secret to anyone or paste it into a chat. It is the key to your app.</p>`,
  },
  {
    id: "publish",
    title: "Publish the app",
    html: `<p>Fill in these addresses under App settings, Basic:</p>
<p class="igmcp-label">Privacy policy</p>${copy(`${PUBLIC_URL}/privacy`)}
<p class="igmcp-label">Terms of service</p>${copy(`${PUBLIC_URL}/terms`)}
<p class="igmcp-label">Data deletion callback</p>${copy(`${PUBLIC_URL}/meta/data-deletion`)}
${DRAWINGS.publish}
<p>After you press Publish, the menu should say Published.</p>`,
  },
];

const CONNECT: Step[] = [
  {
    id: "add-connector",
    title: "Add the connector",
    html: `<p>Copy this address:</p>${copy(RESOURCE_URL)}
${go("https://claude.ai/plugins", "Open Plugins in Claude")}
${DRAWINGS.addConnector}
<p>Then press Connect. Do this on a computer or in the browser. Once it is connected, it works in Claude on your phone too.</p>`,
  },
  {
    id: "log-in",
    title: "Log in and tick your Instagram",
    html: `<p>Press Continue on the yellow button. On Meta's page, choose the portfolio from the first part, tick your Instagram account and press through to Finish.</p>${DRAWINGS.logIn}`,
  },
  {
    id: "first-post",
    title: "Make your first post",
    html: `<p>Start a new chat in Claude and say:</p>${copy("Make me a link to post a photo on Instagram")}
<p>Open the link, add your photo and press the yellow button. Nothing goes on Instagram before you press it.</p>${DRAWINGS.firstPost}`,
  },
];

const PROBLEMS: Array<[string, string]> = [
  ["My Instagram is not in Meta's list", `It is not in the portfolio you picked. Go back and choose another portfolio, or add your Instagram under ${outside(PORTFOLIO, "Accounts, Instagram accounts")} and connect again.`],
  ['The page says "Almost ready"', "The setup page has not been filled in yet. Whoever runs the connector has to paste the Login URL and App secret there."],
  ["Meta shows a redirect or URL error", "The redirect address is missing or has a typo. Copy it again from this guide, paste it and press Save."],
  ["Setup says the app secret does not belong to the app", "The Login URL and the App secret came from two different apps. Copy both again from the same one."],
  ["Someone else cannot log in", "Until Meta has reviewed the app, only people with a role on it can log in. Each person can make their own app with this guide, or the owner can ask Meta for App Review."],
  ["Claude does not offer me a link", "Disconnect the connector in Claude, connect it again and start a new chat."],
];

const steps = (list: Step[], from: number): string =>
  `<ol class="igmcp-steps igmcp-steps--guide" start="${from}">${list
    .map(
      (step, index) => `<li id="${step.id}" data-step="${step.id}"><span class="igmcp-num" aria-hidden="true">${from + index}</span>
<h3>${step.title}</h3>${step.html}
<button type="button" class="igmcp-done" aria-pressed="false">Done</button></li>`,
    )
    .join("")}</ol>`;

export function guidePage(): Response {
  const total = READY.length + META.length + CONNECT.length;
  return layout({
    title: "Step-by-step guide",
    scripts: ["site.js"],
    body: `<main class="igmcp-doc igmcp-guide">
<h1>From zero to your first post</h1>
<p class="igmcp-lead">Follow the steps from top to bottom. In each picture, press the yellow spots in order: 1, 2, 3.</p>
<nav class="igmcp-parts" aria-label="Parts of this guide">
<a href="#ready"><strong>Get your Instagram ready</strong><span>Everyone</span></a>
<a href="#meta"><strong>Set up your Meta app</strong><span>Only if you run your own connector</span></a>
<a href="#connect"><strong>Connect it to Claude</strong><span>Everyone</span></a>
</nav>
<div class="igmcp-progress" data-progress data-total="${total}" hidden><div><i></i></div><p role="status"></p></div>
<section id="ready"><h2>Get your Instagram ready</h2>${steps(READY, 1)}</section>
<section id="meta"><h2>Set up your Meta app</h2>
<p>Meta only lets apps talk to Instagram, so you make a small one of your own. It is free. If somebody else set up the connector for you, skip to <a href="#connect">Connect it to Claude</a>.</p>
${steps(META, READY.length + 1)}</section>
<section id="connect"><h2>Connect it to Claude</h2>${steps(CONNECT, READY.length + META.length + 1)}</section>
<section id="help"><h2>If something goes wrong</h2>
${PROBLEMS.map(([question, answer]) => `<details class="igmcp-help"><summary>${question}</summary><p>${answer}</p></details>`).join("")}
</section>
<p class="igmcp-small">The pictures are simplified drawings, not the real pages. Meta changes those often, so if a button has a slightly different name, look for the closest match.</p>
</main>
<footer class="igmcp-foot"><a href="/">Home</a><a href="/terms">Terms</a><a href="/privacy">Privacy</a><span>Not made by Meta, Instagram or Anthropic.</span></footer>`,
  });
}
