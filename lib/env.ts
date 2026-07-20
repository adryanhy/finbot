import { z } from "zod/v4";

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  TELEGRAM_BOT_TOKEN: z.string().min(1),
  TELEGRAM_WEBHOOK_SECRET: z.string().min(1),
  ANTHROPIC_API_KEY: z.string().min(1),
  ALLOWED_TELEGRAM_IDS: z.string().min(1),
  DASHBOARD_PASSWORD: z.string().optional(),
  APP_URL: z.string().optional(),
});

export const env = envSchema.parse(process.env);

export function getAllowedTelegramIds(): string[] {
  return env.ALLOWED_TELEGRAM_IDS.split(",").map((id) => id.trim());
}
