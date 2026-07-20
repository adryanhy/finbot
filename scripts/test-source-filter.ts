// Script temporário: seed de transações de fatura + verificação do filtro (não commitar)
import "dotenv/config";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/db/prisma";

const TAG = "fatura_uitest_";

async function main() {
  const user = await prisma.user.findFirst();
  if (!user) throw new Error("Nenhum usuário");

  const now = new Date();
  const day = (d: number) =>
    new Date(now.getFullYear(), now.getMonth(), d, 12, 0, 0);

  const cat = await prisma.category.findFirst({ where: { name: "Alimentação" } });

  await prisma.transaction.createMany({
    data: [
      {
        userId: user.id,
        type: "EXPENSE",
        amount: new Prisma.Decimal(54.9),
        categoryId: cat?.id,
        description: "iFood teste",
        paymentMethod: "credito",
        rawMessage: "[fatura Nubank] teste",
        telegramMessageId: `${TAG}1`,
        source: "fatura",
        cardName: "Nubank",
        occurredAt: day(2),
      },
      {
        userId: user.id,
        type: "EXPENSE",
        amount: new Prisma.Decimal(120),
        categoryId: cat?.id,
        description: "Mercado teste",
        paymentMethod: "credito",
        rawMessage: "[fatura Inter] teste",
        telegramMessageId: `${TAG}2`,
        source: "fatura",
        cardName: "Inter",
        occurredAt: day(3),
      },
      {
        userId: user.id,
        type: "EXPENSE",
        amount: new Prisma.Decimal(33.5),
        categoryId: cat?.id,
        description: "Padaria manual teste",
        rawMessage: "teste manual",
        telegramMessageId: `${TAG}3`,
        occurredAt: day(4),
      },
    ],
    skipDuplicates: true,
  });
  console.log("Seed criado (2 fatura + 1 manual).");
}

async function cleanup() {
  const del = await prisma.transaction.deleteMany({
    where: { telegramMessageId: { startsWith: TAG } },
  });
  console.log(`Cleanup: ${del.count} removidas.`);
}

const cmd = process.argv[2];
(cmd === "cleanup" ? cleanup() : main())
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
