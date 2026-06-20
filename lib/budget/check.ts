import { prisma } from "../db/prisma";

export async function checkBudget(
  userId: string,
  categoryId: string,
  date: Date
): Promise<string | null> {
  const month = date.getMonth() + 1;
  const year = date.getFullYear();

  const budget = await prisma.budget.findUnique({
    where: {
      userId_categoryId_month_year: {
        userId,
        categoryId,
        month,
        year,
      },
    },
    include: { category: true },
  });

  if (!budget) return null;

  const startOfMonth = new Date(year, month - 1, 1);
  const endOfMonth = new Date(year, month, 0, 23, 59, 59);

  const result = await prisma.transaction.aggregate({
    where: {
      userId,
      categoryId,
      type: "EXPENSE",
      occurredAt: { gte: startOfMonth, lte: endOfMonth },
    },
    _sum: { amount: true },
  });

  const spent = Number(result._sum.amount || 0);
  const limit = Number(budget.amount);
  const percentage = (spent / limit) * 100;

  const categoryName = budget.category?.name || "esta categoria";

  if (percentage >= 100) {
    return `🚨 Orçamento de ${categoryName} estourado (${formatCurrency(spent)} / ${formatCurrency(limit)})`;
  }

  if (percentage >= 80) {
    return `⚠️ Você já usou ${Math.round(percentage)}% do orçamento de ${categoryName}`;
  }

  return null;
}

function formatCurrency(value: number): string {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
