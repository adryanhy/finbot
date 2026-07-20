import { Prisma } from "@prisma/client";
import { prisma } from "../db/prisma";
import {
  parseStatement,
  StatementFile,
  StatementLine,
} from "../ai/parse-statement";

const PENDING_TTL_MS = 60 * 60 * 1000; // 1h
const DEDUPE_WINDOW_DAYS = 3;

interface ImportPayload {
  bank?: string;
  msgId: string;
  lines: StatementLine[];
  skippedDuplicates: number;
  skippedPayments: number;
}

function formatBRL(value: number): string {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function lineDate(line: StatementLine): Date {
  // Meio-dia para não escorregar de dia por fuso horário
  return new Date(`${line.date}T12:00:00-03:00`);
}

function lineType(line: StatementLine): "EXPENSE" | "INCOME" {
  return line.kind === "refund" ? "INCOME" : "EXPENSE";
}

/**
 * Marca como duplicatas as linhas da fatura que batem com transações já
 * registradas (mesmo valor exato, data ±3 dias, mesmo tipo). Cada transação
 * existente só pode "consumir" uma linha.
 */
async function findDuplicates(
  userId: string,
  lines: StatementLine[]
): Promise<Set<number>> {
  if (lines.length === 0) return new Set();

  const dates = lines.map((l) => lineDate(l).getTime());
  const windowMs = DEDUPE_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const from = new Date(Math.min(...dates) - windowMs);
  const to = new Date(Math.max(...dates) + windowMs);

  const existing = await prisma.transaction.findMany({
    where: { userId, occurredAt: { gte: from, lte: to } },
    select: { id: true, type: true, amount: true, occurredAt: true },
  });

  const pool = existing.map((tx) => ({
    type: tx.type,
    amount: Number(tx.amount),
    time: tx.occurredAt.getTime(),
    used: false,
  }));

  const duplicates = new Set<number>();
  lines.forEach((line, i) => {
    const time = lineDate(line).getTime();
    const match = pool.find(
      (tx) =>
        !tx.used &&
        tx.type === lineType(line) &&
        Math.abs(tx.amount - line.amount) < 0.005 &&
        Math.abs(tx.time - time) <= windowMs
    );
    if (match) {
      match.used = true;
      duplicates.add(i);
    }
  });

  return duplicates;
}

export interface StatementSummary {
  text: string;
  pendingId: string | null;
  importCount: number;
}

/**
 * Parseia o arquivo de fatura, deduplica e cria o PendingImport.
 * Retorna o texto de resumo para o usuário e o id pendente (null se não há
 * nada a importar).
 */
export async function processStatementFile(
  userId: string,
  msgId: string,
  file: StatementFile,
  now: Date
): Promise<StatementSummary> {
  // Limpeza lazy de pendências antigas
  await prisma.pendingImport.deleteMany({
    where: { createdAt: { lt: new Date(now.getTime() - PENDING_TTL_MS) } },
  });

  const parsed = await parseStatement(file, now);

  const payments = parsed.lines.filter((l) => l.kind === "payment");
  const candidates = parsed.lines.filter((l) => l.kind !== "payment");

  const duplicateIdx = await findDuplicates(userId, candidates);
  const importable = candidates.filter((_, i) => !duplicateIdx.has(i));

  const bankLabel = parsed.bank ? ` do ${parsed.bank}` : "";

  if (importable.length === 0) {
    const reason =
      candidates.length === 0
        ? "não encontrei lançamentos importáveis"
        : "todos os lançamentos já parecem registrados";
    return {
      text: `📄 Fatura${bankLabel} analisada, mas ${reason}.`,
      pendingId: null,
      importCount: 0,
    };
  }

  const totalExpense = importable
    .filter((l) => lineType(l) === "EXPENSE")
    .reduce((sum, l) => sum + l.amount, 0);
  const refunds = importable.filter((l) => lineType(l) === "INCOME");

  const payload: ImportPayload = {
    bank: parsed.bank,
    msgId,
    lines: importable,
    skippedDuplicates: duplicateIdx.size,
    skippedPayments: payments.length,
  };

  const pending = await prisma.pendingImport.create({
    data: { userId, payload: payload as unknown as Prisma.InputJsonValue },
  });

  const notes: string[] = [];
  if (duplicateIdx.size > 0)
    notes.push(
      `${duplicateIdx.size} ${duplicateIdx.size === 1 ? "lançamento já parece registrado e será ignorado" : "lançamentos já parecem registrados e serão ignorados"}`
    );
  if (payments.length > 0)
    notes.push(
      `${payments.length} ${payments.length === 1 ? "pagamento de fatura descartado" : "pagamentos de fatura descartados"} (não é gasto)`
    );
  if (refunds.length > 0)
    notes.push(
      `${refunds.length} ${refunds.length === 1 ? "estorno entra" : "estornos entram"} como receita`
    );

  const text = [
    `📄 Fatura${bankLabel} analisada!`,
    "",
    `${importable.length} ${importable.length === 1 ? "lançamento" : "lançamentos"} para importar — total de gastos ${formatBRL(totalExpense)}.`,
    ...(notes.length > 0 ? ["", ...notes.map((n) => `• ${n}`)] : []),
  ].join("\n");

  return { text, pendingId: pending.id, importCount: importable.length };
}

/**
 * Executa a importação de um PendingImport confirmado pelo usuário.
 * Retorna o texto de resultado.
 */
export async function executeImport(pendingId: string): Promise<string> {
  const pending = await prisma.pendingImport.findUnique({
    where: { id: pendingId },
  });
  if (!pending) {
    return "⏰ Importação expirada ou já processada. Envie a fatura novamente.";
  }

  const payload = pending.payload as unknown as ImportPayload;

  const categories = await prisma.category.findMany();
  const byName = new Map(categories.map((c) => [c.name.toLowerCase(), c]));

  function resolveCategory(line: StatementLine): string | null {
    const direct = byName.get(line.category.toLowerCase());
    const type = lineType(line);
    if (direct && direct.type === type) return direct.id;
    const fallback = byName.get(
      type === "INCOME" ? "outros receita" : "outros"
    );
    return fallback?.id ?? null;
  }

  const data = payload.lines.map((line, i) => ({
    userId: pending.userId,
    type: lineType(line),
    amount: new Prisma.Decimal(line.amount),
    categoryId: resolveCategory(line),
    description: line.installment
      ? `${line.description} (${line.installment})`
      : line.description,
    paymentMethod: lineType(line) === "EXPENSE" ? "credito" : null,
    rawMessage: `[fatura${payload.bank ? ` ${payload.bank}` : ""}] ${line.date} ${line.description} ${line.amount}`,
    telegramMessageId: `fatura_${payload.msgId}_${i + 1}`,
    source: "fatura",
    cardName: payload.bank ?? "Cartão",
    occurredAt: lineDate(line),
  }));

  const result = await prisma.transaction.createMany({
    data,
    skipDuplicates: true,
  });

  await prisma.pendingImport.delete({ where: { id: pendingId } });

  const totalExpense = payload.lines
    .filter((l) => lineType(l) === "EXPENSE")
    .reduce((sum, l) => sum + l.amount, 0);

  if (result.count === 0) {
    return "Nada foi importado — esses lançamentos já existiam (fatura reenviada).";
  }

  return `✅ ${result.count} ${result.count === 1 ? "lançamento importado" : "lançamentos importados"} — total de gastos ${formatBRL(totalExpense)}.`;
}

export async function cancelImport(pendingId: string): Promise<void> {
  await prisma.pendingImport.deleteMany({ where: { id: pendingId } });
}
