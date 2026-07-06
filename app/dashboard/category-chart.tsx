"use client";

import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  Tooltip,
} from "recharts";

const COLORS = [
  "#3987e5",
  "#199e70",
  "#c98500",
  "#008300",
  "#9085e9",
  "#e66767",
  "#d55181",
  "#d95926",
];

interface CategoryData {
  name: string;
  emoji: string;
  amount: number;
}

function formatCurrency(value: number): string {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function CustomTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { payload: CategoryData; value: number }[];
}) {
  if (!active || !payload?.length) return null;
  const data = payload[0].payload;
  return (
    <div className="bg-zinc-900 border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-sm shadow-xl shadow-black/40">
      <p className="font-medium text-zinc-200">
        {data.emoji} {data.name}
      </p>
      <p className="text-zinc-400 tabular-nums">{formatCurrency(data.amount)}</p>
    </div>
  );
}

export function CategoryChart({ data }: { data: CategoryData[] }) {
  const total = data.reduce((sum, d) => sum + d.amount, 0);

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      <div className="relative w-44 h-44 shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              cx="50%"
              cy="50%"
              innerRadius={48}
              outerRadius={72}
              dataKey="amount"
              paddingAngle={2}
              strokeWidth={0}
            >
              {data.map((_, i) => (
                <Cell key={i} fill={COLORS[i % COLORS.length]} />
              ))}
            </Pie>
            <Tooltip content={<CustomTooltip />} />
          </PieChart>
        </ResponsiveContainer>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span className="text-[10px] text-zinc-600 uppercase tracking-wider font-medium">
            Total
          </span>
          <span className="text-sm font-bold text-white tabular-nums sensitive">
            {formatCurrency(total)}
          </span>
        </div>
      </div>

      <div className="flex-1 space-y-2.5 w-full">
        {data.map((item, i) => {
          const pct = total > 0 ? Math.round((item.amount / total) * 100) : 0;
          return (
            <div key={item.name} className="flex items-center gap-3 text-[13px]">
              <div
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: COLORS[i % COLORS.length] }}
              />
              <span className="flex-1 truncate text-zinc-300">
                {item.emoji} {item.name}
              </span>
              <span className="text-zinc-600 text-xs tabular-nums">
                {pct}%
              </span>
              <span className="text-zinc-400 font-medium min-w-[80px] text-right tabular-nums sensitive">
                {formatCurrency(item.amount)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
