// instagram-mcp/src/server/drawings.ts
// Simplified drawings of the screens in the guide. They only point at what to press: no logos,
// no working fields, so they can never be mistaken for the real pages.

/** Something to press. The number is the order of the clicks inside one drawing. */
const tap = (order: number, html: string, kind = ""): string =>
  `<span class="igmcp-tap ${kind}">${html}<b>${order}</b></span>`;
const btn = (text: string): string => `<span class="igmcp-d-btn">${text}</span>`;
const row = (text: string, end = ""): string => `<span class="igmcp-d-row"><span>${text}</span>${end}</span>`;
const field = (label: string, value: string, end = ""): string =>
  `<span><span class="igmcp-d-label">${label}</span><span class="igmcp-d-line"><span class="igmcp-d-field">${value}</span>${end}</span></span>`;
const title = (text: string): string => `<span class="igmcp-d-title">${text}</span>`;
const grey = (...widths: Array<"s" | "m" | "l">): string => widths.map((w) => `<span class="igmcp-d-grey is-${w}"></span>`).join("");

const figure = (label: string, kind: string, html: string): string =>
  `<div class="igmcp-draw ${kind}" role="img" aria-label="${label}"><div aria-hidden="true">${html}</div></div>`;

function browser(label: string, address: string, main: string, menu: string[] = []): string {
  const side = menu.length ? `<span class="igmcp-d-side">${menu.join("")}</span>` : "";
  return figure(
    label,
    "",
    `<span class="igmcp-d-bar"><i></i><i></i><i></i><span>${address}</span></span><span class="igmcp-d-body">${side}<span class="igmcp-d-main">${main}</span></span>`,
  );
}

const phone = (label: string, html: string): string => figure(label, "igmcp-draw--phone", `<span class="igmcp-d-main">${html}</span>`);

const DEV = "developers.facebook.com";
const BUSINESS = "business.facebook.com";
const item = (text: string): string => `<span class="igmcp-d-item">${text}</span>`;
const on = (text: string): string => `<span class="igmcp-d-item is-on">${text}</span>`;

export const DRAWINGS = {
  professional: phone(
    "In the Instagram app: open your profile, press the menu, then Account type and tools, then Switch to professional account.",
    `<span class="igmcp-d-line">${title("your_name")}${tap(1, "☰", "is-round")}</span>${grey("l", "m")}
${tap(2, row("Account type and tools", "›"))}${tap(3, row("Switch to professional account", "›"))}${grey("m")}`,
  ),
  portfolio: browser(
    "Meta business settings: open the list at the top left and pick your portfolio, or press Create a business portfolio.",
    BUSINESS,
    `${tap(1, `<span class="igmcp-d-field">Choose a portfolio ▾</span>`)}
<span class="igmcp-d-pop">${row("Your business")}${tap(2, row("+ Create a business portfolio"))}</span>`,
  ),
  addInstagram: browser(
    "In the menu on the left press Accounts, then Instagram accounts, then the Add button.",
    BUSINESS,
    `${title("Instagram accounts")}<span>${tap(3, btn("+ Add"))}</span>${grey("l", "m")}`,
    [item("Users"), tap(1, item("Accounts")), item("&nbsp; Pages"), tap(2, on("&nbsp; Instagram accounts"))],
  ),
  messages: phone(
    "In the Instagram app: open Settings, then Messages and story replies, then Message controls, and turn on Allow access to messages.",
    `${title("Settings")}${tap(1, row("Messages and story replies", "›"))}${tap(2, row("Message controls", "›"))}${tap(3, row("Allow access to messages", "On"))}${grey("m")}`,
  ),
  createApp: browser("On the My Apps page press Create App.", DEV, `<span class="igmcp-d-line">${title("Apps")}${tap(1, btn("Create App"))}</span>${grey("l", "m")}`),
  appDetails: browser(
    "App details: type any app name, check the email, then press Next.",
    DEV,
    `${title("1. App details")}${tap(1, field("App name", "My Instagram helper"), "is-wide")}${field("App contact email", "you@example.com")}
<span class="igmcp-d-end">${tap(2, btn("Next"))}</span>`,
  ),
  useCase: browser(
    "Use cases: press Content management in the list on the left, tick Manage messaging and content on Instagram, then press Next.",
    DEV,
    `${title("2. Use cases")}${row("Access the Threads API", "☐")}${tap(2, row("Manage messaging &amp; content on Instagram", "☑"))}${row("Access the Live Video API", "☐")}
<span class="igmcp-d-end">${tap(3, btn("Next"))}</span>`,
    [item("○ Featured"), item("○ All"), tap(1, on("● Content management")), item("○ Others")],
  ),
  business: browser(
    "Business: choose your business portfolio, then press Next.",
    DEV,
    `${title("3. Business")}${tap(1, row("● &nbsp;Your business"))}${row("○ &nbsp;I don't want to connect a business portfolio yet")}
<span class="igmcp-d-end">${tap(2, btn("Next"))}</span>`,
  ),
  openSetup: browser(
    "Press Use cases on the left, then Customize next to Manage messaging and content on Instagram.",
    DEV,
    `${title("Use cases")}${row("Manage messaging &amp; content on Instagram", tap(2, btn("Customize")))}`,
    [item("Dashboard"), item("Required actions"), tap(1, on("Use cases")), item("Testing"), item("Publish")],
  ),
  unified: browser(
    "In the list on the left press API setup with Unified login.",
    DEV,
    `${title("1. Configure your app")}${grey("l", "m")}`,
    [item("Permissions and features"), tap(1, on("API setup with Unified login")), item("API setup with Facebook login")],
  ),
  configuration: browser(
    "Under Configure your app create a configuration. Then press Preview, then Edit permissions, and add instagram_manage_insights.",
    DEV,
    `${title("1. Configure your app")}<span>${tap(1, btn("Create configuration"))}</span>
${row("<strong>Your configuration</strong>", tap(2, btn("Preview")))}
${row("☑ &nbsp;instagram_basic")}${row("☑ &nbsp;instagram_content_publish")}${row("☑ &nbsp;instagram_manage_comments")}${row("☑ &nbsp;instagram_manage_messages")}
<span class="igmcp-d-end">${tap(3, btn("Edit permissions"))}</span>${tap(4, row("☑ &nbsp;<strong>instagram_manage_insights</strong>"))}`,
  ),
  redirect: browser(
    "Paste the address into the box called Register a new redirect URL and press Save next to it.",
    DEV,
    `${title("Redirect URL")}${tap(1, field("Register a new redirect URL", "https://…/auth/instagram/callback"), "is-wide")}<span class="igmcp-d-end">${tap(2, btn("Save"))}</span>`,
  ),
  loginUrl: browser(
    "On the same page, under Login URL, press Copy.",
    DEV,
    `${title("Login URL")}${field("Add this URL to your app", "https://www.facebook.com/dialog/oauth?…", tap(1, btn("Copy")))}`,
  ),
  appSecret: browser(
    "Press App settings on the left, then Basic, then Show next to App secret.",
    DEV,
    `${field("App ID", "1234567890")}${field("App secret", "●●●●●●●●", tap(3, btn("Show")))}`,
    [item("Use cases"), item("Publish"), tap(1, item("App settings")), tap(2, on("&nbsp; Basic")), item("&nbsp; Advanced")],
  ),
  addresses: browser(
    "Under App settings, Basic, fill in Privacy policy URL and Terms of Service URL. Set User data deletion to Data deletion callback URL and paste the address under it. Press Save changes at the bottom.",
    DEV,
    `${tap(1, `<span class="igmcp-d-stack">${field("Privacy policy URL", "https://…/privacy")}${field("Terms of Service URL", "https://…/terms")}</span>`, "is-wide")}
${tap(2, field("User data deletion", "Data deletion callback URL ▾"), "is-wide")}${tap(3, `<span class="igmcp-d-field">https://…/meta/data-deletion</span>`, "is-wide")}
<span class="igmcp-d-end">${tap(4, btn("Save changes"))}</span>`,
    [item("Use cases"), item("Publish"), item("App settings"), on("&nbsp; Basic"), item("&nbsp; Advanced")],
  ),
  publish: browser(
    "Press Publish on the left, then the Publish button at the bottom right.",
    DEV,
    `${title("Publish")}${row("Manage messaging and content on Instagram", "›")}<span class="igmcp-d-end">${tap(2, btn("Publish"))}</span>`,
    [item("Use cases"), item("Testing"), tap(1, on("Publish")), item("App settings")],
  ),
  addConnector: browser(
    "On the Plugins page in Claude press Add, then Add custom connector, paste the address and press Add.",
    "claude.ai/plugins",
    `<span class="igmcp-d-line">${title("Plugins")}${tap(1, btn("Add"))}</span>
<span class="igmcp-d-pop">${row("Create a plugin")}${tap(2, row("Add custom connector"))}</span>
${tap(3, field("Address", "https://…/mcp"), "is-wide")}`,
  ),
  logIn: browser(
    "On Meta's page choose your business portfolio, tick your Instagram account and press Next.",
    "facebook.com",
    `${title("Select the business assets to share")}${tap(1, field("Business portfolio", "Your business ▾"), "is-wide")}
${tap(2, row("☑ &nbsp;your_name"))}<span class="igmcp-d-end">${tap(3, btn("Next"))}</span>`,
  ),
  firstPost: phone(
    "On the post page add a photo, check the caption, and press the yellow button.",
    `${tap(1, `<span class="igmcp-d-photo">+<small>Add photos<br>or a video</small></span>`, "is-wide")}
${tap(2, `<span class="igmcp-d-field">First swim of the year 🌊</span>`, "is-wide")}${tap(3, `<span class="igmcp-d-post">Post now</span>`, "is-wide")}`,
  ),
};
