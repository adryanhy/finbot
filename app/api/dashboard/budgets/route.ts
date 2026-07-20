import { NextResponse } from "next/server";
import { verifySession } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";

export async function GET() {
  const userId = await verifySession();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const now = new Date();
  const month = now.getMonth() + 1;
  const year = now.getFullYear();
  const startOfMonth = new Date(year, month - 1, 1);
  const endOfMonth = new Date(year, month, 0, 23, 59, 59);

  const budgets = await prisma.budget.findMany({
    where: { userId, month, year },
    include: { category: true },
  });

  const result = await Promise.all(
    budgets.map(async (b) => {
      const spent = await prisma.transaction.aggregate({
        where: {
          userId,
          categoryId: b.categoryId,
          type: "EXPENSE",
          occurredAt: { gte: startOfMonth, lte: endOfMonth },
        },
        _sum: { amount: true },
      });

      return {
        id: b.id,
        category: b.category
          ? { name: b.category.name, emoji: b.category.emoji }
          : null,
        limit: Number(b.amount),
        spent: Number(spent._sum.amount || 0),
        percentage: Math.round(
          (Number(spent._sum.amount || 0) / Number(b.amount)) * 100
        ),
      };
    })
  );

  return NextResponse.json({ budgets: result, month, year });
}
