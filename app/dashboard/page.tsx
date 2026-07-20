"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import {
  ChevronLeft,
  ChevronRight,
  LogOut,
  PiggyBank,
  Pencil,
  Trash2,
  Check,
  X,
  Eye,
  EyeOff,
  ArrowUpRight,
  ArrowDownRight,
  CreditCard,
  Repeat,
  Target,
} from "lucide-react";
import { CategoryChart } from "./category-chart";
import { DailyChart } from "./daily-chart";
import { ChatPanel } from "./chat-panel";

/* ── Interfaces ── */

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
  source: string;
  cardName: string | null;
  occurredAt: string;
}

interface TransactionsResponse {
  transactions: Transaction[];
  total: number;
  page: number;
  totalPages: number;
  cards: string[];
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

/* ── Constants ── */

const MONTHS = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

/* ── Hooks ── */

function useAnimatedValue(target: number, duration = 700): number {
  const [display, setDisplay] = useState(0);
  const currentRef = useRef(0);
  const frameRef = useRef(0);

  useEffect(() => {
    const start = currentRef.current;
    const startTime = performance.now();
    cancelAnimationFrame(frameRef.current);

    function tick(now: number) {
      const t = Math.min((now - startTime) / duration, 1);
      const ease = 1 - Math.pow(1 - t, 3);
      const val = start + (target - start) * ease;
      currentRef.current = val;
      setDisplay(val);
      if (t < 1) frameRef.current = requestAnimationFrame(tick);
    }

    frameRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameRef.current);
  }, [target, duration]);

  return display;
}

function usePrivacy(): [boolean, () => void] {
  const [on, setOn] = useState(false);

  useEffect(() => {
    setOn(localStorage.getItem("finbot_privacy") === "1");
  }, []);

  function toggle() {
    const next = !on;
    setOn(next);
    localStorage.setItem("finbot_privacy", next ? "1" : "0");
  }

  return [on, toggle];
}

/* ── Utilities ── */

function formatCurrency(value: number): string {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function getGreeting(): string {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return "Bom dia";
  if (h >= 12 && h < 18) return "Boa tarde";
  return "Boa noite";
}

function percentChange(current: number, previous: number): string | null {
  if (previous === 0) return null;
  const pct = Math.round(((current - previous) / previous) * 100);
  return pct > 0 ? `+${pct}%` : `${pct}%`;
}

function formatDateGroup(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);

  if (date.toDateString() === today.toDateString()) return "Hoje";
  if (date.toDateString() === yesterday.toDateString()) return "Ontem";
  return date.toLocaleDateString("pt-BR", { day: "numeric", month: "long" });
}

function groupByDate(txs: Transaction[]): [string, Transaction[]][] {
  const map = new Map<string, { label: string; items: Transaction[] }>();
  for (const tx of txs) {
    const key = new Date(tx.occurredAt).toDateString();
    if (!map.has(key))
      map.set(key, { label: formatDateGroup(tx.occurredAt), items: [] });
    map.get(key)!.items.push(tx);
  }
  return Array.from(map.values()).map(({ label, items }) => [label, items]);
}

/* ── Main Page ── */

export default function DashboardPage() {
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [summary, setSummary] = useState<Summary | null>(null);
  const [txData, setTxData] = useState<TransactionsResponse | null>(null);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [commitments, setCommitments] = useState<Commitments | null>(null);
  const [txPage, setTxPage] = useState(1);
  const [sourceFilter, setSourceFilter] = useState("all"); // "all" | "manual" | "card:<nome>"
  const [loading, setLoading] = useState(true);
  const [privacy, togglePrivacy] = usePrivacy();

  const animatedBalance = useAnimatedValue(summary?.balance || 0);
  const animatedIncome = useAnimatedValue(summary?.totalIncome || 0);
  const animatedExpenses = useAnimatedValue(summary?.totalExpenses || 0);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const txParams = new URLSearchParams({
        month: String(month),
        year: String(year),
        page: String(txPage),
      });
      if (sourceFilter === "manual") {
        txParams.set("source", "manual");
      } else if (sourceFilter.startsWith("card:")) {
        txParams.set("source", "fatura");
        txParams.set("card", sourceFilter.slice(5));
      }

      const [sumRes, txRes, budRes, comRes] = await Promise.all([
        fetch(`/api/dashboard/summary?month=${month}&year=${year}`),
        fetch(`/api/dashboard/transactions?${txParams.toString()}`),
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
  }, [month, year, txPage, sourceFilter]);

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
    setSourceFilter("all");
  }

  function nextMonth() {
    if (month === 12) {
      setMonth(1);
      setYear(year + 1);
    } else {
      setMonth(month + 1);
    }
    setTxPage(1);
    setSourceFilter("all");
  }

  function changeSourceFilter(filter: string) {
    setSourceFilter(filter);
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
  const grouped = txData ? groupByDate(txData.transactions) : [];

  return (
    <div
      className="min-h-screen bg-zinc-950 text-white"
      data-privacy={privacy ? "on" : ""}
    >
      {/* Ambient glow */}
      <div className="fixed inset-0 pointer-events-none" aria-hidden>
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[600px] h-[600px] bg-emerald-500/[0.03] rounded-full blur-[120px]" />
      </div>

      {/* Header */}
      <header className="sticky top-0 z-30 bg-zinc-950/80 backdrop-blur-xl border-b border-white/[0.06]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-400 to-emerald-600 flex items-center justify-center shadow-lg shadow-emerald-500/25">
              <PiggyBank size={16} className="text-white" />
            </div>
            <span className="font-bold tracking-tight">FinBot</span>
          </div>

          <div className="flex items-center gap-1 bg-white/[0.04] border border-white/[0.06] rounded-xl px-1.5 py-1">
            <button
              onClick={prevMonth}
              aria-label="Mês anterior"
              className="p-1.5 text-zinc-500 hover:text-white hover:bg-white/[0.06] rounded-lg transition-colors"
            >
              <ChevronLeft size={15} />
            </button>
            <span className="text-sm font-medium min-w-[130px] text-center select-none">
              {MONTHS[month - 1]} {year}
            </span>
            <button
              onClick={nextMonth}
              disabled={isCurrentMonth}
              aria-label="Próximo mês"
              className="p-1.5 text-zinc-500 hover:text-white hover:bg-white/[0.06] rounded-lg transition-colors disabled:opacity-30 disabled:pointer-events-none"
            >
              <ChevronRight size={15} />
            </button>
          </div>

          <div className="flex items-center gap-0.5">
            <button
              onClick={togglePrivacy}
              aria-label={privacy ? "Mostrar valores" : "Ocultar valores"}
              className="p-2 text-zinc-500 hover:text-white hover:bg-white/[0.06] rounded-lg transition-colors"
            >
              {privacy ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
            <button
              onClick={logout}
              aria-label="Sair"
              className="p-2 text-zinc-500 hover:text-white hover:bg-white/[0.06] rounded-lg transition-colors"
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </header>

      <main className="relative max-w-6xl mx-auto px-4 sm:px-6 pb-8">
        {/* Hero: Balance */}
        <section
          className="text-center pt-8 pb-2"
          style={{ animation: "fade-in 0.6s ease-out" }}
        >
          {loading && !summary ? (
            <HeroSkeleton />
          ) : (
            <>
              <p className="text-zinc-500 text-sm mb-4">{getGreeting()}</p>
              <p
                className={`text-4xl sm:text-5xl font-bold tabular-nums tracking-tight sensitive ${
                  (summary?.balance || 0) >= 0 ? "text-white" : "text-red-400"
                }`}
              >
                {formatCurrency(animatedBalance)}
              </p>
              <p className="text-zinc-600 text-[11px] mt-2 uppercase tracking-[0.2em] font-medium">
                Saldo de {MONTHS[month - 1]}
              </p>

              <div className="flex items-center justify-center gap-6 sm:gap-10 mt-6">
                <div className="text-center">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/10">
                    <ArrowUpRight size={14} className="text-emerald-400" />
                    <span className="text-sm font-semibold tabular-nums text-emerald-400 sensitive">
                      {formatCurrency(animatedIncome)}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-600 mt-1.5">
                    Receitas
                    {incChange && (
                      <span
                        className={
                          summary &&
                          summary.totalIncome >= summary.prevTotalIncome
                            ? " text-emerald-600"
                            : " text-red-600"
                        }
                      >
                        {" "}
                        {incChange}
                      </span>
                    )}
                  </p>
                </div>

                <div className="w-px h-10 bg-zinc-800/60" />

                <div className="text-center">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-red-500/10 border border-red-500/10">
                    <ArrowDownRight size={14} className="text-red-400" />
                    <span className="text-sm font-semibold tabular-nums text-red-400 sensitive">
                      {formatCurrency(animatedExpenses)}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-600 mt-1.5">
                    Gastos
                    {expChange && (
                      <span
                        className={
                          summary &&
                          summary.totalExpenses <= summary.prevTotalExpenses
                            ? " text-emerald-600"
                            : " text-red-600"
                        }
                      >
                        {" "}
                        {expChange}
                      </span>
                    )}
                  </p>
                </div>
              </div>
            </>
          )}
        </section>

        {/* Charts */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-6">
          <Section title="Fluxo diário" delay={100}>
            <div className="flex items-center gap-4 text-xs text-zinc-600 mb-4">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />{" "}
                Receitas
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-red-500" /> Gastos
              </span>
            </div>
            <div className="sensitive">
              {loading && !summary ? (
                <div className="h-56 rounded-xl bg-white/[0.02] animate-pulse" />
              ) : summary &&
                summary.daily.some(
                  (d) => d.expense > 0 || d.income > 0
                ) ? (
                <DailyChart data={summary.daily} />
              ) : (
                <EmptyState text="Sem movimentações neste período" />
              )}
            </div>
          </Section>

          <Section title="Gastos por categoria" delay={150}>
            <div className="sensitive">
              {loading && !summary ? (
                <div className="h-56 rounded-xl bg-white/[0.02] animate-pulse" />
              ) : summary && summary.categoryBreakdown.length > 0 ? (
                <CategoryChart data={summary.categoryBreakdown} />
              ) : (
                <EmptyState text="Sem gastos neste período" />
              )}
            </div>
          </Section>
        </div>

        {/* Budgets */}
        {budgets.length > 0 && (
          <div className="mt-4">
            <Section
              title="Orçamentos"
              icon={<Target size={15} />}
              delay={200}
            >
              <div className="space-y-4">
                {budgets.map((b) => (
                  <BudgetRow key={b.id} budget={b} />
                ))}
              </div>
            </Section>
          </div>
        )}

        {/* Installments + Recurrings */}
        {commitments &&
          (commitments.installments.length > 0 ||
            commitments.recurrings.length > 0) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-4">
              <Section
                title="Parcelamentos"
                icon={<CreditCard size={15} />}
                badge={
                  commitments.installments.length > 0
                    ? `${formatCurrency(commitments.installments.reduce((s, i) => s + i.remaining, 0))} restante`
                    : undefined
                }
                delay={250}
              >
                {commitments.installments.length > 0 ? (
                  <div className="space-y-3">
                    {commitments.installments.map((inst) => (
                      <InstallmentCard
                        key={inst.id}
                        plan={inst}
                        onChanged={fetchData}
                      />
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    text="Nenhum parcelamento ativo"
                    hint='Registre: "celular em 10x de 250"'
                  />
                )}
              </Section>

              <Section
                title="Recorrências"
                icon={<Repeat size={15} />}
                badge={`${formatCurrency(commitments.monthlyCommitted)}/mês`}
                delay={300}
              >
                {commitments.recurrings.length > 0 ? (
                  <div className="space-y-0.5">
                    {commitments.recurrings.map((rec) => (
                      <RecurringRow key={rec.id} rec={rec} />
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    text="Nenhuma recorrência ativa"
                    hint='Crie: "aluguel 1200 todo dia 5"'
                  />
                )}
              </Section>
            </div>
          )}

        {/* Transactions */}
        <div className="mt-4">
          <Section
            title="Transações"
            badge={txData ? `${txData.total}` : undefined}
            delay={350}
          >
            {txData && (txData.cards.length > 0 || sourceFilter !== "all") && (
              <div className="flex flex-wrap items-center gap-1.5 mb-4">
                <FilterChip
                  label="Todos"
                  active={sourceFilter === "all"}
                  onClick={() => changeSourceFilter("all")}
                />
                <FilterChip
                  label="Manual"
                  active={sourceFilter === "manual"}
                  onClick={() => changeSourceFilter("manual")}
                />
                {txData.cards.map((card) => (
                  <FilterChip
                    key={card}
                    label={`💳 ${card}`}
                    active={sourceFilter === `card:${card}`}
                    onClick={() => changeSourceFilter(`card:${card}`)}
                  />
                ))}
              </div>
            )}
            {loading && !txData ? (
              <div className="space-y-3">
                {[...Array(5)].map((_, i) => (
                  <div
                    key={i}
                    className="h-14 rounded-xl bg-white/[0.02] animate-pulse"
                  />
                ))}
              </div>
            ) : txData && txData.transactions.length > 0 ? (
              <>
                {grouped.map(([label, txs], gi) => (
                  <div key={`${label}-${gi}`}>
                    <p className="text-[11px] font-medium text-zinc-600 uppercase tracking-widest mt-5 first:mt-0 mb-1 px-1">
                      {label}
                    </p>
                    <div className="divide-y divide-white/[0.04]">
                      {txs.map((tx) => (
                        <TransactionItem key={tx.id} tx={tx} />
                      ))}
                    </div>
                  </div>
                ))}

                {txData.totalPages > 1 && (
                  <div className="flex items-center justify-between mt-5 pt-4 border-t border-white/[0.06]">
                    <span className="text-xs text-zinc-600 tabular-nums">
                      {txData.total} transações
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setTxPage(Math.max(1, txPage - 1))}
                        disabled={txPage <= 1}
                        className="px-3 py-1.5 text-xs bg-white/[0.04] hover:bg-white/[0.08] disabled:opacity-30 rounded-lg transition-colors border border-white/[0.06]"
                      >
                        Anterior
                      </button>
                      <span className="text-xs text-zinc-600 tabular-nums">
                        {txPage}/{txData.totalPages}
                      </span>
                      <button
                        onClick={() =>
                          setTxPage(
                            Math.min(txData.totalPages, txPage + 1)
                          )
                        }
                        disabled={txPage >= txData.totalPages}
                        className="px-3 py-1.5 text-xs bg-white/[0.04] hover:bg-white/[0.08] disabled:opacity-30 rounded-lg transition-colors border border-white/[0.06]"
                      >
                        Próxima
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <EmptyState text="Nenhuma transação neste período" />
            )}
          </Section>
        </div>
      </main>

      <ChatPanel />
    </div>
  );
}

/* ── Sub-components ── */

function Section({
  title,
  icon,
  badge,
  delay = 0,
  children,
}: {
  title: string;
  icon?: React.ReactNode;
  badge?: string;
  delay?: number;
  children: React.ReactNode;
}) {
  return (
    <section
      className="bg-zinc-900/50 border border-white/[0.06] rounded-2xl p-5"
      style={{ animation: `slide-up 0.5s ease-out ${delay}ms both` }}
    >
      <div className="flex items-center justify-between mb-4">
        <h2 className="flex items-center gap-2 text-sm font-medium text-zinc-300">
          {icon && <span className="text-zinc-600">{icon}</span>}
          {title}
        </h2>
        {badge && (
          <span className="text-[11px] text-zinc-600 tabular-nums sensitive">
            {badge}
          </span>
        )}
      </div>
      {children}
    </section>
  );
}

function HeroSkeleton() {
  return (
    <div className="space-y-4 py-2">
      <div className="h-3 w-20 mx-auto rounded bg-zinc-800/60 animate-pulse" />
      <div className="h-12 w-56 mx-auto rounded-lg bg-zinc-800/60 animate-pulse" />
      <div className="h-3 w-28 mx-auto rounded bg-zinc-800/60 animate-pulse" />
      <div className="flex justify-center gap-8 mt-4">
        <div className="h-9 w-32 rounded-full bg-zinc-800/60 animate-pulse" />
        <div className="h-9 w-32 rounded-full bg-zinc-800/60 animate-pulse" />
      </div>
    </div>
  );
}

function FilterChip({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`px-3 py-1 text-xs rounded-full border transition-colors ${
        active
          ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/20"
          : "bg-white/[0.04] text-zinc-400 border-white/[0.06] hover:bg-white/[0.08] hover:text-zinc-200"
      }`}
    >
      {label}
    </button>
  );
}

function EmptyState({ text, hint }: { text: string; hint?: string }) {
  return (
    <div className="py-10 text-center">
      <p className="text-zinc-600 text-sm">{text}</p>
      {hint && <p className="text-zinc-700/60 text-xs mt-1.5">{hint}</p>}
    </div>
  );
}

function TransactionItem({ tx }: { tx: Transaction }) {
  return (
    <div className="flex items-center gap-3 py-3 px-1 hover:bg-white/[0.02] rounded-xl transition-colors -mx-1">
      <div className="w-10 h-10 rounded-xl bg-white/[0.04] border border-white/[0.04] flex items-center justify-center text-base shrink-0">
        {tx.category?.emoji || "💰"}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-zinc-200 truncate">
          {tx.description || tx.category?.name || "Sem descrição"}
        </p>
        <div className="flex items-center gap-1.5 min-w-0">
          <p className="text-xs text-zinc-600 truncate">
            {tx.category?.name}
            {tx.source !== "fatura" && tx.paymentMethod
              ? ` · ${tx.paymentMethod}`
              : ""}
          </p>
          {tx.source === "fatura" && (
            <span className="shrink-0 text-[10px] px-1.5 py-0.5 rounded-md bg-white/[0.06] text-zinc-500">
              💳 {tx.cardName || "Cartão"}
            </span>
          )}
        </div>
      </div>
      <span
        className={`text-sm font-semibold tabular-nums sensitive ${
          tx.type === "EXPENSE" ? "text-red-400" : "text-emerald-400"
        }`}
      >
        {tx.type === "EXPENSE" ? "−" : "+"}
        {formatCurrency(tx.amount)}
      </span>
    </div>
  );
}

function RecurringRow({ rec }: { rec: Recurring }) {
  return (
    <div className="flex items-center gap-3 py-2.5 px-1 hover:bg-white/[0.02] rounded-xl transition-colors -mx-1">
      <div className="w-9 h-9 rounded-xl bg-white/[0.04] border border-white/[0.04] flex items-center justify-center text-sm shrink-0">
        {rec.category?.emoji || "📅"}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-zinc-200 truncate">
          {rec.description || rec.category?.name || "Sem descrição"}
        </p>
        <p className="text-xs text-zinc-600">dia {rec.dayOfMonth}</p>
      </div>
      <span
        className={`text-sm font-semibold tabular-nums sensitive ${
          rec.type === "EXPENSE" ? "text-red-400" : "text-emerald-400"
        }`}
      >
        {rec.type === "EXPENSE" ? "−" : "+"}
        {formatCurrency(rec.amount)}
      </span>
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
        <span className="text-sm font-medium text-zinc-300">
          {budget.category?.emoji || ""} {budget.category?.name || "Geral"}
        </span>
        <span className={`text-xs tabular-nums sensitive ${textColor}`}>
          {formatCurrency(budget.spent)} / {formatCurrency(budget.limit)} (
          {budget.percentage}%)
        </span>
      </div>
      <div className="w-full h-2 bg-white/[0.04] rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-700 ease-out ${barColor}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function InstallmentCard({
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
        month: "short",
        year: "numeric",
      })
    : null;

  async function save() {
    setSaving(true);
    try {
      const body: { description?: string; paidCount?: number } = {};
      if (description.trim() && description.trim() !== plan.description)
        body.description = description.trim();
      if (paidCount !== plan.paidCount) body.paidCount = paidCount;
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
        `Excluir "${plan.description}" e todas as ${plan.count} parcelas?`
      )
    )
      return;
    await fetch(`/api/dashboard/installments/${plan.id}`, {
      method: "DELETE",
    });
    onChanged();
  }

  if (editing) {
    return (
      <div
        className="bg-white/[0.03] border border-white/[0.08] rounded-xl p-4 space-y-3"
        style={{ animation: "scale-in 0.2s ease-out" }}
      >
        <div>
          <label className="block text-[11px] text-zinc-500 mb-1.5">
            Descrição
          </label>
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-zinc-900 border border-white/[0.08] rounded-lg text-white focus:outline-none focus:border-emerald-500/50 focus:ring-1 focus:ring-emerald-500/20 transition-all"
          />
        </div>
        <div>
          <label className="block text-[11px] text-zinc-500 mb-1.5">
            Parcelas pagas: {paidCount} de {plan.count}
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
        <div className="flex justify-end gap-2 pt-1">
          <button
            onClick={() => {
              setEditing(false);
              setDescription(plan.description);
              setPaidCount(plan.paidCount);
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-zinc-400 hover:text-white hover:bg-white/[0.06] rounded-lg transition-colors"
          >
            <X size={13} /> Cancelar
          </button>
          <button
            onClick={save}
            disabled={saving}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-lg transition-colors"
          >
            <Check size={13} /> {saving ? "Salvando..." : "Salvar"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="group flex items-start gap-3 py-2">
      {/* Circular progress */}
      <div className="relative w-11 h-11 shrink-0">
        <svg className="w-11 h-11 -rotate-90" viewBox="0 0 36 36">
          <circle
            cx="18"
            cy="18"
            r="15.5"
            fill="none"
            strokeWidth="3"
            className="stroke-white/[0.06]"
          />
          <circle
            cx="18"
            cy="18"
            r="15.5"
            fill="none"
            strokeWidth="3"
            className="stroke-emerald-500"
            strokeDasharray={`${pct} ${100 - pct}`}
            pathLength={100}
            strokeLinecap="round"
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-[10px] font-bold text-zinc-400 tabular-nums">
          {plan.paidCount}/{plan.count}
        </span>
      </div>

      <div className="flex-1 min-w-0 pt-0.5">
        <div className="flex items-center gap-2">
          <p className="text-sm font-medium text-zinc-200 truncate">
            {plan.category?.emoji || "💳"} {plan.description}
          </p>
          <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
            <button
              onClick={() => setEditing(true)}
              className="p-1 text-zinc-600 hover:text-zinc-300 rounded transition-colors"
              aria-label="Editar"
            >
              <Pencil size={12} />
            </button>
            <button
              onClick={remove}
              className="p-1 text-zinc-600 hover:text-red-400 rounded transition-colors"
              aria-label="Excluir"
            >
              <Trash2 size={12} />
            </button>
          </div>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-zinc-600 mt-0.5">
          <span className="tabular-nums sensitive">
            {formatCurrency(plan.amountPerInstallment)}/mês
          </span>
          <span className="tabular-nums sensitive">
            Total: {formatCurrency(plan.totalAmount)}
          </span>
          {lastDate && <span>até {lastDate}</span>}
        </div>
      </div>
    </div>
  );
}
