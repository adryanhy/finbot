import { cookies } from "next/headers";
import { createHash } from "crypto";
import { prisma } from "./db/prisma";

const SESSION_COOKIE = "finbot_session";

export function hashPassword(password: string): string {
  return createHash("sha256").update(password).digest("hex");
}

export async function verifySession(): Promise<string | null> {
  const cookieStore = await cookies();
  const session = cookieStore.get(SESSION_COOKIE);
  if (!session?.value) return null;

  const sep = session.value.indexOf(":");
  if (sep === -1) return null;

  const userId = session.value.slice(0, sep);
  const hash = session.value.slice(sep + 1);

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { dashboardPasswordHash: true },
  });

  if (!user?.dashboardPasswordHash || user.dashboardPasswordHash !== hash) {
    return null;
  }

  return userId;
}
