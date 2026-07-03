import { NextRequest, NextResponse } from "next/server";
import { Telegraf } from "telegraf";
import { prisma } from "@/lib/db/prisma";
import { postRecurringOccurrence } from "@/lib/ai/router";

export const maxDuration = 60;

function formatCurrency(value: number): string {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export async function GET(req: NextRequest) {
  const auth = req.headers.get("authorization");
  if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const today = now.getDate();

  const due = await prisma.recurringTransaction.findMany({
    where: { active: true, dayOfMonth: { lte: today } },
    include: { category: true, user: true },
  });

  const telegram = new Telegraf(process.env.TELEGRAM_BOT_TOKEN!).telegram;
  const posted: string[] = [];

  for (const rec of due) {
    const created = await postRecurringOccurrence(rec.id, year, month);
    if (!created) continue;

    posted.push(rec.id);

    if (rec.user?.telegramId) {
      const icon = rec.type === "EXPENSE" ? "💸" : "💰";
      const emoji = rec.category?.emoji || "";
      try {
        await telegram.sendMessage(
          rec.user.telegramId,
          `🔁 Lançamento recorrente registrado:\n${icon} ${formatCurrency(Number(rec.amount))} — ${emoji} ${rec.category?.name || "Sem categoria"}${rec.description ? ` — ${rec.description}` : ""}`
        );
      } catch (err) {
        console.error("Falha ao notificar via Telegram:", err);
      }
    }
  }

  return NextResponse.json({
    ok: true,
    checked: due.length,
    posted: posted.length,
  });
}
