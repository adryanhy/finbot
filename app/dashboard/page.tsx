"use client";

import { useEffect, useState, useCallback } from "react";
import {
  TrendingDown,
  TrendingUp,
  Wallet,
  ArrowLeft,
  ArrowRight,
  Receipt,
} from "lucide-react";
import { CategoryChart } from "./category-chart";

interface Summary {
  month: number;
  year: number;
  totalExpenses: number;
  totalIncome: number;
  balance: number;
  transactionCount: number;
  prevTotalExpenses: number;
  prevTotalIncome: number;
  categoryBreakdown: { name: string; emoji: string; amount: number }[];
  daily: { day: string; expense: number; income: number }[];
}

interface Transaction {
  id: string;
  type: "EXPENSE" | "INCOME";
  amount: number;
  category: { name: string; emoji: string | null } | null;
  description: string | null;
  paymentMethod: string | null;
  occurredAt: string;
}

interface TransactionsResponse {
  transactions: Transaction[];
  total: number;
  page: number;
  totalPages: number;
}

interface Budget {
  id: string;
  category: { name: string; emoji: string | null } | null;
  limit: number;
  spent: number;
  percentage: number;
}

const MONTHS = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

function formatCurrency(value: number): string {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function percentChange(current: number, previous: number): string | null {
  if (previous === 0) return null;
  const pct = Math.round(((current - previous) / previous) * 100);
  return pct > 0 ? `+${pct}%` : `${pct}%`;
}

export default function DashboardPage() {
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [summary, setSummary] = useState<Summary | null>(null);
  const [txData, setTxData] = useState<TransactionsResponse | null>(null);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [txPage, setTxPage] = useState(1);
  const [loading, setLoading] = useState(true);

  const fetchData = useCallback(async () => {
    setLoading(true);
    const [sumRes, txRes, budRes] = await Promise.all([
      fetch(`/api/dashboard/summary?month=${month}&year=${year}`),
      fetch(`/api/dashboard/transactions?month=${month}&year=${year}&page=${txPage}`),
      fetch(`/api/dashboard/budgets`),
    ]);

    if (sumRes.status === 401) {
      window.location.href = "/login";
      return;
    }

    const [sumData, txResult, budData] = await Promise.all([
      sumRes.json(),
      txRes.json(),
      budRes.json(),
    ]);

    setSummary(sumData);
    setTxData(txResult);
    setBudgets(budData.budgets || []);
    setLoading(false);
  }, [month, year, txPage]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  function prevMonth() {
    if (month === 1) {
      setMonth(12);
      setYear(year - 1);
    } else {
      setMonth(month - 1);
    }
    setTxPage(1);
  }

  function nextMonth() {
    if (month === 12) {
      setMonth(1);
      setYear(year + 1);
    } else {
      setMonth(month + 1);
    }
    setTxPage(1);
  }

  if (loading && !summary) {
    return (
      <div className="flex flex-1 items-center justify-center bg-zinc-950">
        <p className="text-zinc-500">Carregando...</p>
      </div>
    );
  }

  const expChange = summary
    ? percentChange(summary.totalExpenses, summary.prevTotalExpenses)
    : null;
  const incChange = summary
    ? percentChange(summary.totalIncome, summary.prevTotalIncome)
    : null;

  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <header className="border-b border-zinc-800 px-6 py-4">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <h1 className="text-xl font-bold">FinBot</h1>
          <div className="flex items-center gap-3">
            <button
              onClick={prevMonth}
              className="p-2 hover:bg-zinc-800 rounded-lg transition-colors"
            >
              <ArrowLeft size={16} />
            </button>
            <span className="text-sm font-medium min-w-[140px] text-center">
              {MONTHS[month - 1]} {year}
            </span>
            <button
              onClick={nextMonth}
              className="p-2 hover:bg-zinc-800 rounded-lg transition-colors"
            >
              <ArrowRight size={16} />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-6 space-y-6">
        {/* Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card
            title="Receitas"
            value={formatCurrency(summary?.totalIncome || 0)}
            change={incChange}
            changePositive={summary ? summary.totalIncome >= summary.prevTotalIncome : true}
            icon={<TrendingUp size={20} className="text-emerald-400" />}
            accent="emerald"
          />
          <Card
            title="Gastos"
            value={formatCurrency(summary?.totalExpenses || 0)}
            change={expChange}
            changePositive={summary ? summary.totalExpenses <= summary.prevTotalExpenses : true}
            icon={<TrendingDown size={20} className="text-red-400" />}
            accent="red"
          />
          <Card
            title="Saldo"
            value={formatCurrency(summary?.balance || 0)}
            icon={<Wallet size={20} className="text-blue-400" />}
            accent={(summary?.balance || 0) >= 0 ? "emerald" : "red"}
          />
          <Card
            title="Transações"
            value={String(summary?.transactionCount || 0)}
            icon={<Receipt size={20} className="text-amber-400" />}
            accent="amber"
          />
        </div>

        {/* Charts + Budgets Row */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Category Breakdown Chart */}
          <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6">
            <h2 className="text-sm font-medium text-zinc-400 mb-4">
              Gastos por Categoria
            </h2>
            {summary && summary.categoryBreakdown.length > 0 ? (
              <CategoryChart data={summary.categoryBreakdown} />
            ) : (
              <p className="text-zinc-600 text-sm">Sem dados para exibir.</p>
            )}
          </div>

          {/* Budgets */}
          <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6">
            <h2 className="text-sm font-medium text-zinc-400 mb-4">
              Orçamentos do Mês
            </h2>
            {budgets.length > 0 ? (
              <div className="space-y-4">
                {budgets.map((b) => (
                  <BudgetRow key={b.id} budget={b} />
                ))}
              </div>
            ) : (
              <p className="text-zinc-600 text-sm">
                Nenhum orçamento definido.
                <br />
                <span className="text-zinc-700">
                  Defina pelo Telegram: &quot;orçamento alimentação 800&quot;
                </span>
              </p>
            )}
          </div>
        </div>

        {/* Transactions Table */}
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6">
          <h2 className="text-sm font-medium text-zinc-400 mb-4">
            Transações Recentes
          </h2>
          {txData && txData.transactions.length > 0 ? (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-zinc-500 border-b border-zinc-800">
                      <th className="text-left pb-3 font-medium">Data</th>
                      <th className="text-left pb-3 font-medium">Categoria</th>
                      <th className="text-left pb-3 font-medium">Descrição</th>
                      <th className="text-left pb-3 font-medium">Pagamento</th>
                      <th className="text-right pb-3 font-medium">Valor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/50">
                    {txData.transactions.map((tx) => (
                      <tr key={tx.id} className="hover:bg-zinc-800/30">
                        <td className="py-3 text-zinc-400">
                          {formatDate(tx.occurredAt)}
                        </td>
                        <td className="py-3">
                          {tx.category?.emoji || ""}{" "}
                          {tx.category?.name || "Sem categoria"}
                        </td>
                        <td className="py-3 text-zinc-400">
                          {tx.description || "—"}
                        </td>
                        <td className="py-3 text-zinc-500 capitalize">
                          {tx.paymentMethod || "—"}
                        </td>
                        <td
                          className={`py-3 text-right font-medium ${
                            tx.type === "EXPENSE"
                              ? "text-red-400"
                              : "text-emerald-400"
                          }`}
                        >
                          {tx.type === "EXPENSE" ? "-" : "+"}
                          {formatCurrency(tx.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {txData.totalPages > 1 && (
                <div className="flex items-center justify-between mt-4 pt-4 border-t border-zinc-800">
                  <span className="text-xs text-zinc-500">
                    {txData.total} transações
                  </span>
                  <div className="flex gap-2">
                    <button
                      onClick={() => setTxPage(Math.max(1, txPage - 1))}
                      disabled={txPage <= 1}
                      className="px-3 py-1 text-xs bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30 rounded transition-colors"
                    >
                      Anterior
                    </button>
                    <span className="px-3 py-1 text-xs text-zinc-500">
                      {txPage}/{txData.totalPages}
                    </span>
                    <button
                      onClick={() =>
                        setTxPage(Math.min(txData.totalPages, txPage + 1))
                      }
                      disabled={txPage >= txData.totalPages}
                      className="px-3 py-1 text-xs bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30 rounded transition-colors"
                    >
                      Próxima
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <p className="text-zinc-600 text-sm">
              Nenhuma transação neste período.
            </p>
          )}
        </div>
      </main>
    </div>
  );
}

function Card({
  title,
  value,
  change,
  changePositive,
  icon,
  accent,
}: {
  title: string;
  value: string;
  change?: string | null;
  changePositive?: boolean;
  icon: React.ReactNode;
  accent: string;
}) {
  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5">
      <div className="flex items-center justify-between mb-3">
        <span className="text-xs font-medium text-zinc-500 uppercase tracking-wider">
          {title}
        </span>
        {icon}
      </div>
      <p className="text-2xl font-bold">{value}</p>
      {change && (
        <p
          className={`text-xs mt-1 ${
            changePositive ? "text-emerald-400" : "text-red-400"
          }`}
        >
          {change} vs mês anterior
        </p>
      )}
    </div>
  );
}

function BudgetRow({ budget }: { budget: Budget }) {
  const pct = Math.min(budget.percentage, 100);
  let barColor = "bg-emerald-500";
  let textColor = "text-zinc-400";

  if (budget.percentage >= 100) {
    barColor = "bg-red-500";
    textColor = "text-red-400";
  } else if (budget.percentage >= 80) {
    barColor = "bg-amber-500";
    textColor = "text-amber-400";
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <span className="text-sm">
          {budget.category?.emoji || ""} {budget.category?.name || "Geral"}
        </span>
        <span className={`text-xs ${textColor}`}>
          {formatCurrency(budget.spent)} / {formatCurrency(budget.limit)} (
          {budget.percentage}%)
        </span>
      </div>
      <div className="w-full h-2 bg-zinc-800 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all ${barColor}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
