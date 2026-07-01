import { NextRequest, NextResponse } from "next/server";
import { verifySession } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";

export async function GET(req: NextRequest) {
  if (!(await verifySession())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(req.url);
  const page = parseInt(url.searchParams.get("page") || "1");
  const limit = Math.min(parseInt(url.searchParams.get("limit") || "20"), 50);
  const type = url.searchParams.get("type") as "EXPENSE" | "INCOME" | null;
  const monthParam = url.searchParams.get("month");
  const yearParam = url.searchParams.get("year");

  const now = new Date();
  const month = monthParam ? parseInt(monthParam) : now.getMonth() + 1;
  const year = yearParam ? parseInt(yearParam) : now.getFullYear();

  const startOfMonth = new Date(year, month - 1, 1);
  const endOfMonth = new Date(year, month, 0, 23, 59, 59);

  const where: Record<string, unknown> = {
    occurredAt: { gte: startOfMonth, lte: endOfMonth },
  };
  if (type) where.type = type;

  const [transactions, total] = await Promise.all([
    prisma.transaction.findMany({
      where,
      include: { category: true, user: true },
      orderBy: { occurredAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.transaction.count({ where }),
  ]);

  return NextResponse.json({
    transactions: transactions.map((t) => ({
      id: t.id,
      type: t.type,
      amount: Number(t.amount),
      category: t.category
        ? { name: t.category.name, emoji: t.category.emoji }
        : null,
      description: t.description,
      paymentMethod: t.paymentMethod,
      occurredAt: t.occurredAt.toISOString(),
      user: t.user?.name || "Desconhecido",
    })),
    total,
    page,
    totalPages: Math.ceil(total / limit),
  });
}
