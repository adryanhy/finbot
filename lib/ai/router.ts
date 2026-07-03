import { type ParsedMessage } from "./parse";
import { prisma } from "../db/prisma";
import { checkBudget } from "../budget/check";
import { Prisma } from "@prisma/client";

function formatCurrency(value: number | Prisma.Decimal): string {
  const num = typeof value === "number" ? value : Number(value);
  return num.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export interface RouterResult {
  text: string;
  transactionId?: string;
}

export async function handleIntent(
  parsed: ParsedMessage,
  userId: string,
  telegramMessageId: string,
  rawMessage: string
): Promise<RouterResult> {
  if (parsed.clarificationNeeded && parsed.confidence < 0.5) {
    return { text: parsed.clarificationNeeded };
  }

  switch (parsed.intent) {
    case "registrar_gasto":
    case "registrar_receita":
      return handleRegister(parsed, userId, telegramMessageId, rawMessage);
    case "registrar_recorrencia":
      return handleRecurring(parsed, userId, rawMessage);
    case "consultar":
      return handleQuery(parsed, userId);
    case "editar":
      return handleEdit(parsed, userId);
    case "excluir":
      return handleDelete(userId);
    case "definir_orcamento":
      return handleBudget(parsed, userId);
    case "ajuda":
      return {
        text: `Sou seu assistente financeiro! Exemplos de uso:

- "gastei 200 no restaurante"
- "recebi salário 5000"
- "200 no mercado e 50 no uber"
- "celular em 10x de 250" (parcelado)
- "aluguel 1200 todo dia 5" (recorrente)
- "quanto gastei esse mês?"
- "muda pra 250" (edita a última)
- "apaga a última"
- "orçamento alimentação 800"

Comandos:
/resumo - Saldo e gastos do mês
/mes - Detalhamento do mês
/ultimas - Últimas transações
/recorrentes - Recorrências ativas
/orcamento - Progresso do orçamento
/ajuda - Esta mensagem`,
      };
    default:
      return {
        text: 'Não entendi sua mensagem. Tente algo como "gastei 50 no almoço" ou digite /ajuda para ver exemplos.',
      };
  }
}

async function handleRegister(
  parsed: ParsedMessage,
  userId: string,
  telegramMessageId: string,
  rawMessage: string
): Promise<RouterResult> {
  if (!parsed.transactions || parsed.transactions.length === 0) {
    return {
      text: parsed.clarificationNeeded || "Qual o valor da transação?",
    };
  }

  const results: string[] = [];
  let lastTransactionId: string | undefined;

  for (let i = 0; i < parsed.transactions.length; i++) {
    const tx = parsed.transactions[i];
    const type = parsed.intent === "registrar_receita" ? "INCOME" : "EXPENSE";

    const category = await prisma.category.findFirst({
      where: {
        name: { equals: tx.category, mode: "insensitive" },
        type: type === "EXPENSE" ? "EXPENSE" : "INCOME",
      },
    });

    const fallbackCategory = await prisma.category.findFirst({
      where: {
        name: type === "EXPENSE" ? "Outros" : "Outros Receita",
      },
    });

    const finalCategory = category || fallbackCategory;

    const msgId =
      parsed.transactions.length > 1
        ? `${telegramMessageId}_${i}`
        : telegramMessageId;

    const existing = await prisma.transaction.findUnique({
      where: { telegramMessageId: msgId },
    });

    if (existing) {
      results.push(`(transação já registrada)`);
      continue;
    }

    const occurredAt = tx.occurredAt ? new Date(tx.occurredAt) : new Date();

    if (tx.installments && tx.installments >= 2 && type === "EXPENSE") {
      const line = await createInstallmentPlan({
        userId,
        amountPerInstallment: tx.amount,
        count: tx.installments,
        categoryId: finalCategory?.id,
        categoryLabel: `${finalCategory?.emoji || ""} ${finalCategory?.name || "Sem categoria"}`.trim(),
        description: tx.description,
        paymentMethod: tx.paymentMethod,
        rawMessage,
        baseMsgId: msgId,
        firstDate: occurredAt,
        paidInstallments: tx.paidInstallments,
      });
      results.push(line);
      continue;
    }

    const transaction = await prisma.transaction.create({
      data: {
        userId,
        type,
        amount: new Prisma.Decimal(tx.amount),
        categoryId: finalCategory?.id,
        description: tx.description,
        paymentMethod: tx.paymentMethod,
        rawMessage,
        telegramMessageId: msgId,
        occurredAt,
      },
      include: { category: true },
    });

    lastTransactionId = transaction.id;

    const emoji = transaction.category?.emoji || "";
    const categoryName = transaction.category?.name || "Sem categoria";
    const icon = type === "EXPENSE" ? "💸" : "💰";

    let line = `${icon} ${formatCurrency(tx.amount)} — ${emoji} ${categoryName}`;
    if (tx.description) line += ` — ${tx.description}`;

    if (type === "EXPENSE" && transaction.categoryId) {
      const budgetAlert = await checkBudget(
        userId,
        transaction.categoryId,
        occurredAt
      );
      if (budgetAlert) line += `\n${budgetAlert}`;
    }

    results.push(line);
  }

  const header = results.length > 1 ? "Registrado:\n" : "";
  return {
    text: `${header}${results.join("\n")}`,
    transactionId: lastTransactionId,
  };
}

function addMonthsClamped(date: Date, months: number): Date {
  const result = new Date(date);
  const day = result.getDate();
  result.setDate(1);
  result.setMonth(result.getMonth() + months);
  const lastDay = new Date(
    result.getFullYear(),
    result.getMonth() + 1,
    0
  ).getDate();
  result.setDate(Math.min(day, lastDay));
  return result;
}

async function createInstallmentPlan(input: {
  userId: string;
  amountPerInstallment: number;
  count: number;
  categoryId?: string;
  categoryLabel: string;
  description?: string;
  paymentMethod?: string;
  rawMessage: string;
  baseMsgId: string;
  firstDate: Date;
  paidInstallments?: number;
}): Promise<string> {
  const total = input.amountPerInstallment * input.count;

  const existing = await prisma.transaction.findUnique({
    where: { telegramMessageId: `${input.baseMsgId}_p1` },
  });
  if (existing) return "(parcelamento já registrado)";

  // Parcelas já pagas: desloca o início para trás, de modo que a parcela
  // K caia no mês atual (paga) e a K+1 no mês seguinte.
  const paid = Math.min(
    Math.max(input.paidInstallments || 0, 0),
    input.count - 1
  );
  const firstDate =
    paid >= 1 ? addMonthsClamped(input.firstDate, -(paid - 1)) : input.firstDate;

  const installment = await prisma.installment.create({
    data: {
      userId: input.userId,
      description: input.description || "Compra parcelada",
      totalAmount: new Prisma.Decimal(total),
      count: input.count,
      categoryId: input.categoryId,
      firstDate,
    },
  });

  await prisma.transaction.createMany({
    data: Array.from({ length: input.count }, (_, i) => ({
      userId: input.userId,
      type: "EXPENSE" as const,
      amount: new Prisma.Decimal(input.amountPerInstallment),
      categoryId: input.categoryId,
      description: `${input.description || "Parcela"} (${i + 1}/${input.count})`,
      paymentMethod: input.paymentMethod,
      rawMessage: input.rawMessage,
      telegramMessageId: `${input.baseMsgId}_p${i + 1}`,
      occurredAt: addMonthsClamped(firstDate, i),
      installmentId: installment.id,
      installmentNumber: i + 1,
    })),
  });

  const lastDate = addMonthsClamped(firstDate, input.count - 1);
  let text = `💳 ${formatCurrency(input.amountPerInstallment)} × ${input.count} — ${input.categoryLabel}${input.description ? ` — ${input.description}` : ""}\nTotal: ${formatCurrency(total)} | Última parcela: ${lastDate.toLocaleDateString("pt-BR", { month: "2-digit", year: "numeric" })}`;
  if (paid >= 1) {
    text += `\n${paid} parcela${paid > 1 ? "s" : ""} já paga${paid > 1 ? "s" : ""} | Restante: ${formatCurrency(input.amountPerInstallment * (input.count - paid))}`;
  }
  return text;
}

async function handleRecurring(
  parsed: ParsedMessage,
  userId: string,
  rawMessage: string
): Promise<RouterResult> {
  if (!parsed.recurring) {
    return {
      text: 'Diga o valor, a categoria e o dia. Ex: "aluguel 1200 todo dia 5"',
    };
  }

  const rec = parsed.recurring;

  const category = await prisma.category.findFirst({
    where: {
      name: { equals: rec.category, mode: "insensitive" },
      type: rec.type,
    },
  });

  const fallback = await prisma.category.findFirst({
    where: { name: rec.type === "EXPENSE" ? "Outros" : "Outros Receita" },
  });

  const finalCategory = category || fallback;

  const recurring = await prisma.recurringTransaction.create({
    data: {
      userId,
      type: rec.type,
      amount: new Prisma.Decimal(rec.amount),
      categoryId: finalCategory?.id,
      description: rec.description,
      dayOfMonth: rec.dayOfMonth,
    },
  });

  const icon = rec.type === "EXPENSE" ? "💸" : "💰";
  const emoji = finalCategory?.emoji || "";
  let text = `🔁 Recorrência criada:\n${icon} ${formatCurrency(rec.amount)} — ${emoji} ${finalCategory?.name || "Sem categoria"}${rec.description ? ` — ${rec.description}` : ""} — todo dia ${rec.dayOfMonth}`;

  // Se o dia já passou (ou é hoje) neste mês, lança a ocorrência imediatamente
  const now = new Date();
  if (rec.dayOfMonth <= now.getDate()) {
    const posted = await postRecurringOccurrence(
      recurring.id,
      now.getFullYear(),
      now.getMonth() + 1
    );
    if (posted) {
      text += `\n\n✅ Lançamento deste mês registrado (dia ${rec.dayOfMonth}).`;
    }
  } else {
    text += `\n\nPróximo lançamento: dia ${rec.dayOfMonth} deste mês.`;
  }

  return { text };
}

export async function postRecurringOccurrence(
  recurringId: string,
  year: number,
  month: number
): Promise<boolean> {
  const recurring = await prisma.recurringTransaction.findUnique({
    where: { id: recurringId },
  });
  if (!recurring || !recurring.active) return false;

  const dedupeId = `recurring_${recurringId}_${year}_${month}`;
  const existing = await prisma.transaction.findUnique({
    where: { telegramMessageId: dedupeId },
  });
  if (existing) return false;

  await prisma.transaction.create({
    data: {
      userId: recurring.userId,
      type: recurring.type,
      amount: recurring.amount,
      categoryId: recurring.categoryId,
      description: recurring.description
        ? `${recurring.description} (recorrente)`
        : "Lançamento recorrente",
      rawMessage: `[recorrência automática] ${recurring.description || ""}`,
      telegramMessageId: dedupeId,
      occurredAt: new Date(year, month - 1, recurring.dayOfMonth, 12, 0, 0),
    },
  });

  return true;
}

async function handleEdit(
  parsed: ParsedMessage,
  userId: string
): Promise<RouterResult> {
  const lastTx = await prisma.transaction.findFirst({
    where: { userId },
    orderBy: { createdAt: "desc" },
    include: { category: true },
  });

  if (!lastTx) {
    return { text: "Nenhuma transação encontrada para editar." };
  }

  const updateData: { amount?: Prisma.Decimal; categoryId?: string; description?: string } = {};
  const changes: string[] = [];

  if (parsed.edit?.newAmount) {
    updateData.amount = new Prisma.Decimal(parsed.edit.newAmount);
    changes.push(
      `valor: ${formatCurrency(lastTx.amount)} → ${formatCurrency(parsed.edit.newAmount)}`
    );
  }

  if (parsed.edit?.newCategory) {
    const newCat = await prisma.category.findFirst({
      where: {
        name: { equals: parsed.edit.newCategory, mode: "insensitive" },
      },
    });
    if (newCat) {
      updateData.categoryId = newCat.id;
      changes.push(
        `categoria: ${lastTx.category?.name || "?"} → ${newCat.emoji || ""} ${newCat.name}`
      );
    }
  }

  if (parsed.edit?.newDescription) {
    updateData.description = parsed.edit.newDescription;
    changes.push(`descrição: "${parsed.edit.newDescription}"`);
  }

  if (changes.length === 0) {
    return {
      text: 'O que deseja alterar? Ex: "muda pra 250" ou "muda categoria pra transporte"',
    };
  }

  await prisma.transaction.update({
    where: { id: lastTx.id },
    data: updateData,
  });

  return {
    text: `✏️ Última transação editada:\n${changes.join("\n")}`,
  };
}

async function handleDelete(userId: string): Promise<RouterResult> {
  const lastTx = await prisma.transaction.findFirst({
    where: { userId },
    orderBy: { createdAt: "desc" },
    include: { category: true },
  });

  if (!lastTx) {
    return { text: "Nenhuma transação encontrada para excluir." };
  }

  await prisma.transaction.delete({ where: { id: lastTx.id } });

  const icon = lastTx.type === "EXPENSE" ? "💸" : "💰";
  const emoji = lastTx.category?.emoji || "";
  return {
    text: `🗑️ Última transação excluída:\n${icon} ${formatCurrency(lastTx.amount)} — ${emoji} ${lastTx.category?.name || "Sem categoria"}${lastTx.description ? ` — ${lastTx.description}` : ""}`,
  };
}

async function handleBudget(
  parsed: ParsedMessage,
  userId: string
): Promise<RouterResult> {
  if (!parsed.budget) {
    return {
      text: 'Diga a categoria e o valor. Ex: "orçamento alimentação 800"',
    };
  }

  const category = await prisma.category.findFirst({
    where: {
      name: { equals: parsed.budget.category, mode: "insensitive" },
      type: "EXPENSE",
    },
  });

  if (!category) {
    return {
      text: `Categoria "${parsed.budget.category}" não encontrada. Use uma categoria de gastos existente.`,
    };
  }

  const now = new Date();
  const month = now.getMonth() + 1;
  const year = now.getFullYear();

  await prisma.budget.upsert({
    where: {
      userId_categoryId_month_year: {
        userId,
        categoryId: category.id,
        month,
        year,
      },
    },
    update: { amount: new Prisma.Decimal(parsed.budget.amount) },
    create: {
      userId,
      categoryId: category.id,
      amount: new Prisma.Decimal(parsed.budget.amount),
      month,
      year,
    },
  });

  return {
    text: `📋 Orçamento definido:\n${category.emoji || ""} ${category.name}: ${formatCurrency(parsed.budget.amount)}/mês`,
  };
}

async function handleQuery(
  parsed: ParsedMessage,
  userId: string
): Promise<RouterResult> {
  const now = new Date();
  let startDate: Date;
  let endDate: Date = now;
  let periodLabel: string;

  const period = parsed.query?.period || "mes";

  switch (period) {
    case "hoje":
      startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      periodLabel = "hoje";
      break;
    case "semana": {
      const dayOfWeek = now.getDay();
      startDate = new Date(now);
      startDate.setDate(now.getDate() - dayOfWeek);
      startDate.setHours(0, 0, 0, 0);
      periodLabel = "esta semana";
      break;
    }
    case "mes":
      startDate = new Date(now.getFullYear(), now.getMonth(), 1);
      periodLabel = "este mês";
      break;
    case "mes_passado":
      startDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      endDate = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);
      periodLabel = "mês passado";
      break;
    case "ano":
      startDate = new Date(now.getFullYear(), 0, 1);
      periodLabel = "este ano";
      break;
    default:
      startDate = new Date(now.getFullYear(), now.getMonth(), 1);
      periodLabel = "este mês";
  }

  const where: {
    userId: string;
    occurredAt: { gte: Date; lte: Date };
    type?: "EXPENSE" | "INCOME";
    category?: { name: { equals: string; mode: "insensitive" } };
  } = {
    userId,
    occurredAt: { gte: startDate, lte: endDate },
  };

  if (parsed.query?.type) where.type = parsed.query.type;
  if (parsed.query?.category) {
    where.category = {
      name: { equals: parsed.query.category, mode: "insensitive" },
    };
  }

  const transactions = await prisma.transaction.findMany({
    where,
    include: { category: true },
    orderBy: { occurredAt: "desc" },
  });

  if (transactions.length === 0) {
    return { text: `Nenhuma transação encontrada para ${periodLabel}.` };
  }

  const totalExpense = transactions
    .filter((t) => t.type === "EXPENSE")
    .reduce((sum, t) => sum + Number(t.amount), 0);

  const totalIncome = transactions
    .filter((t) => t.type === "INCOME")
    .reduce((sum, t) => sum + Number(t.amount), 0);

  const balance = totalIncome - totalExpense;

  const byCategory = new Map<string, number>();
  transactions
    .filter((t) => t.type === "EXPENSE")
    .forEach((t) => {
      const cat = t.category?.name || "Sem categoria";
      byCategory.set(cat, (byCategory.get(cat) || 0) + Number(t.amount));
    });

  let text = `Resumo de ${periodLabel}:\n\n`;
  text += `💰 Receitas: ${formatCurrency(totalIncome)}\n`;
  text += `💸 Gastos: ${formatCurrency(totalExpense)}\n`;
  text += `📊 Saldo: ${formatCurrency(balance)}\n`;

  if (byCategory.size > 0) {
    text += `\nGastos por categoria:\n`;
    const sorted = [...byCategory.entries()].sort((a, b) => b[1] - a[1]);
    for (const [cat, val] of sorted) {
      text += `  • ${cat}: ${formatCurrency(val)}\n`;
    }
  }

  return { text };
}
