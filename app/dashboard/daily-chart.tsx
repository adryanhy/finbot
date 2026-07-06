"use client";

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";

interface DailyData {
  day: string;
  expense: number;
  income: number;
}

function formatCurrency(value: number): string {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function formatShort(value: number): string {
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`;
  return String(value);
}

function CustomTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: { dataKey: string; value: number }[];
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  const expense = payload.find((p) => p.dataKey === "expense")?.value || 0;
  const income = payload.find((p) => p.dataKey === "income")?.value || 0;
  return (
    <div className="bg-zinc-900 border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-sm shadow-xl shadow-black/40">
      <p className="font-medium text-zinc-200 mb-1">Dia {label}</p>
      {income > 0 && (
        <p className="text-emerald-400 tabular-nums">+ {formatCurrency(income)}</p>
      )}
      {expense > 0 && (
        <p className="text-red-400 tabular-nums">&minus; {formatCurrency(expense)}</p>
      )}
      {income === 0 && expense === 0 && (
        <p className="text-zinc-600">Sem movimentações</p>
      )}
    </div>
  );
}

export function DailyChart({ data }: { data: DailyData[] }) {
  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          margin={{ top: 4, right: 4, left: -12, bottom: 0 }}
        >
          <CartesianGrid
            strokeDasharray="3 3"
            stroke="rgba(255,255,255,0.04)"
            vertical={false}
          />
          <XAxis
            dataKey="day"
            tick={{ fill: "#52525b", fontSize: 11 }}
            axisLine={{ stroke: "rgba(255,255,255,0.06)" }}
            tickLine={false}
            interval="preserveStartEnd"
          />
          <YAxis
            tick={{ fill: "#52525b", fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            tickFormatter={formatShort}
          />
          <Tooltip
            content={<CustomTooltip />}
            cursor={{ fill: "rgba(255,255,255,0.03)" }}
          />
          <Bar
            dataKey="income"
            fill="#10b981"
            radius={[3, 3, 0, 0]}
            maxBarSize={12}
          />
          <Bar
            dataKey="expense"
            fill="#ef4444"
            radius={[3, 3, 0, 0]}
            maxBarSize={12}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
