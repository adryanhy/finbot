import { NextResponse } from "next/server";
import { verifySession } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";

export async function GET() {
  const userId = await verifySession();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const now = new Date();

  const [installments, recurrings] = await Promise.all([
    prisma.installment.findMany({
      where: { userId },
      include: {
        category: true,
        transactions: {
          select: { occurredAt: true, amount: true },
          orderBy: { occurredAt: "asc" },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.recurringTransaction.findMany({
      where: { userId, active: true },
      include: { category: true },
      orderBy: { dayOfMonth: "asc" },
    }),
  ]);

  const activeInstallments = installments
    .map((inst) => {
      const paidCount = inst.transactions.filter(
        (t) => t.occurredAt <= now
      ).length;
      const lastDate =
        inst.transactions[inst.transactions.length - 1]?.occurredAt || null;
      return {
        id: inst.id,
        description: inst.description,
        category: inst.category
          ? { name: inst.category.name, emoji: inst.category.emoji }
          : null,
        totalAmount: Number(inst.totalAmount),
        amountPerInstallment:
          inst.count > 0 ? Number(inst.totalAmount) / inst.count : 0,
        count: inst.count,
        paidCount,
        remaining: Number(inst.totalAmount) * (1 - paidCount / inst.count),
        lastDate: lastDate ? lastDate.toISOString() : null,
        finished: paidCount >= inst.count,
      };
    })
    .filter((i) => !i.finished);

  const activeRecurrings = recurrings.map((r) => ({
    id: r.id,
    type: r.type,
    amount: Number(r.amount),
    category: r.category
      ? { name: r.category.name, emoji: r.category.emoji }
      : null,
    description: r.description,
    dayOfMonth: r.dayOfMonth,
  }));

  const monthlyCommitted =
    activeInstallments.reduce((sum, i) => sum + i.amountPerInstallment, 0) +
    activeRecurrings
      .filter((r) => r.type === "EXPENSE")
      .reduce((sum, r) => sum + r.amount, 0);

  return NextResponse.json({
    installments: activeInstallments,
    recurrings: activeRecurrings,
    monthlyCommitted,
  });
}
