// instagram-mcp/src/server/guide.ts
// The public step-by-step guide, from a plain Instagram account to the first post.
import { DRAWINGS } from "./drawings";
import { IG_REDIRECT_URI, PUBLIC_URL, RESOURCE_URL } from "./config";
import { copy, layout, outside, type SetupStep } from "./pages";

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
  {
    id: "messages",
    title: "Let Claude read and answer your messages",
    html: `<p>This one is only in the Instagram app on your phone. The website does not show it.</p>${DRAWINGS.messages}
<p>If you do not want Claude to see your private messages, skip this. Everything else works without it.</p>`,
  },
];

const META: Step[] = [
  {
    id: "register",
    title: "Register as a Meta developer",
    html: `${go("https://developers.facebook.com/", "Open Meta for Developers")}
<p>Log in with your Facebook account and press Get Started at the top right. Accept Meta's terms and answer its questions. It may send a code to your phone. This is free, and you do it once.</p>
<p>If you see My Apps instead of Get Started, you are registered already.</p>`,
  },
  {
    id: "create-app",
    title: "Create the app",
    html: `${go(META_APPS, "Open Meta for Developers")}
${DRAWINGS.createApp}
<p>Meta asks a few short questions:</p>
${DRAWINGS.appDetails}
<p>The Instagram choice is hidden at first. Press Content management on the left and it appears:</p>${DRAWINGS.useCase}
<p>Pick the same portfolio you used in the first part. "Unverified business" is fine.</p>${DRAWINGS.business}
<p>Press Next once more, check the summary and press the button at the bottom to create the app. Meta may ask for your Facebook password.</p>`,
  },
  {
    id: "open-setup",
    title: "Open the login settings",
    html: `<p>In your new app, use the menu on the left:</p>
${DRAWINGS.openSetup}
<p>A new page opens with its own small list on the left:</p>${DRAWINGS.unified}
<p>The next three steps all happen on this page, so keep it open. You only need its first part, "1. Configure your app". Leave parts 2, 3 and 4 alone.</p>
<details class="igmcp-help"><summary>My app says "API setup with Instagram login"</summary><p>Use that one. With it Claude sees all your comments, while the Unified login can miss some. Then these things are in other places:</p><ul>
<li>You need no configuration, so skip that step.</li>
<li>The redirect address goes under Business login settings, OAuth redirect URIs. The Login URL is there too.</li>
<li>The App secret you need is the Instagram app secret, at the top of that page.</li></ul></details>`,
  },
  {
    id: "configuration",
    title: "Choose what Claude may do",
    html: `<p>Make a configuration. Then add this one extra permission to it, so Claude can see how your posts perform:</p>${copy("instagram_manage_insights")}${DRAWINGS.configuration}
<p>Your configuration should now say Selected.</p>`,
  },
  {
    id: "redirect",
    title: "Paste the redirect address",
    html: `<p>Further down the same page, find "Register a new redirect URL". Paste this and press Save:</p>${copy(IG_REDIRECT_URI)}${DRAWINGS.redirect}
<p>Not under App settings, Advanced. That box looks similar but does something else.</p>`,
  },
  {
    id: "two-values",
    title: "Copy two things into your setup page",
    html: `<p>${outside(`${PUBLIC_URL}/setup`, "Open your setup page")}. The first time, it asks you to choose a password. Then paste these two there and press Save.</p>
<p><strong>Login URL</strong>, from the same page:</p>${DRAWINGS.loginUrl}
<p><strong>App secret</strong>, from the menu on the left:</p>${DRAWINGS.appSecret}
<p>Never send the app secret to anyone or paste it into a chat. It is the key to your app.</p>`,
  },
  {
    id: "publish",
    title: "Publish the app",
    html: `<p>In the menu on the left press App settings, then Basic. Fill in these three addresses:</p>
<p class="igmcp-label">Privacy policy</p>${copy(`${PUBLIC_URL}/privacy`)}
<p class="igmcp-label">Terms of service</p>${copy(`${PUBLIC_URL}/terms`)}
<p class="igmcp-label">User data deletion (first change the list to "Data deletion callback URL")</p>${copy(`${PUBLIC_URL}/meta/data-deletion`)}
${DRAWINGS.addresses}
<p>You can leave everything else on that page empty. Now publish:</p>${DRAWINGS.publish}
<p>When it worked, the menu on the left says Published.</p>`,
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
    html: `<p>Press Continue on the yellow button. On Meta's page, choose the portfolio from the first part, tick your Instagram account and press through to Finish.</p>${DRAWINGS.logIn}
<p>Meta may also offer ad accounts. They are not needed, so leave them empty.</p>
<p>More than one Instagram? Tick them all. Then say in the chat which one you mean.</p>`,
  },
  {
    id: "first-post",
    title: "Make your first post",
    html: `<p>Start a new chat in Claude and say:</p>${copy("Make me a link to post a photo on Instagram")}
<p>Open the link, add your photo and press the yellow button. Nothing goes on Instagram before you press it.</p>${DRAWINGS.firstPost}
<p>Do you want to schedule posts? Then the connector has to keep running. Railway's free trial stops everything after 30 days, or earlier when its 5 dollars are used up. Its Hobby plan keeps it on for 5 dollars a month.</p>`,
  },
];

const PROBLEMS: Array<[string, string]> = [
  ["My scheduled post did not go out", `Most likely the connector was switched off. ${outside("https://railway.com/dashboard", "Open Railway")} and look at your plan: when the free trial or the monthly credit is used up, everything stops until you choose a plan. After that, ask Claude to show your scheduled posts.`],
  ["It asks for a setup key", "That proves the connector is yours, so nobody else can take it. Log in to Railway, open the project, click the connector, open Variables and copy the value of SETUP_KEY."],
  ["My Instagram is not in Meta's list", `It is not in the portfolio you picked. Go back and choose another portfolio, or add your Instagram under ${outside(PORTFOLIO, "Accounts, Instagram accounts")} and connect again.`],
  ['The page says "Almost ready"', "The setup page has not been filled in yet. Whoever runs the connector has to paste the Login URL and App secret there."],
  ["It asks for a password", "It is the one you chose on the setup page. Each browser asks once and remembers it for a year. Forgot it? The password page shows how to choose a new one."],
  ["Meta shows a redirect or URL error", "The redirect address is missing or has a typo. Copy it again from this guide, paste it and press Save."],
  ["Setup says the app secret does not belong to the app", "The Login URL and the App secret came from two different apps. Copy both again from the same one."],
  ["Claude cannot read or send my messages", "On your phone, in the Instagram app, open Settings, then Messages and story replies, then Message controls, and turn on Allow access to messages. The website does not show this setting. If it still does not work, disconnect the connector in Claude and connect it again. Meta may also have to review your app before it can message people who have no role on it."],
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

/** One step of the Meta part, for the setup page. */
export function guideStep(id: string): SetupStep {
  const step = META.find((one) => one.id === id);
  if (!step) throw new Error(`The guide has no step called ${id}`);
  return { title: step.title, html: step.html };
}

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
