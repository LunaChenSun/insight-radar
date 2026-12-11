"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, FileText, Flame, Layers3, RadioTower, RefreshCw } from "lucide-react";
import { useApi, useOnlineStatus, useRealtime } from "@/lib/client/api";
import { formatDateTime, formatNumber, sentimentMeta } from "@/lib/client/format";
import type { EventDetail, EventTrendPoint, HeatExplanation, SourceCount } from "@/lib/client/types";
import { EventTrendChart, HeatCompositionChart, SentimentDonut, SourceBarChart } from "@/components/charts";
import { Badge, Button, Card, EmptyState, ErrorState, Panel, Skeleton } from "@/components/ui";
import { DataNotice, OfflineBanner, PageHeader, StreamStatusBadge, UpdatedAt } from "@/components/status";
import { EventItems } from "./event-items";

function DetailLoading() {
  return <div role="status" aria-label="正在加载事件详情"><Skeleton className="h-5 w-28" /><Skeleton className="mt-6 h-9 w-3/4" /><Skeleton className="mt-3 h-5 w-full" /><div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">{[0, 1, 2, 3].map((item) => <Skeleton key={item} className="h-24" />)}</div><div className="mt-5 grid gap-5 xl:grid-cols-2"><Skeleton className="h-[360px]" /><Skeleton className="h-[360px]" /></div></div>;
}

function HeatDetails({ explanation }: { explanation: HeatExplanation }) {
  const rows = [
    { label: "条目活跃", score: explanation.itemScore, weight: "40%", count: explanation.itemCount60m, unit: "条 / 60 分钟" },
    { label: "来源广度", score: explanation.sourceScore, weight: "25%", count: explanation.sourceCount6h, unit: "个 / 6 小时" },
    { label: "平台覆盖", score: explanation.platformScore, weight: "20%", count: explanation.platformCount24h, unit: "个 / 24 小时" },
    { label: "时间衰减", score: explanation.timeScore, weight: "15%", count: explanation.itemCount24h, unit: "条 / 24 小时" },
  ];
  return <div className="mt-2">
    <dl className="grid grid-cols-2 gap-2">{rows.map((row) => <div key={row.label} className="min-w-0 rounded-xl bg-slate-50 p-3"><dt className="text-[11px] text-slate-500">{row.label} · 权重 {row.weight}</dt><dd className="mt-1 text-sm font-semibold text-slate-700">{formatNumber(row.score, 1)} <span className="text-[10px] font-normal text-slate-400">分</span></dd><dd className="mt-0.5 text-[10px] text-slate-400">{formatNumber(row.count)} {row.unit}</dd></div>)}</dl>
    {Array.isArray(explanation.explanation) && explanation.explanation.length > 0 && <details className="mt-3 rounded-lg border border-slate-100 px-3 py-2 text-xs text-slate-600"><summary className="rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">查看热度计算说明</summary><ul className="mt-2 list-disc space-y-1 pl-4 leading-5">{explanation.explanation.map((line, index) => <li key={index}>{String(line)}</li>)}</ul></details>}
  </div>;
}

function EventTrendTable({ data }: { data: EventTrendPoint[] }) {
  if (!data.length) return null;
  return <details className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600"><summary className="rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">查看事件趋势数据表</summary><div className="mt-2 max-h-64 max-w-full overflow-auto"><table className="w-full min-w-[430px] text-left"><caption className="sr-only">事件逐小时条目、来源和热度</caption><thead><tr className="text-slate-400"><th scope="col" className="py-1.5 pr-3 font-medium">时间</th><th scope="col" className="px-3 py-1.5 font-medium">条目</th><th scope="col" className="px-3 py-1.5 font-medium">来源</th><th scope="col" className="py-1.5 pl-3 font-medium">热度</th></tr></thead><tbody>{data.map((point) => <tr key={point.bucketStart} className="border-t border-slate-200/70"><td className="py-1.5 pr-3">{formatDateTime(point.time)}</td><td className="px-3 py-1.5">{formatNumber(point.itemCount)}</td><td className="px-3 py-1.5">{formatNumber(point.sourceCount)}</td><td className="py-1.5 pl-3">{formatNumber(point.heatScore, 1)}</td></tr>)}</tbody></table></div></details>;
}

function SourceTable({ data }: { data: SourceCount[] }) {
  if (!data.length) return null;
  return <details className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600"><summary className="rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">查看来源数据表</summary><table className="mt-2 w-full text-left"><caption className="sr-only">事件来源信息量</caption><thead><tr className="text-slate-400"><th scope="col" className="py-1.5 font-medium">来源</th><th scope="col" className="py-1.5 text-right font-medium">条目</th></tr></thead><tbody>{data.map((source) => <tr key={`${source.name}-${source.platform}`} className="border-t border-slate-200/70"><td className="py-1.5 pr-2">{source.name}<span className="ml-1 text-[10px] text-slate-400">{source.platform}</span></td><td className="py-1.5 text-right">{formatNumber(source.count)}</td></tr>)}</tbody></table></details>;
}

export function EventDetailView({ id }: { id: string }) {
  const [refreshKey, setRefreshKey] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const online = useOnlineStatus();
  const { data: event, asOf, loading, error, refetch } = useApi<EventDetail>(`/api/v1/events/${encodeURIComponent(id)}`, undefined, refreshKey);
  const refresh = useCallback(() => setRefreshKey((value) => value + 1), []);
  const { status: streamStatus, reconnect } = useRealtime(useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(refresh, 1500);
  }, [refresh]));
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  if (loading && !event) return <DetailLoading />;
  if (!event) return <Card><ErrorState error={error || "热点事件不存在或已删除"} onRetry={refetch} /><div className="pb-6 text-center"><Link href="/" className="rounded text-sm font-medium text-brand-600 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">返回舆情总览</Link></div></Card>;

  const sentiment = { positive: event.positiveCount, neutral: event.neutralCount, negative: event.negativeCount };
  const insufficient = event.itemCount <= 1;
  const metrics = [
    { label: "综合热度", value: formatNumber(event.heatScore, 1), suffix: "/ 100", icon: Flame, iconClass: "bg-amber-50 text-amber-600" },
    { label: "关联信息", value: formatNumber(event.itemCount), suffix: "条", icon: FileText, iconClass: "bg-blue-50 text-blue-600" },
    { label: "独立来源", value: formatNumber(event.sourceCount), suffix: "个", icon: RadioTower, iconClass: "bg-emerald-50 text-emerald-600" },
    { label: "覆盖平台", value: formatNumber(event.platformCount), suffix: "个", icon: Layers3, iconClass: "bg-violet-50 text-violet-600" },
  ];
  return (
    <>
      <div className="mb-4"><Link href="/" className="inline-flex items-center gap-1.5 rounded-lg px-1 py-1 text-xs font-medium text-slate-500 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"><ArrowLeft className="h-4 w-4" />返回总览</Link></div>
      {!online && <OfflineBanner />}
      <DataNotice status={event.dataStatus} onRetry={refresh} />
      {error && <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700" role="alert">事件刷新失败，当前展示最近一次成功加载的数据。<button type="button" onClick={refetch} className="ml-1 rounded underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500">重试</button></div>}
      <div className="[&_h2]:break-words"><PageHeader eyebrow="EVENT DETAIL" title={event.title} description={event.summary || "查看该事件的传播趋势、来源构成与关联信息。"}
        status={<div className="flex flex-wrap gap-2"><Badge className={sentimentMeta[event.sentimentLabel].className} dot>{sentimentMeta[event.sentimentLabel].label}</Badge><StreamStatusBadge status={streamStatus} onRetry={reconnect} /></div>}
        actions={<><UpdatedAt asOf={asOf} /><Button size="sm" onClick={refresh}><RefreshCw className="h-3.5 w-3.5" />刷新</Button></>} /></div>
      {event.keywords.length > 0 && <div className="mb-5 flex flex-wrap gap-2" aria-label="事件关键词">{event.keywords.map((keyword) => <Badge key={keyword} className="bg-blue-50 text-blue-700 ring-blue-600/10">#{keyword}</Badge>)}</div>}
      <Card className="mb-5 grid grid-cols-2 overflow-hidden sm:grid-cols-4" aria-label="事件核心指标">
        {metrics.map((metric, index) => { const Icon = metric.icon; return <div key={metric.label} className={`min-w-0 p-4 sm:p-5 ${index % 2 === 0 ? "border-r border-slate-100" : ""} ${index < 2 ? "border-b border-slate-100 sm:border-b-0" : ""} ${index === 1 ? "sm:border-r" : ""} ${index === 2 ? "sm:border-r" : ""}`}><div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500"><span>{metric.label}</span><span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${metric.iconClass}`}><Icon className="h-3.5 w-3.5" aria-hidden="true" /></span></div><p className="mt-2 truncate text-2xl font-bold tracking-tight text-ink">{metric.value}<span className="ml-1 text-[11px] font-normal text-slate-400">{metric.suffix}</span></p></div>; })}
      </Card>
      <div className="mb-5 flex flex-wrap gap-x-5 gap-y-2 text-[11px] text-slate-400"><span>首次发现：{formatDateTime(event.firstSeenAt, true)}</span><span>最近更新：{formatDateTime(event.lastSeenAt, true)}</span><span>聚类版本：{event.clusterVersion}</span></div>
      {insufficient && <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-800" role="status">
        当前事件只有 1 条关联信息，尚不足以形成传播趋势和来源分布。下方保留热度构成与信息原文，避免用单条样本过度解读。
      </div>}
      <section className="mb-5 grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(320px,0.85fr)_minmax(0,1.15fr)]" aria-label="事件热度与趋势">
        <Panel title="热度构成" description="综合条目活跃、来源广度、平台覆盖和时间衰减，满分 100"><HeatCompositionChart explanation={event.heatExplanation} /><HeatDetails explanation={event.heatExplanation} /></Panel>
        {insufficient ? <Panel title="事件演进趋势" description="至少需要 2 条关联信息才能判断传播变化">
          <EmptyState compact title="样本不足，暂不生成趋势" description="更多媒体或账号报道同一事件后，这里会展示逐小时条目量与热度变化。" />
        </Panel> : <Panel title="事件演进趋势" description="逐小时展示关联条目数量与历史热度">
          {event.trend.some((point) => !point.dataComplete) && <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-[11px] text-amber-700">部分时段数据不完整，请结合采集状态解读趋势。</p>}
          <EventTrendChart data={event.trend} /><EventTrendTable data={event.trend} />
        </Panel>}
      </section>
      {!insufficient && <section className="mb-5 grid min-w-0 items-start gap-5 xl:grid-cols-2" aria-label="事件情感与来源">
        <Panel title="事件情感分布" description="按事件内有效条目的情感分析结果汇总"><SentimentDonut stats={sentiment} centerLabel="关联条目" /></Panel>
        <Panel title="事件来源分布" description="各独立来源贡献的有效条目数量"><SourceBarChart data={event.sourceDistribution} /><SourceTable data={event.sourceDistribution} /></Panel>
      </section>}
      <EventItems items={event.items} />
    </>
  );
}
