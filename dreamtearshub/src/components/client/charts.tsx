"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const vnd = new Intl.NumberFormat("vi-VN");

function short(value: number) {
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(1).replace(".0", "")} tỷ`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(".0", "")}tr`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}k`;
  return String(value);
}

type Point = { label: string; value: number; secondary?: number };

function ChartTooltip({
  active,
  payload,
  label,
  money,
  unit,
}: {
  active?: boolean;
  payload?: { value: number; dataKey: string }[];
  label?: string;
  money?: boolean;
  unit?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-sm bg-ink px-3.5 py-2.5 text-xs text-white shadow-lg">
      <p className="text-white/60">{label}</p>
      <p className="num mt-0.5 text-sm font-semibold">
        {money ? `${vnd.format(payload[0].value)} ₫` : `${vnd.format(payload[0].value)}${unit ? ` ${unit}` : ""}`}
      </p>
      {payload[1] ? <p className="num text-white/60">{vnd.format(payload[1].value)} đơn</p> : null}
    </div>
  );
}

export function RevenueChart({ data, height = 240 }: { data: Point[]; height?: number }) {
  return (
    <div style={{ height }} className="num -ml-2">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#141414" stopOpacity={0.14} />
              <stop offset="100%" stopColor="#141414" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="#f0f0f0" />
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 11, fill: "#adadad" }}
            interval="preserveStartEnd"
            minTickGap={24}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={48}
            tick={{ fontSize: 11, fill: "#adadad" }}
            tickFormatter={short}
          />
          <Tooltip content={<ChartTooltip money />} cursor={{ stroke: "#e0e0e0" }} />
          <Area
            type="monotone"
            dataKey="value"
            stroke="#141414"
            strokeWidth={2}
            fill="url(#rev)"
            activeDot={{ r: 4, fill: "#141414", stroke: "#fff", strokeWidth: 2 }}
            animationDuration={700}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CountBarChart({ data, height = 220, unit = "đơn" }: { data: Point[]; height?: number; unit?: string }) {
  return (
    <div style={{ height }} className="num -ml-2">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="#f0f0f0" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "#adadad" }} interval="preserveStartEnd" minTickGap={16} />
          <YAxis tickLine={false} axisLine={false} width={32} allowDecimals={false} tick={{ fontSize: 11, fill: "#adadad" }} />
          <Tooltip content={<ChartTooltip unit={unit} />} cursor={{ fill: "#f3f3f3" }} />
          <Bar dataKey="value" fill="#141414" radius={[6, 6, 6, 6]} maxBarSize={22} animationDuration={600} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
