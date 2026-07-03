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
    <div className="bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm shadow-xl">
      <p className="font-medium mb-1">Dia {label}</p>
      {income > 0 && (
        <p className="text-emerald-400">+ {formatCurrency(income)}</p>
      )}
      {expense > 0 && (
        <p className="text-red-400">- {formatCurrency(expense)}</p>
      )}
      {income === 0 && expense === 0 && (
        <p className="text-zinc-500">Sem movimentações</p>
      )}
    </div>
  );
}

export function DailyChart({ data }: { data: DailyData[] }) {
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 4, right: 4, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
          <XAxis
            dataKey="day"
            tick={{ fill: "#71717a", fontSize: 11 }}
            axisLine={{ stroke: "#3f3f46" }}
            tickLine={false}
            interval="preserveStartEnd"
          />
          <YAxis
            tick={{ fill: "#71717a", fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            tickFormatter={formatShort}
          />
          <Tooltip content={<CustomTooltip />} cursor={{ fill: "#27272a", opacity: 0.4 }} />
          <Bar dataKey="income" fill="#10b981" radius={[3, 3, 0, 0]} maxBarSize={14} />
          <Bar dataKey="expense" fill="#ef4444" radius={[3, 3, 0, 0]} maxBarSize={14} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
