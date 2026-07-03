"use client";

import { useEffect, useState, useCallback } from "react";
import {
  TrendingDown,
  TrendingUp,
  Wallet,
  ChevronLeft,
  ChevronRight,
  Receipt,
  LogOut,
  PiggyBank,
  Pencil,
  Trash2,
  Check,
  X,
} from "lucide-react";
import { CategoryChart } from "./category-chart";
import { DailyChart } from "./daily-chart";
import { ChatPanel } from "./chat-panel";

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

interface InstallmentPlan {
  id: string;
  description: string;
  category: { name: string; emoji: string | null } | null;
  totalAmount: number;
  amountPerInstallment: number;
  count: number;
  paidCount: number;
  remaining: number;
  lastDate: string | null;
}

interface Recurring {
  id: string;
  type: "EXPENSE" | "INCOME";
  amount: number;
  category: { name: string; emoji: string | null } | null;
  description: string | null;
  dayOfMonth: number;
}

interface Commitments {
  installments: InstallmentPlan[];
  recurrings: Recurring[];
  monthlyCommitted: number;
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
  const [commitments, setCommitments] = useState<Commitments | null>(null);
  const [txPage, setTxPage] = useState(1);
  const [loading, setLoading] = useState(true);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [sumRes, txRes, budRes, comRes] = await Promise.all([
        fetch(`/api/dashboard/summary?month=${month}&year=${year}`),
        fetch(
          `/api/dashboard/transactions?month=${month}&year=${year}&page=${txPage}`
        ),
        fetch(`/api/dashboard/budgets`),
        fetch(`/api/dashboard/commitments`),
      ]);

      if (sumRes.status === 401) {
        window.location.href = "/login";
        return;
      }

      const [sumData, txResult, budData, comData] = await Promise.all([
        sumRes.json(),
        txRes.json(),
        budRes.json(),
        comRes.json(),
      ]);

      setSummary(sumData);
      setTxData(txResult);
      setBudgets(budData.budgets || []);
      setCommitments(comData);
    } finally {
      setLoading(false);
    }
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

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/login";
  }

  const expChange = summary
    ? percentChange(summary.totalExpenses, summary.prevTotalExpenses)
    : null;
  const incChange = summary
    ? percentChange(summary.totalIncome, summary.prevTotalIncome)
    : null;

  const isCurrentMonth =
    month === now.getMonth() + 1 && year === now.getFullYear();

  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-zinc-950/80 backdrop-blur-md px-4 sm:px-6 py-3">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-emerald-600 flex items-center justify-center">
              <PiggyBank size={18} />
            </div>
            <h1 className="text-lg font-bold tracking-tight">FinBot</h1>
          </div>

          <div className="flex items-center gap-1 bg-zinc-900 border border-zinc-800 rounded-lg px-1 py-1">
            <button
              onClick={prevMonth}
              aria-label="Mês anterior"
              className="p-1.5 hover:bg-zinc-800 rounded-md transition-colors text-zinc-400 hover:text-white"
            >
              <ChevronLeft size={16} />
            </button>
            <span className="text-sm font-medium min-w-32.5 text-center select-none">
              {MONTHS[month - 1]} {year}
            </span>
            <button
              onClick={nextMonth}
              disabled={isCurrentMonth}
              aria-label="Próximo mês"
              className="p-1.5 hover:bg-zinc-800 rounded-md transition-colors text-zinc-400 hover:text-white disabled:opacity-30 disabled:pointer-events-none"
            >
              <ChevronRight size={16} />
            </button>
          </div>

          <button
            onClick={logout}
            aria-label="Sair"
            className="flex items-center gap-2 px-3 py-2 text-sm text-zinc-400 hover:text-white hover:bg-zinc-800 rounded-lg transition-colors"
          >
            <LogOut size={15} />
            <span className="hidden sm:inline">Sair</span>
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        {/* Summary Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {loading && !summary ? (
            <>
              <CardSkeleton /><CardSkeleton /><CardSkeleton /><CardSkeleton />
            </>
          ) : (
            <>
              <Card
                title="Receitas"
                value={formatCurrency(summary?.totalIncome || 0)}
                change={incChange}
                changePositive={
                  summary
                    ? summary.totalIncome >= summary.prevTotalIncome
                    : true
                }
                icon={<TrendingUp size={18} className="text-emerald-400" />}
              />
              <Card
                title="Gastos"
                value={formatCurrency(summary?.totalExpenses || 0)}
                change={expChange}
                changePositive={
                  summary
                    ? summary.totalExpenses <= summary.prevTotalExpenses
                    : true
                }
                icon={<TrendingDown size={18} className="text-red-400" />}
              />
              <Card
                title="Saldo"
                value={formatCurrency(summary?.balance || 0)}
                valueClass={
                  (summary?.balance || 0) >= 0
                    ? "text-emerald-400"
                    : "text-red-400"
                }
                icon={<Wallet size={18} className="text-blue-400" />}
              />
              <Card
                title="Transações"
                value={String(summary?.transactionCount || 0)}
                icon={<Receipt size={18} className="text-amber-400" />}
              />
            </>
          )}
        </div>

        {/* Daily cash flow */}
        <section className="bg-zinc-900 border border-zinc-800 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-medium text-zinc-300">
              Fluxo diário
            </h2>
            <div className="flex items-center gap-4 text-xs text-zinc-500">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" />
                Receitas
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-red-500" />
                Gastos
              </span>
            </div>
          </div>
          {loading && !summary ? (
            <div className="h-64 animate-pulse bg-zinc-800/50 rounded-lg" />
          ) : summary && summary.daily.some((d) => d.expense > 0 || d.income > 0) ? (
            <DailyChart data={summary.daily} />
          ) : (
            <EmptyState message="Sem movimentações neste período." />
          )}
        </section>

        {/* Category chart + Budgets */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <section className="bg-zinc-900 border border-zinc-800 rounded-xl p-5">
            <h2 className="text-sm font-medium text-zinc-300 mb-4">
              Gastos por categoria
            </h2>
            {loading && !summary ? (
              <div className="h-48 animate-pulse bg-zinc-800/50 rounded-lg" />
            ) : summary && summary.categoryBreakdown.length > 0 ? (
              <CategoryChart data={summary.categoryBreakdown} />
            ) : (
              <EmptyState message="Sem gastos neste período." />
            )}
          </section>

          <section className="bg-zinc-900 border border-zinc-800 rounded-xl p-5">
            <h2 className="text-sm font-medium text-zinc-300 mb-4">
              Orçamentos do mês
            </h2>
            {budgets.length > 0 ? (
              <div className="space-y-4">
                {budgets.map((b) => (
                  <BudgetRow key={b.id} budget={b} />
                ))}
              </div>
            ) : (
              <EmptyState
                message="Nenhum orçamento definido."
                hint='Defina pelo Telegram: "orçamento alimentação 800"'
              />
            )}
          </section>
        </div>

        {/* Installments + Recurrings */}
        {commitments &&
          (commitments.installments.length > 0 ||
            commitments.recurrings.length > 0) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <section className="bg-zinc-900 border border-zinc-800 rounded-xl p-5">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-sm font-medium text-zinc-300">
                    Parcelamentos ativos
                  </h2>
                  {commitments.installments.length > 0 && (
                    <span className="text-xs text-zinc-500">
                      {formatCurrency(
                        commitments.installments.reduce(
                          (s, i) => s + i.remaining,
                          0
                        )
                      )}{" "}
                      restante
                    </span>
                  )}
                </div>
                {commitments.installments.length > 0 ? (
                  <div className="space-y-4">
                    {commitments.installments.map((inst) => (
                      <InstallmentRow
                        key={inst.id}
                        plan={inst}
                        onChanged={fetchData}
                      />
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    message="Nenhum parcelamento ativo."
                    hint='Registre pelo Telegram: "celular em 10x de 250"'
                  />
                )}
              </section>

              <section className="bg-zinc-900 border border-zinc-800 rounded-xl p-5">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-sm font-medium text-zinc-300">
                    Recorrências mensais
                  </h2>
                  <span className="text-xs text-zinc-500">
                    {formatCurrency(commitments.monthlyCommitted)}/mês
                    comprometido
                  </span>
                </div>
                {commitments.recurrings.length > 0 ? (
                  <div className="space-y-2.5">
                    {commitments.recurrings.map((rec) => (
                      <div
                        key={rec.id}
                        className="flex items-center justify-between text-sm py-1.5"
                      >
                        <span className="flex items-center gap-2">
                          <span className="text-zinc-600 text-xs tabular-nums w-12">
                            dia {rec.dayOfMonth}
                          </span>
                          {rec.category?.emoji || ""}{" "}
                          {rec.description ||
                            rec.category?.name ||
                            "Sem descrição"}
                        </span>
                        <span
                          className={`font-medium tabular-nums ${
                            rec.type === "EXPENSE"
                              ? "text-red-400"
                              : "text-emerald-400"
                          }`}
                        >
                          {rec.type === "EXPENSE" ? "−" : "+"}
                          {formatCurrency(rec.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    message="Nenhuma recorrência ativa."
                    hint='Crie pelo Telegram: "aluguel 1200 todo dia 5"'
                  />
                )}
              </section>
            </div>
          )}

        {/* Transactions */}
        <section className="bg-zinc-900 border border-zinc-800 rounded-xl p-5">
          <h2 className="text-sm font-medium text-zinc-300 mb-4">
            Transações
          </h2>
          {loading && !txData ? (
            <div className="space-y-2">
              {[...Array(5)].map((_, i) => (
                <div
                  key={i}
                  className="h-10 animate-pulse bg-zinc-800/50 rounded-lg"
                />
              ))}
            </div>
          ) : txData && txData.transactions.length > 0 ? (
            <>
              <div className="overflow-x-auto -mx-5 px-5">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-zinc-500 border-b border-zinc-800 text-xs uppercase tracking-wider">
                      <th className="text-left pb-2.5 font-medium">Data</th>
                      <th className="text-left pb-2.5 font-medium">Categoria</th>
                      <th className="text-left pb-2.5 font-medium hidden sm:table-cell">
                        Descrição
                      </th>
                      <th className="text-left pb-2.5 font-medium hidden md:table-cell">
                        Pagamento
                      </th>
                      <th className="text-right pb-2.5 font-medium">Valor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/50">
                    {txData.transactions.map((tx) => (
                      <tr
                        key={tx.id}
                        className="hover:bg-zinc-800/30 transition-colors"
                      >
                        <td className="py-3 text-zinc-400 whitespace-nowrap">
                          {formatDate(tx.occurredAt)}
                        </td>
                        <td className="py-3 whitespace-nowrap">
                          {tx.category?.emoji || ""}{" "}
                          {tx.category?.name || "Sem categoria"}
                        </td>
                        <td className="py-3 text-zinc-400 hidden sm:table-cell max-w-60 truncate">
                          {tx.description || "—"}
                        </td>
                        <td className="py-3 text-zinc-500 capitalize hidden md:table-cell">
                          {tx.paymentMethod || "—"}
                        </td>
                        <td
                          className={`py-3 text-right font-medium whitespace-nowrap tabular-nums ${
                            tx.type === "EXPENSE"
                              ? "text-red-400"
                              : "text-emerald-400"
                          }`}
                        >
                          {tx.type === "EXPENSE" ? "−" : "+"}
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
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setTxPage(Math.max(1, txPage - 1))}
                      disabled={txPage <= 1}
                      className="px-3 py-1.5 text-xs bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30 rounded-lg transition-colors"
                    >
                      Anterior
                    </button>
                    <span className="text-xs text-zinc-500 tabular-nums">
                      {txPage}/{txData.totalPages}
                    </span>
                    <button
                      onClick={() =>
                        setTxPage(Math.min(txData.totalPages, txPage + 1))
                      }
                      disabled={txPage >= txData.totalPages}
                      className="px-3 py-1.5 text-xs bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30 rounded-lg transition-colors"
                    >
                      Próxima
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <EmptyState message="Nenhuma transação neste período." />
          )}
        </section>
      </main>

      <ChatPanel />
    </div>
  );
}

function Card({
  title,
  value,
  change,
  changePositive,
  icon,
  valueClass = "",
}: {
  title: string;
  value: string;
  change?: string | null;
  changePositive?: boolean;
  icon: React.ReactNode;
  valueClass?: string;
}) {
  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 sm:p-5">
      <div className="flex items-center justify-between mb-2">
        <span className="text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
          {title}
        </span>
        {icon}
      </div>
      <p
        className={`text-lg sm:text-2xl font-bold tabular-nums truncate ${valueClass}`}
      >
        {value}
      </p>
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

function CardSkeleton() {
  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 sm:p-5">
      <div className="h-3 w-16 animate-pulse bg-zinc-800 rounded mb-3" />
      <div className="h-7 w-28 animate-pulse bg-zinc-800 rounded" />
    </div>
  );
}

function EmptyState({ message, hint }: { message: string; hint?: string }) {
  return (
    <div className="py-8 text-center">
      <p className="text-zinc-500 text-sm">{message}</p>
      {hint && <p className="text-zinc-700 text-xs mt-1">{hint}</p>}
    </div>
  );
}

function InstallmentRow({
  plan,
  onChanged,
}: {
  plan: InstallmentPlan;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [description, setDescription] = useState(plan.description);
  const [paidCount, setPaidCount] = useState(plan.paidCount);
  const [saving, setSaving] = useState(false);

  const pct = Math.round((plan.paidCount / plan.count) * 100);
  const lastDate = plan.lastDate
    ? new Date(plan.lastDate).toLocaleDateString("pt-BR", {
        month: "2-digit",
        year: "numeric",
      })
    : null;

  async function save() {
    setSaving(true);
    try {
      const body: { description?: string; paidCount?: number } = {};
      if (description.trim() && description.trim() !== plan.description) {
        body.description = description.trim();
      }
      if (paidCount !== plan.paidCount) {
        body.paidCount = paidCount;
      }
      if (Object.keys(body).length > 0) {
        await fetch(`/api/dashboard/installments/${plan.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        onChanged();
      }
      setEditing(false);
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (
      !window.confirm(
        `Excluir o parcelamento "${plan.description}" e todas as suas ${plan.count} parcelas?`
      )
    ) {
      return;
    }
    await fetch(`/api/dashboard/installments/${plan.id}`, {
      method: "DELETE",
    });
    onChanged();
  }

  if (editing) {
    return (
      <div className="bg-zinc-800/40 border border-zinc-700/50 rounded-lg p-3 space-y-3">
        <div>
          <label className="block text-[11px] text-zinc-500 mb-1">
            Descrição
          </label>
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full px-2.5 py-1.5 text-sm bg-zinc-900 border border-zinc-700 rounded-md text-white focus:outline-none focus:border-emerald-500"
          />
        </div>
        <div>
          <label className="block text-[11px] text-zinc-500 mb-1">
            Parcelas já pagas ({paidCount} de {plan.count})
          </label>
          <input
            type="range"
            min={0}
            max={plan.count}
            value={paidCount}
            onChange={(e) => setPaidCount(Number(e.target.value))}
            className="w-full accent-emerald-500"
          />
        </div>
        <div className="flex justify-end gap-2">
          <button
            onClick={() => {
              setEditing(false);
              setDescription(plan.description);
              setPaidCount(plan.paidCount);
            }}
            className="flex items-center gap-1 px-2.5 py-1.5 text-xs text-zinc-400 hover:text-white hover:bg-zinc-700 rounded-md transition-colors"
          >
            <X size={13} /> Cancelar
          </button>
          <button
            onClick={save}
            disabled={saving}
            className="flex items-center gap-1 px-2.5 py-1.5 text-xs bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-md transition-colors"
          >
            <Check size={13} /> {saving ? "Salvando..." : "Salvar"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="group">
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-sm truncate">
          {plan.category?.emoji || "💳"} {plan.description}
        </span>
        <span className="flex items-center gap-1 whitespace-nowrap ml-2">
          <span className="text-xs text-zinc-400 tabular-nums">
            {plan.paidCount}/{plan.count} ×{" "}
            {formatCurrency(plan.amountPerInstallment)}
          </span>
          <button
            onClick={() => setEditing(true)}
            aria-label="Editar parcelamento"
            className="p-1 text-zinc-600 hover:text-zinc-300 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
          >
            <Pencil size={13} />
          </button>
          <button
            onClick={remove}
            aria-label="Excluir parcelamento"
            className="p-1 text-zinc-600 hover:text-red-400 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
          >
            <Trash2 size={13} />
          </button>
        </span>
      </div>
      <div className="w-full h-2 bg-zinc-800 rounded-full overflow-hidden">
        <div
          className="h-full rounded-full bg-blue-500 transition-all duration-500"
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="flex justify-between mt-1 text-[11px] text-zinc-600">
        <span>Total: {formatCurrency(plan.totalAmount)}</span>
        {lastDate && <span>Termina em {lastDate}</span>}
      </div>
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
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-sm">
          {budget.category?.emoji || ""} {budget.category?.name || "Geral"}
        </span>
        <span className={`text-xs tabular-nums ${textColor}`}>
          {formatCurrency(budget.spent)} / {formatCurrency(budget.limit)} (
          {budget.percentage}%)
        </span>
      </div>
      <div className="w-full h-2 bg-zinc-800 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-500 ${barColor}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
