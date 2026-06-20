import "dotenv/config";
import { createBot } from "../lib/telegram/bot";

const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token) {
  console.error("TELEGRAM_BOT_TOKEN não definido no .env");
  process.exit(1);
}

const bot = createBot(token);

bot.launch().then(() => {
  console.log("Bot rodando em modo polling...");
});

process.once("SIGINT", () => bot.stop("SIGINT"));
process.once("SIGTERM", () => bot.stop("SIGTERM"));
