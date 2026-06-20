import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod/v4";
import { prisma } from "../db/prisma";

const anthropic = new Anthropic();

const TransactionSchema = z.object({
  amount: z.number().positive(),
  category: z.string(),
  description: z.string().optional(),
  paymentMethod: z.string().optional(),
  occurredAt: z.string().optional(),
});

const QuerySchema = z.object({
  period: z.enum(["hoje", "semana", "mes", "mes_passado", "ano", "custom"]),
  category: z.string().optional(),
  type: z.enum(["EXPENSE", "INCOME"]).optional(),
});

const EditSchema = z.object({
  newAmount: z.number().positive().optional(),
  newCategory: z.string().optional(),
  newDescription: z.string().optional(),
});

const BudgetSchema = z.object({
  category: z.string(),
  amount: z.number().positive(),
});

export const ParsedMessageSchema = z.object({
  intent: z.enum([
    "registrar_gasto",
    "registrar_receita",
    "consultar",
    "editar",
    "excluir",
    "definir_orcamento",
    "ajuda",
    "desconhecido",
  ]),
  transactions: z.array(TransactionSchema).optional(),
  query: QuerySchema.optional(),
  edit: EditSchema.optional(),
  budget: BudgetSchema.optional(),
  confidence: z.number().min(0).max(1),
  clarificationNeeded: z.string().optional(),
});

export type ParsedMessage = z.infer<typeof ParsedMessageSchema>;

export async function parseMessage(
  message: string,
  now: Date
): Promise<ParsedMessage> {
  const categories = await prisma.category.findMany({
    select: { name: true, type: true },
  });

  const categoryList = categories
    .map((c) => `${c.name} (${c.type})`)
    .join(", ");

  const nowISO = now.toISOString();

  const response = await anthropic.messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 1024,
    tools: [
      {
        name: "parse_financial_message",
        description:
          "Analisa uma mensagem em linguagem natural sobre finanças pessoais e extrai a intenção e os dados estruturados.",
        input_schema: {
          type: "object" as const,
          properties: {
            intent: {
              type: "string",
              enum: [
                "registrar_gasto",
                "registrar_receita",
                "consultar",
                "editar",
                "excluir",
                "definir_orcamento",
                "ajuda",
                "desconhecido",
              ],
              description: "A intenção identificada na mensagem do usuário.",
            },
            transactions: {
              type: "array",
              description:
                "Lista de transações extraídas (quando intent é registrar_gasto ou registrar_receita).",
              items: {
                type: "object",
                properties: {
                  amount: {
                    type: "number",
                    description: "Valor da transação (sempre positivo).",
                  },
                  category: {
                    type: "string",
                    description: `Nome da categoria. Deve ser uma das existentes: ${categoryList}. Se nenhuma servir, use "Outros" para gastos ou "Outros Receita" para receitas.`,
                  },
                  description: {
                    type: "string",
                    description: "Descrição curta da transação.",
                  },
                  paymentMethod: {
                    type: "string",
                    enum: ["pix", "credito", "debito", "dinheiro"],
                    description:
                      "Método de pagamento, se mencionado na mensagem.",
                  },
                  occurredAt: {
                    type: "string",
                    description: `Data/hora da transação em formato ISO 8601. Para datas relativas ("ontem", "semana passada"), resolva usando o fuso America/Sao_Paulo. Momento atual: ${nowISO}`,
                  },
                },
                required: ["amount", "category"],
              },
            },
            query: {
              type: "object",
              description: "Dados de consulta (quando intent é consultar).",
              properties: {
                period: {
                  type: "string",
                  enum: ["hoje", "semana", "mes", "mes_passado", "ano", "custom"],
                },
                category: { type: "string" },
                type: { type: "string", enum: ["EXPENSE", "INCOME"] },
              },
              required: ["period"],
            },
            edit: {
              type: "object",
              description:
                "Dados para edição (quando intent é editar). Extraia o novo valor, nova categoria ou nova descrição da mensagem.",
              properties: {
                newAmount: {
                  type: "number",
                  description: "Novo valor da transação.",
                },
                newCategory: {
                  type: "string",
                  description: `Nova categoria. Deve ser uma das existentes: ${categoryList}.`,
                },
                newDescription: {
                  type: "string",
                  description: "Nova descrição.",
                },
              },
            },
            budget: {
              type: "object",
              description:
                "Dados de orçamento (quando intent é definir_orcamento).",
              properties: {
                category: {
                  type: "string",
                  description: `Categoria do orçamento. Deve ser uma das existentes: ${categoryList}. Use apenas categorias EXPENSE.`,
                },
                amount: {
                  type: "number",
                  description: "Valor limite do orçamento mensal.",
                },
              },
              required: ["category", "amount"],
            },
            confidence: {
              type: "number",
              description: "Nível de confiança na interpretação, de 0 a 1.",
            },
            clarificationNeeded: {
              type: "string",
              description:
                "Pergunta a fazer ao usuário quando a confiança for baixa ou faltar informação.",
            },
          },
          required: ["intent", "confidence"],
        },
      },
    ],
    tool_choice: { type: "tool", name: "parse_financial_message" },
    messages: [
      {
        role: "user",
        content: `Você é um assistente financeiro. Analise a seguinte mensagem do usuário e extraia a intenção e os dados financeiros.

Regras:
- Valores como "200", "200 reais", "R$200", "duzentos" devem virar o número 200.
- Uma mensagem pode conter VÁRIAS transações ("200 no rango e 50 no uber").
- Datas relativas ("ontem", "semana passada") devem ser resolvidas no fuso America/Sao_Paulo. Agora é: ${nowISO}
- Se não encontrar valor, defina a intent apropriada mas preencha clarificationNeeded.
- A categoria deve ser uma das existentes: ${categoryList}. Se nenhuma servir, use "Outros" ou "Outros Receita".
- Se a mensagem for sobre ajuda, comandos, ou for genérica, use intent "ajuda" ou "desconhecido".
- Se a mensagem mencionar recebimento, salário, renda, freelance → intent "registrar_receita".
- Se a mensagem mencionar gasto, compra, pagamento → intent "registrar_gasto".
- Se a mensagem perguntar quanto gastou, saldo, resumo → intent "consultar".
- Se mencionar editar, mudar, alterar, corrigir valor/categoria, "era X não Y", "muda pra X" → intent "editar". Extraia newAmount, newCategory ou newDescription.
- Se mencionar apagar, excluir, deletar, cancelar a última → intent "excluir".
- Se mencionar definir orçamento, limite, budget, "orçamento de X é Y", "limitar X em Y" → intent "definir_orcamento". Extraia category e amount.

Mensagem: "${message}"`,
      },
    ],
  });

  const toolUse = response.content.find((block) => block.type === "tool_use");
  if (!toolUse || toolUse.type !== "tool_use") {
    return {
      intent: "desconhecido",
      confidence: 0,
      clarificationNeeded:
        "Não consegui entender sua mensagem. Pode reformular?",
    };
  }

  const parsed = ParsedMessageSchema.safeParse(toolUse.input);
  if (!parsed.success) {
    return {
      intent: "desconhecido",
      confidence: 0,
      clarificationNeeded:
        "Não consegui processar sua mensagem. Tente novamente.",
    };
  }

  return parsed.data;
}
