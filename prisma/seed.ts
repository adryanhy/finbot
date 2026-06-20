import "dotenv/config";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function main() {
  const expenseCategories = [
    { name: "Alimentação", emoji: "🍽️" },
    { name: "Mercado", emoji: "🛒" },
    { name: "Transporte", emoji: "🚗" },
    { name: "Moradia", emoji: "🏠" },
    { name: "Contas", emoji: "📄" },
    { name: "Saúde", emoji: "💊" },
    { name: "Lazer", emoji: "🎉" },
    { name: "Educação", emoji: "📚" },
    { name: "Compras", emoji: "🛍️" },
    { name: "Outros", emoji: "📌" },
  ];

  const incomeCategories = [
    { name: "Salário", emoji: "💰" },
    { name: "Freelance", emoji: "💻" },
    { name: "Investimentos", emoji: "📈" },
    { name: "Outros Receita", emoji: "📥" },
  ];

  for (const cat of expenseCategories) {
    await prisma.category.upsert({
      where: { name: cat.name },
      update: {},
      create: { name: cat.name, type: "EXPENSE", emoji: cat.emoji },
    });
  }

  for (const cat of incomeCategories) {
    await prisma.category.upsert({
      where: { name: cat.name },
      update: {},
      create: { name: cat.name, type: "INCOME", emoji: cat.emoji },
    });
  }

  console.log("Categorias inseridas com sucesso.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
