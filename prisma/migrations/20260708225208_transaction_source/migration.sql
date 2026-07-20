-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "cardName" TEXT,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'manual';
