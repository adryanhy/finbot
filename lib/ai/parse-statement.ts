import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod/v4";
import { prisma } from "../db/prisma";

const anthropic = new Anthropic();

const StatementLineSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description: z.string(),
  amount: z.number().positive(),
  category: z.string(),
  kind: z.enum(["purchase", "payment", "fee", "refund"]),
  installment: z.string().optional(),
});

export const ParsedStatementSchema = z.object({
  bank: z.string().optional(),
  lines: z.array(StatementLineSchema),
});

export type StatementLine = z.infer<typeof StatementLineSchema>;
export type ParsedStatement = z.infer<typeof ParsedStatementSchema>;

export type StatementFile =
  | { kind: "pdf"; base64: string }
  | { kind: "text"; text: string }
  | { kind: "image"; base64: string; mediaType: string };

export async function parseStatement(
  file: StatementFile,
  now: Date
): Promise<ParsedStatement> {
  const categories = await prisma.category.findMany({
    select: { name: true, type: true },
  });

  const categoryList = categories
    .map((c) => `${c.name} (${c.type})`)
    .join(", ");

  const nowISO = now.toISOString();

  const prompt = `Você é um assistente financeiro. Extraia TODOS os lançamentos da fatura de cartão de crédito em anexo.

Regras:
- Cada linha da fatura vira um item em "lines" com data (YYYY-MM-DD), descrição, valor (sempre positivo, em reais) e categoria.
- Datas sem ano devem ser resolvidas pelo contexto da fatura (mês/ano de referência, vencimento). Se não houver pista, assuma o passado recente. Agora é: ${nowISO}
- Classifique cada linha em "kind":
  - "purchase": compras e gastos normais.
  - "payment": pagamento da fatura anterior / pagamento recebido / débito automático da fatura. NÃO é gasto.
  - "fee": juros, multas, IOF cobrado, anuidade, tarifas.
  - "refund": estornos, créditos e cashback recebidos.
- Compras parceladas (ex: "3/10", "Parcela 03 de 10") devem preencher "installment" com a fração exata (ex: "3/10") e manter o valor DA PARCELA cobrada nesta fatura.
- A categoria deve ser uma das existentes: ${categoryList}. Se nenhuma servir, use "Outros" (para purchase/fee) ou "Outros Receita" (para refund).
- Ignore linhas informativas que não são lançamentos: limites, total da fatura, pagamento mínimo, cabeçalhos, resumos, encargos apenas simulados.
- Se identificar o banco/cartão (Nubank, Inter, Itaú...), preencha "bank".`;

  const content: Anthropic.ContentBlockParam[] =
    file.kind === "pdf"
      ? [
          {
            type: "document",
            source: {
              type: "base64",
              media_type: "application/pdf",
              data: file.base64,
            },
          },
          { type: "text", text: prompt },
        ]
      : file.kind === "image"
        ? [
            {
              type: "image",
              source: {
                type: "base64",
                media_type: file.mediaType as
                  | "image/jpeg"
                  | "image/png"
                  | "image/gif"
                  | "image/webp",
                data: file.base64,
              },
            },
            { type: "text", text: prompt },
          ]
        : [
            {
              type: "text",
              text: `${prompt}\n\nConteúdo da fatura (CSV/texto):\n\n${file.text}`,
            },
          ];

  const response = await anthropic.messages.create({
    model: "claude-sonnet-5",
    max_tokens: 8192,
    tools: [
      {
        name: "parse_statement",
        description:
          "Extrai os lançamentos estruturados de uma fatura de cartão de crédito.",
        input_schema: {
          type: "object" as const,
          properties: {
            bank: {
              type: "string",
              description:
                "Nome do banco ou cartão identificado na fatura (ex: Nubank, Inter, Itaú).",
            },
            lines: {
              type: "array",
              description: "Todos os lançamentos da fatura, um por linha.",
              items: {
                type: "object",
                properties: {
                  date: {
                    type: "string",
                    description: "Data do lançamento em formato YYYY-MM-DD.",
                  },
                  description: {
                    type: "string",
                    description:
                      "Descrição do lançamento como aparece na fatura, limpa de códigos irrelevantes.",
                  },
                  amount: {
                    type: "number",
                    description: "Valor do lançamento em reais, sempre positivo.",
                  },
                  category: {
                    type: "string",
                    description: `Categoria do lançamento. Deve ser uma das existentes: ${categoryList}.`,
                  },
                  kind: {
                    type: "string",
                    enum: ["purchase", "payment", "fee", "refund"],
                    description:
                      "purchase: compra/gasto. payment: pagamento da fatura (não é gasto). fee: juros/tarifas/anuidade. refund: estorno/crédito.",
                  },
                  installment: {
                    type: "string",
                    description:
                      'Fração da parcela se a compra for parcelada (ex: "3/10"). Omita para compras à vista.',
                  },
                },
                required: ["date", "description", "amount", "category", "kind"],
              },
            },
          },
          required: ["lines"],
        },
      },
    ],
    tool_choice: { type: "tool", name: "parse_statement" },
    messages: [{ role: "user", content }],
  });

  const toolUse = response.content.find((block) => block.type === "tool_use");
  if (!toolUse || toolUse.type !== "tool_use") {
    throw new Error("Não consegui extrair lançamentos da fatura.");
  }

  const parsed = ParsedStatementSchema.safeParse(toolUse.input);
  if (!parsed.success) {
    throw new Error("A fatura foi lida mas o formato dos dados veio inválido.");
  }

  return parsed.data;
}
