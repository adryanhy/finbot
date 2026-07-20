import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { verifySession } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";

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

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const userId = await verifySession();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const body = (await req.json()) as {
    description?: string;
    paidCount?: number;
  };

  const installment = await prisma.installment.findUnique({
    where: { id },
    include: { transactions: { orderBy: { installmentNumber: "asc" } } },
  });

  if (!installment) {
    return NextResponse.json(
      { error: "Parcelamento não encontrado" },
      { status: 404 }
    );
  }

  if (installment.userId !== userId) {
    return NextResponse.json({ error: "Acesso negado" }, { status: 403 });
  }

  const updates: Prisma.PrismaPromise<unknown>[] = [];

  if (typeof body.description === "string" && body.description.trim()) {
    const desc = body.description.trim();
    updates.push(
      prisma.installment.update({
        where: { id },
        data: { description: desc },
      })
    );
    for (const tx of installment.transactions) {
      updates.push(
        prisma.transaction.update({
          where: { id: tx.id },
          data: {
            description: `${desc} (${tx.installmentNumber}/${installment.count})`,
          },
        })
      );
    }
  }

  if (typeof body.paidCount === "number") {
    const paid = Math.min(
      Math.max(Math.round(body.paidCount), 0),
      installment.count
    );

    // Reposiciona as datas: parcela `paid` cai no mês atual (paga),
    // parcela `paid+1` no mês seguinte. paid=0 → 1ª parcela no mês que vem.
    const now = new Date();
    const anchorDay = Math.min(installment.firstDate.getDate(), 28);
    const base = new Date(now.getFullYear(), now.getMonth(), anchorDay);
    const newFirstDate =
      paid >= 1 ? addMonthsClamped(base, -(paid - 1)) : addMonthsClamped(base, 1);

    updates.push(
      prisma.installment.update({
        where: { id },
        data: { firstDate: newFirstDate },
      })
    );

    for (const tx of installment.transactions) {
      updates.push(
        prisma.transaction.update({
          where: { id: tx.id },
          data: {
            occurredAt: addMonthsClamped(
              newFirstDate,
              (tx.installmentNumber || 1) - 1
            ),
          },
        })
      );
    }
  }

  if (updates.length > 0) {
    await prisma.$transaction(updates);
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const userId = await verifySession();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;

  const installment = await prisma.installment.findUnique({ where: { id } });
  if (!installment) {
    return NextResponse.json(
      { error: "Parcelamento não encontrado" },
      { status: 404 }
    );
  }

  if (installment.userId !== userId) {
    return NextResponse.json({ error: "Acesso negado" }, { status: 403 });
  }

  await prisma.$transaction([
    prisma.transaction.deleteMany({ where: { installmentId: id } }),
    prisma.installment.delete({ where: { id } }),
  ]);

  return NextResponse.json({ ok: true });
}
