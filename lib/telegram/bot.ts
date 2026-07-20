import { Telegraf, Markup, Context } from "telegraf";
import { prisma } from "../db/prisma";
import { isAllowedUser } from "./auth";
import { hashPassword } from "../auth";
import { parseMessage } from "../ai/parse";
import { handleIntent } from "../ai/router";
import { StatementFile } from "../ai/parse-statement";
import {
  processStatementFile,
  executeImport,
  cancelImport,
} from "./statement-import";

const PAGE_SIZE = 5;

function formatTxLine(t: {
  type: string;
  amount: unknown;
  occurredAt: Date;
  category?: { emoji?: string | null; name: string } | null;
  description?: string | null;
}): string {
  const icon = t.type === "EXPENSE" ? "💸" : "💰";
  const emoji = t.category?.emoji || "";
  const amount = Number(t.amount).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
  const date = t.occurredAt.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
  });
  return `${icon} ${date} ${amount} ${emoji} ${t.category?.name || ""} ${t.description || ""}`.trim();
}

async function getUser(telegramId: string) {
  return prisma.user.findUnique({ where: { telegramId } });
}

export function createBot(token: string) {
  const bot = new Telegraf(token);

  bot.use(async (ctx, next) => {
    const telegramId = String(ctx.from?.id);
    if (!isAllowedUser(telegramId)) {
      await ctx.reply("Acesso não autorizado.");
      return;
    }
    await next();
  });

  bot.command("start", async (ctx) => {
    const telegramId = String(ctx.from.id);
    const name =
      ctx.from.first_name +
      (ctx.from.last_name ? ` ${ctx.from.last_name}` : "");

    await prisma.user.upsert({
      where: { telegramId },
      update: { name },
      create: { telegramId, name },
    });

    await ctx.reply(
      `Olá, ${ctx.from.first_name}! Sou seu assistente financeiro.\n\nMe envie suas movimentações em linguagem natural:\n- "gastei 200 no restaurante"\n- "recebi salário 5000"\n- "quanto gastei esse mês?"\n\nDigite /ajuda para mais exemplos.`
    );
  });

  bot.command("senha", async (ctx) => {
    const user = await getUser(String(ctx.from.id));
    if (!user) return void (await ctx.reply("Use /start primeiro."));

    const password = ctx.message.text.split(" ").slice(1).join(" ").trim();
    if (!password || password.length < 6) {
      return void (await ctx.reply(
        "Use: /senha <sua_senha>\nMínimo 6 caracteres. Ex: /senha minha_senha_123"
      ));
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { dashboardPasswordHash: hashPassword(password) },
    });

    try {
      await ctx.deleteMessage();
    } catch {}

    await ctx.reply(
      "🔐 Senha do dashboard definida! Agora você pode acessar o painel web com essa senha."
    );
  });

  bot.command("ajuda", async (ctx) => {
    await ctx.reply(
      `Como usar o FinBot:

Registrar gastos:
  "gastei 200 no restaurante"
  "50 reais de uber"
  "mercado 350 no débito"

Registrar receitas:
  "recebi salário 5000"
  "freela 1200"

Múltiplas transações:
  "200 no rango e 50 no uber"

Parcelamentos:
  "celular em 10x de 250"
  "notebook 3000 em 6x"

Recorrências mensais:
  "aluguel 1200 todo dia 5"
  "recebo salário 5000 todo dia 1"
  "assinatura netflix 39,90"

Editar/Excluir:
  "muda pra 250" (edita a última)
  "era transporte, não alimentação"
  "apaga a última"

Orçamento:
  "orçamento alimentação 800"

Fatura de cartão:
  Envie o PDF ou CSV exportado do app do banco
  (ou uma foto da fatura). Eu analiso, ignoro
  duplicatas e você confirma a importação.

Consultas:
  "quanto gastei esse mês?"
  "resumo da semana"
  "quanto gastei em transporte?"

Comandos:
  /resumo - Saldo e gastos do mês
  /mes - Detalhamento do mês
  /ultimas - Últimas transações
  /recorrentes - Recorrências ativas
  /orcamento - Progresso do orçamento
  /senha - Definir senha do dashboard web
  /ajuda - Esta mensagem`
    );
  });

  bot.command("resumo", async (ctx) => {
    const user = await getUser(String(ctx.from.id));
    if (!user) return void (await ctx.reply("Use /start primeiro."));

    const result = await handleIntent(
      { intent: "consultar", query: { period: "mes" }, confidence: 1 },
      user.id,
      String(ctx.message.message_id),
      "/resumo"
    );
    await ctx.reply(result.text);
  });

  bot.command("mes", async (ctx) => {
    const user = await getUser(String(ctx.from.id));
    if (!user) return void (await ctx.reply("Use /start primeiro."));

    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const transactions = await prisma.transaction.findMany({
      where: { userId: user.id, occurredAt: { gte: startOfMonth } },
      include: { category: true },
      orderBy: { occurredAt: "desc" },
      take: 20,
    });

    if (transactions.length === 0) {
      return void (await ctx.reply("Nenhuma transação registrada neste mês."));
    }

    const lines = transactions.map(formatTxLine);
    await ctx.reply(`Transações do mês:\n\n${lines.join("\n")}`);
  });

  bot.command("ultimas", async (ctx) => {
    const user = await getUser(String(ctx.from.id));
    if (!user) return void (await ctx.reply("Use /start primeiro."));

    await sendPage(ctx, user.id, 0);
  });

  bot.command("recorrentes", async (ctx) => {
    const user = await getUser(String(ctx.from.id));
    if (!user) return void (await ctx.reply("Use /start primeiro."));

    const recurrings = await prisma.recurringTransaction.findMany({
      where: { userId: user.id, active: true },
      include: { category: true },
      orderBy: { dayOfMonth: "asc" },
    });

    if (recurrings.length === 0) {
      return void (await ctx.reply(
        'Nenhuma recorrência ativa.\nCrie com: "aluguel 1200 todo dia 5"'
      ));
    }

    for (const rec of recurrings) {
      const icon = rec.type === "EXPENSE" ? "💸" : "💰";
      const emoji = rec.category?.emoji || "";
      const amount = Number(rec.amount).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
      });
      await ctx.reply(
        `🔁 ${icon} ${amount} — ${emoji} ${rec.category?.name || "Sem categoria"}${rec.description ? ` — ${rec.description}` : ""} — todo dia ${rec.dayOfMonth}`,
        Markup.inlineKeyboard([
          Markup.button.callback("🚫 Cancelar recorrência", `rcancel:${rec.id}`),
        ])
      );
    }
  });

  bot.command("orcamento", async (ctx) => {
    const user = await getUser(String(ctx.from.id));
    if (!user) return void (await ctx.reply("Use /start primeiro."));

    const now = new Date();
    const month = now.getMonth() + 1;
    const year = now.getFullYear();

    const budgets = await prisma.budget.findMany({
      where: { userId: user.id, month, year },
      include: { category: true },
    });

    if (budgets.length === 0) {
      return void (await ctx.reply(
        'Nenhum orçamento configurado para este mês.\nDefina com: "orçamento alimentação 800"'
      ));
    }

    const startOfMonth = new Date(year, month - 1, 1);
    const endOfMonth = new Date(year, month, 0, 23, 59, 59);

    const lines: string[] = [];
    for (const budget of budgets) {
      const result = await prisma.transaction.aggregate({
        where: {
          userId: user.id,
          categoryId: budget.categoryId,
          type: "EXPENSE",
          occurredAt: { gte: startOfMonth, lte: endOfMonth },
        },
        _sum: { amount: true },
      });

      const spent = Number(result._sum.amount || 0);
      const limit = Number(budget.amount);
      const pct = Math.round((spent / limit) * 100);
      const bar = progressBar(pct);
      const emoji = budget.category?.emoji || "";
      const name = budget.category?.name || "Geral";

      const fmt = (v: number) =>
        v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

      let status = "";
      if (pct >= 100) status = " 🚨";
      else if (pct >= 80) status = " ⚠️";

      lines.push(
        `${emoji} ${name}: ${fmt(spent)} / ${fmt(limit)} (${pct}%)${status}\n${bar}`
      );
    }

    await ctx.reply(`Orçamento do mês:\n\n${lines.join("\n\n")}`);
  });

  // --- Text messages (NLP) ---
  bot.on("text", async (ctx) => {
    const user = await getUser(String(ctx.from.id));
    if (!user) {
      return void (await ctx.reply("Use /start primeiro para se cadastrar."));
    }

    const now = new Date();
    const parsed = await parseMessage(ctx.message.text, now);
    const result = await handleIntent(
      parsed,
      user.id,
      String(ctx.message.message_id),
      ctx.message.text
    );

    if (
      result.transactionId &&
      (parsed.intent === "registrar_gasto" ||
        parsed.intent === "registrar_receita")
    ) {
      await ctx.reply(
        result.text,
        Markup.inlineKeyboard([
          Markup.button.callback("✏️ Editar", `edit:${result.transactionId}`),
          Markup.button.callback("🗑️ Excluir", `delete:${result.transactionId}`),
          Markup.button.callback("🏷️ Categoria", `recat:${result.transactionId}`),
        ])
      );
    } else {
      await ctx.reply(result.text);
    }
  });

  // --- Fatura de cartão (PDF/CSV/foto) ---
  bot.on("document", async (ctx) => {
    const user = await getUser(String(ctx.from.id));
    if (!user) {
      return void (await ctx.reply("Use /start primeiro para se cadastrar."));
    }

    const doc = ctx.message.document;
    const mime = doc.mime_type || "";
    const name = (doc.file_name || "").toLowerCase();
    const isPdf = mime === "application/pdf" || name.endsWith(".pdf");
    const isText =
      mime === "text/csv" ||
      mime === "text/plain" ||
      name.endsWith(".csv") ||
      name.endsWith(".txt");

    if (!isPdf && !isText) {
      return void (await ctx.reply(
        "Formato não suportado. Envie a fatura em PDF ou CSV (ou uma foto)."
      ));
    }
    if (doc.file_size && doc.file_size > 20 * 1024 * 1024) {
      return void (await ctx.reply("Arquivo muito grande (máximo 20MB)."));
    }

    await handleStatementUpload(
      ctx,
      user.id,
      String(ctx.message.message_id),
      doc.file_id,
      isPdf ? "pdf" : "text"
    );
  });

  bot.on("photo", async (ctx) => {
    const user = await getUser(String(ctx.from.id));
    if (!user) {
      return void (await ctx.reply("Use /start primeiro para se cadastrar."));
    }

    const photos = ctx.message.photo;
    const largest = photos[photos.length - 1];

    await handleStatementUpload(
      ctx,
      user.id,
      String(ctx.message.message_id),
      largest.file_id,
      "image"
    );
  });

  bot.action(/^fimport:(.+)$/, async (ctx) => {
    await ctx.answerCbQuery();
    try {
      const text = await executeImport(ctx.match[1]);
      await ctx.editMessageText(text);
    } catch (err) {
      console.error("fatura import error", err);
      await ctx.editMessageText(
        "❌ Erro ao importar a fatura. Envie o arquivo novamente."
      );
    }
  });

  bot.action(/^fcancel:(.+)$/, async (ctx) => {
    await cancelImport(ctx.match[1]);
    await ctx.answerCbQuery();
    await ctx.editMessageText("Importação cancelada.");
  });

  // --- Inline actions ---
  bot.action(/^delete:(.+)$/, async (ctx) => {
    const transactionId = ctx.match[1];
    try {
      const tx = await prisma.transaction.delete({
        where: { id: transactionId },
        include: { category: true },
      });
      const amount = Number(tx.amount).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
      });
      await ctx.editMessageText(
        `🗑️ Excluída: ${amount} — ${tx.category?.name || "Sem categoria"}`
      );
    } catch {
      await ctx.answerCbQuery("Transação não encontrada.");
    }
  });

  bot.action(/^edit:(.+)$/, async (ctx) => {
    await ctx.answerCbQuery();
    await ctx.reply(
      'Envie a correção. Ex: "muda pra 250" ou "era transporte, não alimentação"'
    );
  });

  bot.action(/^recat:(.+)$/, async (ctx) => {
    const transactionId = ctx.match[1];
    const tx = await prisma.transaction.findUnique({
      where: { id: transactionId },
    });
    if (!tx) return void (await ctx.answerCbQuery("Transação não encontrada."));

    const catType = tx.type === "INCOME" ? "INCOME" : "EXPENSE";
    const categories = await prisma.category.findMany({
      where: { type: catType },
    });

    const buttons = categories.map((c) =>
      Markup.button.callback(
        `${c.emoji || ""} ${c.name}`,
        `setcat:${transactionId}:${c.id}`
      )
    );

    const rows = [];
    for (let i = 0; i < buttons.length; i += 2) {
      rows.push(buttons.slice(i, i + 2));
    }

    await ctx.answerCbQuery();
    await ctx.reply("Escolha a nova categoria:", Markup.inlineKeyboard(rows));
  });

  bot.action(/^setcat:(.+):(.+)$/, async (ctx) => {
    const [, transactionId, categoryId] = ctx.match;
    try {
      const tx = await prisma.transaction.update({
        where: { id: transactionId },
        data: { categoryId },
        include: { category: true },
      });
      const amount = Number(tx.amount).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
      });
      await ctx.editMessageText(
        `🏷️ Categoria atualizada: ${amount} → ${tx.category?.emoji || ""} ${tx.category?.name}`
      );
    } catch {
      await ctx.answerCbQuery("Erro ao atualizar categoria.");
    }
  });

  bot.action(/^rcancel:(.+)$/, async (ctx) => {
    const recurringId = ctx.match[1];
    try {
      const rec = await prisma.recurringTransaction.update({
        where: { id: recurringId },
        data: { active: false },
        include: { category: true },
      });
      const amount = Number(rec.amount).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
      });
      await ctx.editMessageText(
        `🚫 Recorrência cancelada: ${amount} — ${rec.category?.name || "Sem categoria"}${rec.description ? ` — ${rec.description}` : ""}`
      );
    } catch {
      await ctx.answerCbQuery("Recorrência não encontrada.");
    }
  });

  // --- Pagination for /ultimas ---
  bot.action(/^page:(\d+)$/, async (ctx) => {
    const page = parseInt(ctx.match[1], 10);
    const telegramId = String(ctx.from!.id);
    const user = await getUser(telegramId);
    if (!user) return void (await ctx.answerCbQuery("Use /start primeiro."));

    await ctx.answerCbQuery();
    await sendPage(ctx, user.id, page, true);
  });

  return bot;
}

async function handleStatementUpload(
  ctx: Context,
  userId: string,
  msgId: string,
  fileId: string,
  kind: "pdf" | "text" | "image"
) {
  const waitMsg = await ctx.reply("🔎 Analisando a fatura...");
  const chatId = ctx.chat!.id;

  try {
    const link = await ctx.telegram.getFileLink(fileId);
    const res = await fetch(link.href);
    if (!res.ok) throw new Error(`Download falhou: ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());

    const file: StatementFile =
      kind === "pdf"
        ? { kind: "pdf", base64: buf.toString("base64") }
        : kind === "image"
          ? { kind: "image", base64: buf.toString("base64"), mediaType: "image/jpeg" }
          : { kind: "text", text: buf.toString("utf-8") };

    const summary = await processStatementFile(userId, msgId, file, new Date());

    if (summary.pendingId) {
      await ctx.telegram.editMessageText(
        chatId,
        waitMsg.message_id,
        undefined,
        summary.text,
        Markup.inlineKeyboard([
          Markup.button.callback(
            `✅ Importar ${summary.importCount}`,
            `fimport:${summary.pendingId}`
          ),
          Markup.button.callback("❌ Cancelar", `fcancel:${summary.pendingId}`),
        ])
      );
    } else {
      await ctx.telegram.editMessageText(
        chatId,
        waitMsg.message_id,
        undefined,
        summary.text
      );
    }
  } catch (err) {
    console.error("statement upload error", err);
    await ctx.telegram.editMessageText(
      chatId,
      waitMsg.message_id,
      undefined,
      "❌ Não consegui processar a fatura. Tente exportar em PDF ou CSV pelo app do banco e reenviar."
    );
  }
}

async function sendPage(
  ctx: { reply: Function; editMessageText: Function },
  userId: string,
  page: number,
  edit = false
) {
  const total = await prisma.transaction.count({ where: { userId } });
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const transactions = await prisma.transaction.findMany({
    where: { userId },
    include: { category: true },
    orderBy: { createdAt: "desc" },
    skip: page * PAGE_SIZE,
    take: PAGE_SIZE,
  });

  if (transactions.length === 0) {
    const msg = "Nenhuma transação encontrada.";
    return edit ? ctx.editMessageText(msg) : ctx.reply(msg);
  }

  const lines = transactions.map(formatTxLine);
  const text = `Transações (${page + 1}/${totalPages}):\n\n${lines.join("\n")}`;

  const buttons = [];
  if (page > 0) {
    buttons.push(Markup.button.callback("⬅️ Anterior", `page:${page - 1}`));
  }
  if (page < totalPages - 1) {
    buttons.push(Markup.button.callback("Próxima ➡️", `page:${page + 1}`));
  }

  const keyboard = buttons.length > 0 ? Markup.inlineKeyboard(buttons) : undefined;

  if (edit) {
    await ctx.editMessageText(text, keyboard);
  } else {
    await ctx.reply(text, keyboard);
  }
}

function progressBar(percentage: number): string {
  const filled = Math.min(Math.round(percentage / 10), 10);
  const empty = 10 - filled;
  return "▓".repeat(filled) + "░".repeat(empty);
}
