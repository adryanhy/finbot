import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { verifySession } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";

export const maxDuration = 60;

const anthropic = new Anthropic();

const MAX_TOOL_ROUNDS = 8;

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

function monthRange(month: number, year: number) {
  return {
    start: new Date(year, month - 1, 1),
    end: new Date(year, month, 0, 23, 59, 59),
  };
}

async function getFinancialSummary(userId: string, month: number, year: number) {
  const { start, end } = monthRange(month, year);

  const [expenses, income, byCategory] = await Promise.all([
    prisma.transaction.aggregate({
      where: { userId, type: "EXPENSE", occurredAt: { gte: start, lte: end } },
      _sum: { amount: true },
      _count: true,
    }),
    prisma.transaction.aggregate({
      where: { userId, type: "INCOME", occurredAt: { gte: start, lte: end } },
      _sum: { amount: true },
      _count: true,
    }),
    prisma.transaction.groupBy({
      by: ["categoryId"],
      where: { userId, type: "EXPENSE", occurredAt: { gte: start, lte: end } },
      _sum: { amount: true },
      _count: true,
      orderBy: { _sum: { amount: "desc" } },
    }),
  ]);

  const categoryIds = byCategory
    .map((c) => c.categoryId)
    .filter(Boolean) as string[];
  const categories = await prisma.category.findMany({
    where: { id: { in: categoryIds } },
  });
  const categoryMap = new Map(categories.map((c) => [c.id, c.name]));

  return {
    month,
    year,
    totalExpenses: Number(expenses._sum.amount || 0),
    totalIncome: Number(income._sum.amount || 0),
    balance:
      Number(income._sum.amount || 0) - Number(expenses._sum.amount || 0),
    expenseCount: expenses._count,
    incomeCount: income._count,
    expensesByCategory: byCategory.map((c) => ({
      category: c.categoryId
        ? categoryMap.get(c.categoryId) || "Desconhecida"
        : "Sem categoria",
      total: Number(c._sum.amount || 0),
      count: c._count,
    })),
  };
}

async function listTransactions(userId: string, input: {
  month: number;
  year: number;
  category?: string;
  type?: "EXPENSE" | "INCOME";
  limit?: number;
}) {
  const { start, end } = monthRange(input.month, input.year);

  const where: Record<string, unknown> = {
    userId,
    occurredAt: { gte: start, lte: end },
  };
  if (input.type) where.type = input.type;
  if (input.category) {
    where.category = {
      name: { equals: input.category, mode: "insensitive" },
    };
  }

  const transactions = await prisma.transaction.findMany({
    where,
    include: { category: true },
    orderBy: { occurredAt: "desc" },
    take: Math.min(input.limit || 50, 100),
  });

  return transactions.map((t) => ({
    date: t.occurredAt.toISOString().slice(0, 10),
    type: t.type,
    amount: Number(t.amount),
    category: t.category?.name || "Sem categoria",
    description: t.description || null,
    paymentMethod: t.paymentMethod || null,
  }));
}

async function getBudgets(userId: string, month: number, year: number) {
  const { start, end } = monthRange(month, year);

  const budgets = await prisma.budget.findMany({
    where: { userId, month, year },
    include: { category: true },
  });

  return Promise.all(
    budgets.map(async (b) => {
      const spent = await prisma.transaction.aggregate({
        where: {
          userId: b.userId,
          categoryId: b.categoryId,
          type: "EXPENSE",
          occurredAt: { gte: start, lte: end },
        },
        _sum: { amount: true },
      });
      const spentNum = Number(spent._sum.amount || 0);
      const limit = Number(b.amount);
      return {
        category: b.category?.name || "Geral",
        limit,
        spent: spentNum,
        remaining: limit - spentNum,
        percentageUsed: Math.round((spentNum / limit) * 100),
      };
    })
  );
}

async function getCommitments(userId: string) {
  const now = new Date();
  const [installments, recurrings] = await Promise.all([
    prisma.installment.findMany({
      where: { userId },
      include: {
        category: true,
        transactions: { select: { occurredAt: true } },
      },
    }),
    prisma.recurringTransaction.findMany({
      where: { userId, active: true },
      include: { category: true },
    }),
  ]);

  return {
    installments: installments
      .map((inst) => {
        const paidCount = inst.transactions.filter(
          (t) => t.occurredAt <= now
        ).length;
        return {
          description: inst.description,
          category: inst.category?.name || "Sem categoria",
          totalAmount: Number(inst.totalAmount),
          installmentValue: Number(inst.totalAmount) / inst.count,
          paidInstallments: paidCount,
          totalInstallments: inst.count,
          remainingAmount: Number(inst.totalAmount) * (1 - paidCount / inst.count),
        };
      })
      .filter((i) => i.paidInstallments < i.totalInstallments),
    monthlyRecurrings: recurrings.map((r) => ({
      type: r.type,
      amount: Number(r.amount),
      category: r.category?.name || "Sem categoria",
      description: r.description,
      dayOfMonth: r.dayOfMonth,
    })),
  };
}

const tools: Anthropic.Tool[] = [
  {
    name: "get_financial_summary",
    description:
      "Retorna o resumo financeiro de um mês: total de receitas, gastos, saldo e gastos agrupados por categoria.",
    input_schema: {
      type: "object" as const,
      properties: {
        month: { type: "number", description: "Mês (1-12)" },
        year: { type: "number", description: "Ano (ex: 2026)" },
      },
      required: ["month", "year"],
    },
  },
  {
    name: "list_transactions",
    description:
      "Lista transações individuais de um mês, com filtros opcionais por categoria e tipo. Útil para analisar gastos específicos.",
    input_schema: {
      type: "object" as const,
      properties: {
        month: { type: "number", description: "Mês (1-12)" },
        year: { type: "number", description: "Ano" },
        category: {
          type: "string",
          description: "Filtrar por nome de categoria (opcional)",
        },
        type: {
          type: "string",
          enum: ["EXPENSE", "INCOME"],
          description: "Filtrar por tipo (opcional)",
        },
        limit: {
          type: "number",
          description: "Máximo de transações (padrão 50, máx 100)",
        },
      },
      required: ["month", "year"],
    },
  },
  {
    name: "get_budgets",
    description:
      "Retorna os orçamentos definidos para um mês com o quanto já foi gasto de cada um.",
    input_schema: {
      type: "object" as const,
      properties: {
        month: { type: "number", description: "Mês (1-12)" },
        year: { type: "number", description: "Ano" },
      },
      required: ["month", "year"],
    },
  },
  {
    name: "get_commitments",
    description:
      "Retorna os compromissos financeiros futuros: parcelamentos ativos (com parcelas pagas/restantes) e transações recorrentes mensais (aluguel, salário, assinaturas). Útil para analisar renda comprometida.",
    input_schema: {
      type: "object" as const,
      properties: {},
    },
  },
];

async function executeTool(
  userId: string,
  name: string,
  input: Record<string, unknown>
): Promise<string> {
  try {
    switch (name) {
      case "get_financial_summary":
        return JSON.stringify(
          await getFinancialSummary(userId, Number(input.month), Number(input.year))
        );
      case "list_transactions":
        return JSON.stringify(
          await listTransactions(userId, {
            month: Number(input.month),
            year: Number(input.year),
            category: input.category as string | undefined,
            type: input.type as "EXPENSE" | "INCOME" | undefined,
            limit: input.limit ? Number(input.limit) : undefined,
          })
        );
      case "get_budgets":
        return JSON.stringify(
          await getBudgets(userId, Number(input.month), Number(input.year))
        );
      case "get_commitments":
        return JSON.stringify(await getCommitments(userId));
      default:
        return JSON.stringify({ error: `Ferramenta desconhecida: ${name}` });
    }
  } catch (err) {
    return JSON.stringify({
      error: `Erro ao executar ${name}: ${err instanceof Error ? err.message : "desconhecido"}`,
    });
  }
}

export async function POST(req: NextRequest) {
  const userId = await verifySession();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { messages } = (await req.json()) as { messages: ChatMessage[] };

  if (!Array.isArray(messages) || messages.length === 0) {
    return NextResponse.json({ error: "Mensagens inválidas" }, { status: 400 });
  }

  const now = new Date();
  const systemPrompt = `Você é o consultor financeiro pessoal do FinBot, um assistente de finanças pessoais.

Data atual: ${now.toLocaleDateString("pt-BR")} (mês ${now.getMonth() + 1}, ano ${now.getFullYear()}).

Seu papel:
- Analisar os dados financeiros reais do usuário usando as ferramentas disponíveis (resumos, transações, orçamentos).
- Dar conselhos práticos e acionáveis sobre gastos, economia e hábitos financeiros.
- Identificar padrões, gastos incomuns e oportunidades de economia.
- Comparar meses quando relevante para mostrar tendências.

Diretrizes:
- SEMPRE consulte os dados reais antes de responder perguntas sobre finanças do usuário. Nunca invente números.
- Valores em Real brasileiro (R$). Responda em português brasileiro.
- Seja direto e objetivo. Use listas quando ajudar na clareza.
- NÃO use formatação Markdown (nada de **, ##, etc.) — a interface exibe texto puro. Use emojis e listas com hífen para organizar.
- Quando fizer recomendações, baseie-as nos dados concretos que você consultou.
- Se o usuário perguntar algo fora de finanças pessoais, redirecione gentilmente para seu papel de consultor financeiro.`;

  const conversation: Anthropic.MessageParam[] = messages.map((m) => ({
    role: m.role,
    content: m.content,
  }));

  try {
    let rounds = 0;

    while (rounds < MAX_TOOL_ROUNDS) {
      rounds++;

      const response = await anthropic.messages.create({
        model: "claude-sonnet-5",
        max_tokens: 2048,
        system: systemPrompt,
        tools,
        messages: conversation,
      });

      if (response.stop_reason !== "tool_use") {
        const text = response.content
          .filter((b): b is Anthropic.TextBlock => b.type === "text")
          .map((b) => b.text)
          .join("\n");
        return NextResponse.json({ reply: text });
      }

      conversation.push({ role: "assistant", content: response.content });

      const toolResults: Anthropic.ToolResultBlockParam[] = [];
      for (const block of response.content) {
        if (block.type === "tool_use") {
          const result = await executeTool(
            userId,
            block.name,
            block.input as Record<string, unknown>
          );
          toolResults.push({
            type: "tool_result",
            tool_use_id: block.id,
            content: result,
          });
        }
      }

      conversation.push({ role: "user", content: toolResults });
    }

    return NextResponse.json({
      reply:
        "Desculpe, a análise ficou muito complexa. Tente uma pergunta mais específica.",
    });
  } catch (error) {
    console.error("Chat error:", error);
    return NextResponse.json(
      { error: "Erro ao processar sua mensagem. Tente novamente." },
      { status: 500 }
    );
  }
}
