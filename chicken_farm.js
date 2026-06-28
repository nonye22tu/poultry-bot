import TelegramBot from "node-telegram-bot-api";
import fs from "fs";

const BOT_TOKEN = process.env.BOT_TOKEN || "";
const GROQ_API_KEY = process.env.GROQ_API_KEY;

const bot = new TelegramBot(BOT_TOKEN, { polling: true });

const DB_FILE = "farm_data.json";
function loadDB() {
  if (!fs.existsSync(DB_FILE)) return {};
  return JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
}
function saveDB(data) { fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2)); }
function getFarm(chatId) {
  const db = loadDB();
  if (!db[chatId]) { db[chatId] = { flocks: [], eggs: [], deaths: [], chatHistory: [] }; saveDB(db); }
  return db[chatId];
}
function saveFarm(chatId, farm) { const db = loadDB(); db[chatId] = farm; saveDB(db); }

const FEED_G = 120;
const WATER_ML = 300;
const today = () => new Date().toISOString().split("T")[0];

async function askGroq(messages, systemPrompt) {
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model: "llama3-8b-8192",
      max_tokens: 500,
      messages: [
        { role: "system", content: systemPrompt },
        ...messages,
      ],
    }),
  });
  const data = await res.json();
  return data.choices?.[0]?.message?.content || "Sorry, no response.";
}

const mainMenu = {
  reply_markup: {
    keyboard: [
      ["🐔 Flock", "🥚 Eggs"],
      ["🌾 Feed & Water", "💀 Mortality"],
      ["🩺 Health Check", "🤖 AI Adviser"],
      ["📊 Dashboard"],
    ],
    resize_keyboard: true,
  },
};

bot.onText(/\/start/, (msg) => {
  getFarm(msg.chat.id);
  bot.sendMessage(msg.chat.id,
    "🐔 *Welcome to PoultryPro Bot!*\n\nYour FREE chicken farm manager.\n\nChoose from the menu below 👇",
    { parse_mode: "Markdown", ...mainMenu });
});

bot.onText(/📊 Dashboard/, (msg) => {
  const farm = getFarm(msg.chat.id);
  const totalBirds = farm.flocks.reduce((s, f) => s + f.count, 0);
  const todayEggs = farm.eggs.filter(e => e.date === today())
    .reduce((s, e) => ({ col: s.col + e.collected, brk: s.brk + (e.broken || 0) }), { col: 0, brk: 0 });
  const totalDeaths = farm.deaths.reduce((s, d) => s + d.count, 0);
  const layRate = totalBirds > 0 ? ((todayEggs.col / totalBirds) * 100).toFixed(1) : 0;
  bot.sendMessage(msg.chat.id,
    "📊 *Dashboard*\n\n" +
    "🐔 Total Birds: *" + totalBirds + "*\n" +
    "🥚 Eggs Today: *" + todayEggs.col + "* collected\n" +
    "📈 Lay Rate: *" + layRate + "%*\n" +
    "🌾 Feed: *" + ((totalBirds * FEED_G)/1000).toFixed(2) + " kg*\n" +
    "💧 Water: *" + ((totalBirds * WATER_ML)/1000).toFixed(1) + " L*\n" +
    "💀 Deaths: *" + totalDeaths + "*",
    { parse_mode: "Markdown", ...mainMenu });
});

bot.onText(/🐔 Flock/, (msg) => {
  bot.sendMessage(msg.chat.id, "🐔 *Flock Manager*", {
    parse_mode: "Markdown",
    reply_markup: { keyboard: [["➕ Add Flock", "📋 View Flocks"], ["🔙 Main Menu"]], resize_keyboard: true }
  });
});

bot.onText(/➕ Add Flock/, (msg) => {
  bot.sendMessage(msg.chat.id,
    "➕ Format:\n/addflock Name, Count, Breed, Age\n\nExample:\n/addflock Layer A, 50, Rhode Island, 20",
    { parse_mode: "Markdown" });
});

bot.onText(/\/addflock (.+)/, (msg, match) => {
  const parts = match[1].split(",").map(s => s.trim());
  if (parts.length < 2) return bot.sendMessage(msg.chat.id, "❌ Format: /addflock Name, Count, Breed, Age", { parse_mode: "Markdown" });
  const farm = getFarm(msg.chat.id);
  const flock = { id: Date.now(), name: parts[0], count: parseInt(parts[1]) || 0, breed: parts[2] || "", age: parseInt(parts[3]) || null };
  farm.flocks.push(flock);
  saveFarm(msg.chat.id, farm);
  bot.sendMessage(msg.chat.id,
    "✅ *Flock Added!*\n\n🐓 " + flock.name + " — " + flock.count + " birds\n🌾 Feed: " + ((flock.count * FEED_G)/1000).toFixed(2) + " kg/day\n💧 Water: " + ((flock.count * WATER_ML)/1000).toFixed(1) + " L/day",
    { parse_mode: "Markdown", ...mainMenu });
});
bot.onText(/📋 View Flocks/, (msg) => {
  const farm = getFarm(msg.chat.id);
  if (farm.flocks.length === 0) return bot.sendMessage(msg.chat.id, "🐔 No flocks yet.", mainMenu);
  const lines = farm.flocks.map((f, i) =>
    (i+1) + ". *" + f.name + "* — " + f.count + " birds\n   🌾 " + ((f.count*FEED_G)/1000).toFixed(2) + "kg | 💧 " + ((f.count*WATER_ML)/1000).toFixed(1) + "L"
  );
  bot.sendMessage(msg.chat.id, "🐔 *Your Flocks:*\n\n" + lines.join("\n\n"), { parse_mode: "Markdown", ...mainMenu });
});

bot.onText(/🥚 Eggs/, (msg) => {
  const farm = getFarm(msg.chat.id);
  if (farm.flocks.length === 0) return bot.sendMessage(msg.chat.id, "❌ Add a flock first!", mainMenu);
  const list = farm.flocks.map((f, i) => (i+1) + ". " + f.name).join("\n");
  bot.sendMessage(msg.chat.id,
    "🥚 Format:\n/logeggs FlockName, Collected, Broken\n\nFlocks:\n" + list,
    { parse_mode: "Markdown" });
});

bot.onText(/\/logeggs (.+)/, (msg, match) => {
  const parts = match[1].split(",").map(s => s.trim());
  const farm = getFarm(msg.chat.id);
  const flock = farm.flocks.find(f => f.name.toLowerCase() === parts[0].toLowerCase());
  if (!flock) return bot.sendMessage(msg.chat.id, "❌ Flock not found.");
  const collected = parseInt(parts[1]) || 0;
  const broken = parseInt(parts[2]) || 0;
  farm.eggs.push({ id: Date.now(), date: today(), flockName: flock.name, collected, broken });
  saveFarm(msg.chat.id, farm);
  bot.sendMessage(msg.chat.id,
    "✅ *Eggs Logged!*\n\n🥚 Collected: *" + collected + "*\n💔 Broken: *" + broken + "*\n✨ Net: *" + (collected - broken) + "*",
    { parse_mode: "Markdown", ...mainMenu });
});

bot.onText(/🌾 Feed & Water/, (msg) => {
  const farm = getFarm(msg.chat.id);
  const total = farm.flocks.reduce((s, f) => s + f.count, 0);
  if (total === 0) return bot.sendMessage(msg.chat.id, "❌ Add flocks first!", mainMenu);
  const lines = farm.flocks.map(f =>
    "🐓 *" + f.name + "* — 🌾 " + ((f.count*FEED_G)/1000).toFixed(2) + "kg | 💧 " + ((f.count*WATER_ML)/1000).toFixed(1) + "L"
  );
  bot.sendMessage(msg.chat.id,
    "🌾 *Daily Requirements*\n\n" + lines.join("\n") + "\n\n*TOTAL FEED: " + ((total*FEED_G)/1000).toFixed(2) + " kg*\n*TOTAL WATER: " + ((total*WATER_ML)/1000).toFixed(1) + " L*",
    { parse_mode: "Markdown", ...mainMenu });
});

bot.onText(/💀 Mortality/, (msg) => {
  const farm = getFarm(msg.chat.id);
  if (farm.flocks.length === 0) return bot.sendMessage(msg.chat.id, "❌ Add a flock first!", mainMenu);
  const list = farm.flocks.map((f, i) => (i+1) + ". " + f.name + " (" + f.count + " birds)").join("\n");
  bot.sendMessage(msg.chat.id,
    "💀 Format:\n/logdeath FlockName, Count, Reason\n\nFlocks:\n" + list,
    { parse_mode: "Markdown" });
});

bot.onText(/\/logdeath (.+)/, (msg, match) => {
  const parts = match[1].split(",").map(s => s.trim());
  const farm = getFarm(msg.chat.id);
  const flock = farm.flocks.find(f => f.name.toLowerCase() === parts[0].toLowerCase());
  if (!flock) return bot.sendMessage(msg.chat.id, "❌ Flock not found.");
  const count = parseInt(parts[1]) || 1;
  flock.count = Math.max(0, flock.count - count);
  farm.deaths.push({ id: Date.now(), date: today(), flockName: flock.name, count, reason: parts[2] || "Unknown" });
  saveFarm(msg.chat.id, farm);
  bot.sendMessage(msg.chat.id,
    "💀 *Death Logged*\n\n🐓 " + flock.name + "\n☠️ Deaths: *" + count + "*\n🔢 Remaining: *" + flock.count + " birds*",
    { parse_mode: "Markdown", ...mainMenu });
});

bot.onText(/🩺 Health Check/, (msg) => {
  bot.sendMessage(msg.chat.id,
    "🩺 *Daily Checklist*\n\n✅ Fresh water\n✅ Feed full\n✅ Dry litter\n✅ Good air\n✅ No sneezing\n✅ Normal droppings\n✅ Birds active\n✅ No limping\n\n⚠️ *Warning Signs:*\n🔴 Twisting neck = Newcastle\n🔴 Bloody droppings = Coccidiosis\n🔴 Swollen face = Respiratory\n🔴 Leg paralysis = Mareks",
    { parse_mode: "Markdown", ...mainMenu });
});
bot.onText(/🤖 AI Adviser/, (msg) => {
  bot.sendMessage(msg.chat.id,
    "🤖 *AI Adviser*\n\nJust type your question!\n\nExamples:\n• Why is egg production dropping?\n• My chickens are sneezing\n• Best feed for layers?",
    { parse_mode: "Markdown" });
});

const IGNORED = ["🐔","🥚","🌾","💀","🩺","🤖","📊","➕","📋","🔙"];
bot.on("message", async (msg) => {
  if (!msg.text || msg.text.startsWith("/")) return;
  if (IGNORED.some(e => msg.text.startsWith(e))) return;
  const farm = getFarm(msg.chat.id);
  const totalBirds = farm.flocks.reduce((s, f) => s + f.count, 0);
  await bot.sendChatAction(msg.chat.id, "typing");
  const systemPrompt = "You are an expert poultry farming adviser. Be concise (3-5 sentences). Farm: " + totalBirds + " birds.";
  try {
    const reply = await askGroq([...farm.chatHistory.slice(-6), { role: "user", content: msg.text }], systemPrompt);
    farm.chatHistory.push({ role: "user", content: msg.text }, { role: "assistant", content: reply });
    if (farm.chatHistory.length > 20) farm.chatHistory = farm.chatHistory.slice(-20);
    saveFarm(msg.chat.id, farm);
    bot.sendMessage(msg.chat.id, "🤖 " + reply, mainMenu);
  } catch(e) {
    bot.sendMessage(msg.chat.id, "⚠️ AI unavailable. Try again.", mainMenu);
  }
});

bot.onText(/🔙 Main Menu/, (msg) => bot.sendMessage(msg.chat.id, "🏠 Main Menu", mainMenu));

console.log("🐔 PoultryPro Bot is running!");
bot.on("polling_error", (error) => console.error("Polling error:", error));
bot.on("webhook_error", (error) => console.error("Webhook error:", error));