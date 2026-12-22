// instagram-mcp/src/web/emoji.ts
// Emoji people actually use in captions, grouped the way they look for them.
export const EMOJI: Array<{ name: string; tab: string; items: string[] }> = [
  { name: "Popular", tab: "⭐", items: [..."😀 😂 🥰 😍 😊 😎 🤩 🥳 ❤️ 🔥 ✨ 🎉 🙌 👏 🙏 💪 👇 👉 ✅ ⭐ 💯 📍 📸 🎥 🌟 💛 🌈 ☀️ 🌸 🎁 🚀 💡".split(" ")] },
  { name: "Faces", tab: "😊", items: [..."😀 😃 😄 😁 😆 😅 🤣 😂 🙂 😉 😊 😇 🥰 😍 🤩 😘 😋 😜 🤪 🤗 🤭 🤔 😏 😌 😴 😎 🥳 🤓 😮 😲 🥺 😢 😭 😤 😡 🤯 😱 🥶 🥵 👻 🤖 💩".split(" ")] },
  { name: "Hands and people", tab: "👍", items: [..."👍 👎 👋 🤚 ✋ 👌 🤌 ✌️ 🤞 🫶 🤟 🤘 👈 👉 👆 👇 ☝️ 👊 ✊ 👏 🙌 👐 🤝 🙏 ✍️ 💅 💪 👀 👂 🧠 👶 👧 👦 👩 👨 👵 👴 👪 💃 🕺 🏃 🚶 🧘".split(" ")] },
  { name: "Hearts", tab: "❤️", items: [..."❤️ 🧡 💛 💚 💙 💜 🤎 🖤 🤍 🩷 🩵 💔 ❤️‍🔥 💕 💞 💓 💗 💖 💘 💝 💌 💋 💍 💐".split(" ")] },
  { name: "Nature", tab: "🌿", items: [..."🐶 🐱 🐭 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🐔 🐧 🐦 🦋 🐝 🐢 🐬 🐳 🐠 🐘 🌸 🌹 🌻 🌷 🌺 🌿 🍀 🍁 🌳 🌴 🌵 🌊 🌙 ☀️ ⛅ 🌧️ ⛈️ ❄️ 🌈 ⚡".split(" ")] },
  { name: "Food", tab: "🍕", items: [..."🍏 🍎 🍊 🍋 🍌 🍉 🍇 🍓 🍒 🍑 🥭 🍍 🥑 🥕 🌽 🌶️ 🍞 🥐 🧀 🥚 🍳 🥓 🍔 🍟 🍕 🌮 🥗 🍝 🍜 🍣 🍚 🍦 🍩 🍪 🎂 🍰 🍫 ☕ 🍵 🥤 🍺 🍷 🥂".split(" ")] },
  { name: "Places and fun", tab: "✈️", items: [..."✈️ 🚗 🚕 🚌 🚲 🏍️ 🚆 🚢 ⛵ 🗺️ 🏖️ 🏝️ 🏔️ ⛺ 🏠 🏡 🏙️ 🌆 🌅 🌉 🎡 ⚽ 🏀 🏈 🎾 🏐 🏆 🥇 🎮 🎨 🎬 🎤 🎧 🎵 🎶 🎸 🎹 🎄 🎃 🎈 🎉 🎁".split(" ")] },
  { name: "Things and signs", tab: "💡", items: [..."💡 📱 💻 ⌚ 📷 📸 🎥 📺 📚 📖 ✏️ 📝 📅 ⏰ ⏳ 💰 💵 💳 🛒 🛍️ 👗 👟 👑 💎 🔑 🔔 📣 📌 📍 🔗 ✅ ❌ ❗ ❓ ➡️ ⬇️ ⬆️ 🔴 🟢 🔵 🟡 💯 🆕 🆓 1️⃣ 2️⃣ 3️⃣ 4️⃣ 5️⃣".split(" ")] },
];
