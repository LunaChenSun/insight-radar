"use client";

import { useId } from "react";
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { formatDateTime, formatNumber, sentimentMeta } from "@/lib/client/format";
import type { EventTrendPoint, HeatExplanation, SentimentStats, SourceCount, TrendPoint } from "@/lib/client/types";
import { EmptyState } from "./ui";

const axisStyle = { fontSize: 11, fill: "var(--chart-axis, #8490a3)" };
const axisStrongStyle = { fontSize: 11, fill: "var(--chart-axis-strong, #5c6b82)" };
const gridColor = "var(--chart-grid, #edf1f6)";
const tooltipStyle = { border: "1px solid var(--chart-tooltip-border, #e8edf4)", background: "var(--chart-tooltip-bg, rgba(255,255,255,.97))", fontSize: 12, color: "var(--foreground, #17233c)" };
const tooltipLabelStyle = { color: "var(--chart-tooltip-label, #64748b)", marginBottom: 6 };

function ChartEmpty() {
  return <EmptyState compact title="暂无趋势数据" description="当前筛选范围内还没有形成可统计的数据" />;
}

export function OverviewTrendChart({ data }: { data: TrendPoint[] }) {
  const id = useId().replace(/:/g, "");
  if (!data.length) return <ChartEmpty />;
  const formatted = data.map((point) => ({ ...point, label: formatDateTime(point.time) }));
  return (
    <div className="h-[280px] w-full min-w-0" role="img" aria-label="舆情信息量与负面信息量趋势图">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={formatted} margin={{ top: 12, right: 8, left: -20, bottom: 0 }}>
          <defs>
            <linearGradient id={`total-${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#2878f0" stopOpacity={0.22} /><stop offset="100%" stopColor="#2878f0" stopOpacity={0.01} /></linearGradient>
            <linearGradient id={`negative-${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#e45656" stopOpacity={0.12} /><stop offset="100%" stopColor="#e45656" stopOpacity={0} /></linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke={gridColor} strokeDasharray="3 3" />
          <XAxis dataKey="label" tick={axisStyle} tickLine={false} axisLine={false} minTickGap={38} dy={8} />
          <YAxis tick={axisStyle} tickLine={false} axisLine={false} allowDecimals={false} width={46} padding={{ top: 10, bottom: 0 }} />
          <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} formatter={(value, name) => [formatNumber(Number(value)), name === "total" ? "信息总量" : "负面信息"]} />
          <Area type="monotone" dataKey="total" name="total" stroke="#2878f0" strokeWidth={2.2} fill={`url(#total-${id})`} activeDot={{ r: 4, strokeWidth: 2, fill: "white" }} />
          <Area type="monotone" dataKey="negative" name="negative" stroke="#e45656" strokeWidth={1.7} fill={`url(#negative-${id})`} activeDot={{ r: 3, strokeWidth: 2, fill: "white" }} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function EventTrendChart({ data }: { data: EventTrendPoint[] }) {
  const id = useId().replace(/:/g, "");
  if (!data.length) return <ChartEmpty />;
  const formatted = data.map((point) => ({ ...point, label: formatDateTime(point.time) }));
  return (
    <div className="h-[290px] w-full min-w-0" role="img" aria-label="事件条目数量与热度趋势图">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={formatted} margin={{ top: 12, right: 0, left: -20, bottom: 0 }}>
          <defs><linearGradient id={`event-${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#2878f0" stopOpacity={0.2} /><stop offset="1" stopColor="#2878f0" stopOpacity={0} /></linearGradient></defs>
          <CartesianGrid vertical={false} stroke={gridColor} strokeDasharray="3 3" />
          <XAxis dataKey="label" tick={axisStyle} tickLine={false} axisLine={false} minTickGap={38} dy={8} />
          <YAxis yAxisId="items" tick={axisStyle} tickLine={false} axisLine={false} allowDecimals={false} width={44} padding={{ top: 10, bottom: 0 }} />
          <YAxis yAxisId="heat" orientation="right" domain={[0, 100]} tick={axisStyle} tickLine={false} axisLine={false} width={36} padding={{ top: 10, bottom: 0 }} />
          <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} formatter={(value, name) => [formatNumber(Number(value), 1), name === "heatScore" ? "热度" : "条目数"]} />
          <Area yAxisId="items" type="monotone" dataKey="itemCount" name="itemCount" stroke="#2878f0" strokeWidth={2} fill={`url(#event-${id})`} />
          <Line yAxisId="heat" type="monotone" dataKey="heatScore" name="heatScore" stroke="#f0a33a" strokeWidth={2.2} dot={false} activeDot={{ r: 4 }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SentimentDonut({ stats, centerLabel = "信息总量" }: { stats: SentimentStats; centerLabel?: string }) {
  const data = (["positive", "neutral", "negative"] as const).map((key) => ({ key, name: sentimentMeta[key].label, value: stats[key] || 0, color: sentimentMeta[key].color }));
  const total = data.reduce((sum, item) => sum + item.value, 0);
  if (!total) return <EmptyState compact title="暂无情感数据" description="完成情感分析后，将在这里展示分布" />;
  return (
    <div className="min-w-0">
      <div className="relative h-[205px] w-full" role="img" aria-label={`情感分布：正面 ${stats.positive} 条，中性 ${stats.neutral} 条，负面 ${stats.negative} 条`}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={62} outerRadius={82} paddingAngle={3} cornerRadius={5} stroke="none">
              {data.map((item) => <Cell key={item.key} fill={item.color} />)}
            </Pie>
            <Tooltip contentStyle={tooltipStyle} formatter={(value, name) => [`${formatNumber(Number(value))} 条`, name]} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-bold tracking-tight text-ink">{formatNumber(total)}</span><span className="mt-1 text-[10px] text-slate-400">{centerLabel}</span>
        </div>
      </div>
      <div className="mt-1 grid grid-cols-3 gap-2">
        {data.map((item) => <div key={item.key} className="min-w-0 text-center">
          <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: item.color }} />{item.name}</div>
          <p className="mt-1.5 text-sm font-semibold text-slate-700">{total ? Math.round(item.value / total * 100) : 0}<span className="ml-0.5 text-[10px] font-normal text-slate-400">%</span></p>
          <p className="mt-0.5 text-[10px] text-slate-400">{formatNumber(item.value)} 条</p>
        </div>)}
      </div>
    </div>
  );
}

export function SourceBarChart({ data }: { data: SourceCount[] }) {
  if (!data.length) return <EmptyState compact title="暂无来源数据" description="当前范围内没有可统计的信息来源" />;
  const formatted = data.slice(0, 7).map((item) => {
    const compact = item.name.replace(/\s*·\s*/g, "·");
    return { ...item, shortName: compact.length > 9 ? `${compact.slice(0, 9)}…` : compact };
  });
  return (
    <div className="h-[280px] w-full min-w-0" role="img" aria-label="信息来源条目数量分布图">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={formatted} layout="vertical" margin={{ top: 0, right: 26, left: 0, bottom: 0 }}>
          <CartesianGrid horizontal={false} stroke={gridColor} strokeDasharray="3 3" />
          <XAxis type="number" tick={axisStyle} tickLine={false} axisLine={false} allowDecimals={false} />
          <YAxis type="category" dataKey="shortName" tick={axisStrongStyle} tickLine={false} axisLine={false} width={124} />
          <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} labelFormatter={(_, payload) => payload[0]?.payload?.name || ""} formatter={(value) => [`${formatNumber(Number(value))} 条`, "信息量"]} />
          <Bar dataKey="count" fill="#5b91ed" radius={[0, 5, 5, 0]} barSize={16} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function HeatCompositionChart({ explanation }: { explanation: HeatExplanation }) {
  const data = [
    { name: "条目活跃", score: Number(explanation.itemScore || 0), weight: "40%" },
    { name: "来源广度", score: Number(explanation.sourceScore || 0), weight: "25%" },
    { name: "平台覆盖", score: Number(explanation.platformScore || 0), weight: "20%" },
    { name: "时间衰减", score: Number(explanation.timeScore || 0), weight: "15%" },
  ];
  if (!data.some((item) => item.score > 0)) return <EmptyState compact title="暂无热度构成" description="热度计算完成后将展示各维度得分" />;
  return (
    <div className="h-[220px] w-full min-w-0" role="img" aria-label="事件热度四维构成图">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 20, left: 0, bottom: 0 }}>
          <CartesianGrid horizontal={false} stroke={gridColor} strokeDasharray="3 3" />
          <XAxis type="number" domain={[0, 100]} tick={axisStyle} tickLine={false} axisLine={false} />
          <YAxis type="category" dataKey="name" tick={axisStrongStyle} tickLine={false} axisLine={false} width={70} />
          <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} formatter={(value, _, item) => [`${formatNumber(Number(value), 1)} 分`, `分项得分 · 权重 ${item.payload.weight}`]} />
          <Bar dataKey="score" fill="#2878f0" radius={[0, 5, 5, 0]} barSize={18} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
