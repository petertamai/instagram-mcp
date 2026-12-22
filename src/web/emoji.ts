// instagram-mcp/src/web/emoji.ts
// The first tab opens at once. The full list with its search words is fetched the first time somebody wants an emoji.
export type Emoji = { char: string; words: string };
export type EmojiGroup = { name: string; tab: string; items: Emoji[] };

const TABS: Record<string, string> = {
  Faces: "😊", "Hands and people": "👍", Hearts: "❤️", "Animals and nature": "🐶", Food: "🍕", "Places and travel": "✈️",
  Fun: "⚽", Things: "💡", Signs: "✅", Flags: "🏁",
};
const POPULAR = "😀 😂 🥰 😍 😊 😎 🤩 🥳 😉 🤗 🤔 😭 😱 😴 🤯 ❤️ 🧡 💛 💚 💙 💜 🔥 ✨ 🎉 🙌 👏 🙏 💪 👍 👋 🤝 👀 👇 👉 ✅ ❌ ⭐ 🌟 💯 📍 📸 🎥 🎬 🎵 🌈 ☀️ 🌙 🌸 🌴 🌊 🐶 🐱 ☕ 🍕 🍰 🎂 🍷 ✈️ 🚗 🏠 🎁 🛍️ 💰 📣 📅 ⏰ 🔗 💡 🚀 🏆";
export const popular: EmojiGroup = { name: "Popular", tab: "⭐", items: POPULAR.split(" ").map((char) => ({ char, words: "" })) };

let all: Promise<EmojiGroup[]> | undefined;
export function loadEmoji(url: string): Promise<EmojiGroup[]> {
  all ??= fetch(url)
    .then((res) => (res.ok ? res.text() : Promise.reject(new Error("emoji"))))
    .then((text) => {
      const groups: EmojiGroup[] = [];
      for (const line of text.split("\n")) {
        if (!line || line.startsWith("//")) continue;
        // "#️⃣" is an emoji too, so a group line is "#" followed by a capital letter.
        if (/^#[A-Z]/.test(line)) groups.push({ name: line.slice(1), tab: TABS[line.slice(1)] ?? "•", items: [] });
        else groups.at(-1)?.items.push({ char: line.slice(0, line.indexOf(" ")), words: line.slice(line.indexOf(" ") + 1) });
      }
      return groups;
    })
    .catch((err: unknown) => {
      all = undefined;
      throw err;
    });
  return all;
}

/** Every typed word has to begin a word of the emoji. The best match is the one whose name starts that way. */
export function findEmoji(groups: EmojiGroup[], typed: string): Emoji[] {
  const wanted = typed.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (!wanted.length) return [];
  const often = new Set(popular.items.map((item) => item.char));
  const found: Array<{ item: Emoji; score: number }> = [];
  for (const item of groups.flatMap((group) => group.items)) {
    const words = item.words.split(" ");
    let score = often.has(item.char) ? -4 : 0;
    const fits = wanted.every((want) => {
      const at = words.findIndex((word) => word.startsWith(want));
      if (at < 0) return false;
      score += Math.min(at, 6) + (words.includes(want) ? 0 : 5);
      return true;
    });
    if (fits) found.push({ item, score });
  }
  return found.sort((a, b) => a.score - b.score).slice(0, 160).map((entry) => entry.item);
}
