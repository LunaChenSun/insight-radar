"use client";

import Link from "next/link";
import { Activity, ArrowRight, BellRing, FileText, Flame, RadioTower } from "lucide-react";
import { formatNumber } from "@/lib/client/format";
import { Card, Skeleton } from "@/components/ui";

export interface DashboardStats {
  eventCount: number | null;
  itemCount: number | null;
  negativeRatio: number | null;
  activeSourceCount: number | null;
  alertCount: number | null;
}

export interface DashboardStatLinks {
  events: string;
  items: string;
  negative: string;
  sources: string;
  alerts: string;
}

export function StatsCards({ stats, loading, links }: { stats: DashboardStats; loading: boolean; links: DashboardStatLinks }) {
  const negativePercent = stats.negativeRatio === null ? 0 : Math.max(0, Math.min(100, stats.negativeRatio * 100));
  const cards = [
    {
      key: "events",
      label: "热点事件",
      value: formatNumber(stats.eventCount),
      note: "当前筛选范围内",
      icon: Flame,
      className: "bg-blue-50 text-blue-600",
      accentClass: "bg-gradient-to-r from-brand-500 to-blue-400",
      href: links.events,
    },
    {
      key: "items",
      label: "信息总量",
      value: formatNumber(stats.itemCount),
      note: "去重后的有效条目",
      icon: FileText,
      className: "bg-cyan-50 text-cyan-600",
      accentClass: "bg-gradient-to-r from-cyan-500 to-sky-400",
      href: links.items,
    },
    {
      key: "negative",
      label: "负面信息占比",
      value: stats.negativeRatio === null ? "—" : `${formatNumber(stats.negativeRatio * 100, 1)}%`,
      note: "基于词典情感分析",
      icon: Activity,
      className: "bg-rose-50 text-rose-600",
      accentClass: "bg-gradient-to-r from-rose-500 to-amber-400",
      href: links.negative,
      showRatioBar: true,
    },
  ];
  return (
    <section className="mb-5 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4" aria-label="舆情核心指标">
      {cards.map((card) => {
        const Icon = card.icon;
        return <Link key={card.label} href={card.href} aria-label={`查看${card.label}明细`} className="group block min-w-0 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2">
          <Card className="relative flex h-full flex-col overflow-hidden p-4 transition-colors group-hover:border-brand-200 group-hover:bg-brand-50/30 sm:p-5">
            <span className={`pointer-events-none absolute inset-x-0 top-0 h-1 ${card.accentClass}`} aria-hidden="true" />
            <div className="flex items-start justify-between gap-2 pt-0.5"><p className="text-xs font-medium text-slate-500">{card.label}</p><span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${card.className}`}><Icon className="h-4 w-4" aria-hidden="true" /></span></div>
            {loading ? <Skeleton className="mt-2 h-8 w-20" /> : <>
              <p className="mt-1 text-2xl font-bold tracking-tight text-ink sm:text-[28px]">{card.value}</p>
              {card.showRatioBar && <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
                <div className="h-full rounded-full bg-gradient-to-r from-rose-500 to-amber-400 transition-all" style={{ width: `${negativePercent}%` }} />
              </div>}
            </>}
            <div className="mt-auto flex items-center justify-between gap-2 pt-2"><p className="truncate text-[10px] text-slate-400 sm:text-[11px]">{card.note}</p><ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-brand-600" aria-hidden="true" /></div>
          </Card>
        </Link>;
      })}
      <Card className="relative flex h-full flex-col overflow-hidden p-4 sm:p-5">
        <span className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-amber-500 to-emerald-400" aria-hidden="true" />
        <div className="flex items-start justify-between gap-2 pt-0.5"><p className="text-xs font-medium text-slate-500">监测与风险</p><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600"><BellRing className="h-4 w-4" aria-hidden="true" /></span></div>
        {loading ? <Skeleton className="mt-2 h-8 w-24" /> : <div className="mt-2 grid grid-cols-2 gap-2">
          <Link href={links.sources} aria-label="查看活跃来源" className="group min-w-0 rounded-xl bg-slate-50/80 px-3 py-2 transition-colors hover:bg-emerald-50/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
            <p className="flex items-center gap-1.5 text-xl font-bold tracking-tight text-ink sm:text-2xl"><RadioTower className="hidden h-4 w-4 shrink-0 text-emerald-500 sm:block" aria-hidden="true" />{formatNumber(stats.activeSourceCount)}</p>
            <p className="mt-1 flex items-center gap-1 text-[10px] text-slate-500">活跃来源<ArrowRight className="h-3 w-3 shrink-0 text-slate-300 group-hover:text-brand-600" aria-hidden="true" /></p>
          </Link>
          <Link href={links.alerts} aria-label="查看未确认预警" className="group min-w-0 rounded-xl bg-slate-50/80 px-3 py-2 transition-colors hover:bg-rose-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
            <p className="text-xl font-bold tracking-tight text-ink sm:text-2xl">{formatNumber(stats.alertCount)}</p>
            <p className="mt-1 flex items-center gap-1 text-[10px] text-slate-500">未确认预警<ArrowRight className="h-3 w-3 shrink-0 text-slate-300 group-hover:text-brand-600" aria-hidden="true" /></p>
          </Link>
        </div>}
        <p className="mt-auto truncate pt-2 text-[10px] text-slate-400 sm:text-[11px]">全局运行与待处置情况</p>
      </Card>
    </section>
  );
}
