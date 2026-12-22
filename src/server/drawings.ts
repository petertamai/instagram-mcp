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
  createApp:
    browser("On the My Apps page press Create App.", DEV, `<span class="igmcp-d-line">${title("My Apps")}${tap(1, btn("Create App"))}</span>${grey("l", "m")}`) +
    browser(
      "In the list of use cases tick Manage messaging and content on Instagram, choose your business portfolio, then press Next.",
      DEV,
      `${title("Use cases")}${row("○ &nbsp;Something else")}${tap(2, row("● &nbsp;Manage messaging &amp; content on Instagram"))}
${tap(3, field("Business portfolio", "Your business ▾"), "is-wide")}<span class="igmcp-d-end">${tap(4, btn("Next"))}</span>`,
    ),
  openSetup: browser(
    "Press Use cases on the left, then Customize next to Manage messaging and content on Instagram, then the tab API setup with Unified login.",
    DEV,
    `${row("Manage messaging &amp; content on Instagram", tap(2, btn("Customize")))}
<span class="igmcp-d-tabs"><span>Permissions</span>${tap(3, "<strong>API setup with Unified login</strong>")}</span>${grey("l", "m")}`,
    [item("Dashboard"), item("Required actions"), tap(1, on("Use cases")), item("Testing"), item("Publish")],
  ),
  configuration: browser(
    "Press Create new configuration, then Edit permissions, tick instagram_manage_insights, and press Use this configuration.",
    DEV,
    `<span>${tap(1, btn("Create new configuration"))}</span><span>${tap(2, btn("Edit permissions"))}</span>
${row("☑ &nbsp;instagram_basic")}${row("☑ &nbsp;instagram_manage_comments")}${tap(3, row("☑ &nbsp;<strong>instagram_manage_insights</strong>"))}
<span class="igmcp-d-end">${tap(4, btn("Use this configuration"))}</span>`,
  ),
  redirect: browser(
    "Paste the address into the Redirect URL box and press Save next to it.",
    DEV,
    `${title("API setup with Unified login")}${tap(1, field("Redirect URL", "https://…/auth/instagram/callback"), "is-wide")}<span class="igmcp-d-end">${tap(2, btn("Save"))}</span>`,
  ),
  loginUrl: browser(
    "On the same tab, copy the whole Login URL.",
    DEV,
    `${title("API setup with Unified login")}${field("Login URL", "https://www.facebook.com/dialog/oauth?…", tap(1, btn("Copy")))}`,
  ),
  appSecret: browser(
    "Press App settings on the left, then Basic, then Show next to App secret.",
    DEV,
    `${field("App ID", "1234567890")}${field("App secret", "●●●●●●●●", tap(3, btn("Show")))}`,
    [item("Use cases"), item("Publish"), tap(1, item("App settings")), tap(2, on("&nbsp; Basic")), item("&nbsp; Advanced")],
  ),
  publish: browser(
    "Fill in the three addresses under App settings, Basic. Then press Publish on the left.",
    DEV,
    `${tap(1, `<span class="igmcp-d-stack">${field("Privacy policy URL", "https://…/privacy")}${field("Terms of Service URL", "https://…/terms")}${field("Data deletion", "https://…/meta/data-deletion")}</span>`, "is-wide")}`,
    [item("Use cases"), item("Testing"), tap(2, on("Publish")), item("App settings")],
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
