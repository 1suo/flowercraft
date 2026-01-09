import { Bot, webhookCallback } from "grammy";

const token = process.env.BOT_TOKEN;
if (!token) throw new Error("BOT_TOKEN is unset");

const bot = new Bot(token);

bot.command("start", (ctx) => {
  return ctx.reply("Welcome to FlowerCraft! 🌸\n\nBreed unique flowers, trade DNA, and climb the leaderboard.", {
    reply_markup: {
      inline_keyboard: [
        [
          {
            text: "Play Now",
            web_app: { url: "https://flowercraft.vercel.app" },
          },
        ],
      ],
    },
  });
});

export default webhookCallback(bot, "next-js");
