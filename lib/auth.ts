import { cookies } from "next/headers";
import { createHash } from "crypto";

const SESSION_COOKIE = "finbot_session";

function hashPassword(password: string): string {
  return createHash("sha256").update(password).digest("hex");
}

export async function verifySession(): Promise<boolean> {
  const cookieStore = await cookies();
  const session = cookieStore.get(SESSION_COOKIE);
  if (!session) return false;

  const expected = hashPassword(process.env.DASHBOARD_PASSWORD!);
  return session.value === expected;
}

export function getSessionToken(): string {
  return hashPassword(process.env.DASHBOARD_PASSWORD!);
}
