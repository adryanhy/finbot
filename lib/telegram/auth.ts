import { getAllowedTelegramIds } from "../env";

export function isAllowedUser(telegramId: string | number): boolean {
  const allowed = getAllowedTelegramIds();
  return allowed.includes(String(telegramId));
}
