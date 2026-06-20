import "dotenv/config";

const token = process.env.TELEGRAM_BOT_TOKEN;
const appUrl = process.env.APP_URL;
const secret = process.env.TELEGRAM_WEBHOOK_SECRET;

if (!token || !appUrl || !secret) {
  console.error("Faltam variáveis: TELEGRAM_BOT_TOKEN, APP_URL, TELEGRAM_WEBHOOK_SECRET");
  process.exit(1);
}

const webhookUrl = `${appUrl}/api/telegram/webhook`;

async function setWebhook() {
  const res = await fetch(
    `https://api.telegram.org/bot${token}/setWebhook`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: webhookUrl,
        secret_token: secret,
      }),
    }
  );

  const data = await res.json();
  console.log("Webhook configurado:", data);
  console.log("URL:", webhookUrl);
}

setWebhook();
