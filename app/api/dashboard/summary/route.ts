import { NextRequest, NextResponse } from "next/server";
import { verifySession } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";

export async function GET(req: NextRequest) {
  const userId = await verifySession();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(req.url);
  const monthParam = url.searchParams.get("month");
  const yearParam = url.searchParams.get("year");

  const now = new Date();
  const month = monthParam ? parseInt(monthParam) : now.getMonth() + 1;
  const year = yearParam ? parseInt(yearParam) : now.getFullYear();

  const startOfMonth = new Date(year, month - 1, 1);
  const endOfMonth = new Date(year, month, 0, 23, 59, 59);

  const prevStart = new Date(year, month - 2, 1);
  const prevEnd = new Date(year, month - 1, 0, 23, 59, 59);

  const [expenses, income, prevExpenses, prevIncome, byCategory, dailyTotals] =
    await Promise.all([
      prisma.transaction.aggregate({
        where: {
          userId,
          type: "EXPENSE",
          occurredAt: { gte: startOfMonth, lte: endOfMonth },
        },
        _sum: { amount: true },
        _count: true,
      }),
      prisma.transaction.aggregate({
        where: {
          userId,
          type: "INCOME",
          occurredAt: { gte: startOfMonth, lte: endOfMonth },
        },
        _sum: { amount: true },
        _count: true,
      }),
      prisma.transaction.aggregate({
        where: {
          userId,
          type: "EXPENSE",
          occurredAt: { gte: prevStart, lte: prevEnd },
        },
        _sum: { amount: true },
      }),
      prisma.transaction.aggregate({
        where: {
          userId,
          type: "INCOME",
          occurredAt: { gte: prevStart, lte: prevEnd },
        },
        _sum: { amount: true },
      }),
      prisma.transaction.groupBy({
        by: ["categoryId"],
        where: {
          userId,
          type: "EXPENSE",
          occurredAt: { gte: startOfMonth, lte: endOfMonth },
        },
        _sum: { amount: true },
        orderBy: { _sum: { amount: "desc" } },
      }),
      prisma.transaction.groupBy({
        by: ["occurredAt"],
        where: {
          userId,
          occurredAt: { gte: startOfMonth, lte: endOfMonth },
        },
        _sum: { amount: true },
        orderBy: { occurredAt: "asc" },
      }),
    ]);

  const categoryIds = byCategory
    .map((c) => c.categoryId)
    .filter(Boolean) as string[];
  const categories = await prisma.category.findMany({
    where: { id: { in: categoryIds } },
  });
  const categoryMap = new Map(categories.map((c) => [c.id, c]));

  const categoryBreakdown = byCategory.map((c) => {
    const cat = c.categoryId ? categoryMap.get(c.categoryId) : null;
    return {
      name: cat?.name || "Sem categoria",
      emoji: cat?.emoji || "",
      amount: Number(c._sum.amount || 0),
    };
  });

  const dailyMap = new Map<string, { expense: number; income: number }>();
  const daysInMonth = new Date(year, month, 0).getDate();
  for (let d = 1; d <= daysInMonth; d++) {
    const key = String(d).padStart(2, "0");
    dailyMap.set(key, { expense: 0, income: 0 });
  }

  const allTransactions = await prisma.transaction.findMany({
    where: { userId, occurredAt: { gte: startOfMonth, lte: endOfMonth } },
    select: { type: true, amount: true, occurredAt: true },
  });

  for (const tx of allTransactions) {
    const day = String(tx.occurredAt.getDate()).padStart(2, "0");
    const entry = dailyMap.get(day)!;
    if (tx.type === "EXPENSE") {
      entry.expense += Number(tx.amount);
    } else {
      entry.income += Number(tx.amount);
    }
  }

  const daily = Array.from(dailyMap.entries()).map(([day, vals]) => ({
    day,
    ...vals,
  }));

  const totalExpenses = Number(expenses._sum.amount || 0);
  const totalIncome = Number(income._sum.amount || 0);
  const prevTotalExpenses = Number(prevExpenses._sum.amount || 0);
  const prevTotalIncome = Number(prevIncome._sum.amount || 0);

  return NextResponse.json({
    month,
    year,
    totalExpenses,
    totalIncome,
    balance: totalIncome - totalExpenses,
    transactionCount: expenses._count + income._count,
    prevTotalExpenses,
    prevTotalIncome,
    categoryBreakdown,
    daily,
  });
}
