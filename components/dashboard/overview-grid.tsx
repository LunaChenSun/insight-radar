"use client";

import type { ReactNode } from "react";
import { formatDateTime, formatNumber } from "@/lib/client/format";
import type { SentimentStats, SourceStats, TrendPoint } from "@/lib/client/types";
import { OverviewTrendChart, SentimentDonut, SourceBarChart } from "@/components/charts";
import { ErrorState, Panel, Skeleton } from "@/components/ui";

interface Loadable<T> {
  data: T | null | undefined;
  loading: boolean;
  error: Error | null | undefined;
  refetch: () => void;
}

function ChartLoading() {
  return <div role="status" aria-label="正在加载图表"><Skeleton className="h-[250px] w-full rounded-xl" /></div>;
}

function ChartBody<T>({ state, children }: { state: Loadable<T>; children: (data: T) => ReactNode }) {
  if (state.loading && !state.data) return <ChartLoading />;
  if (state.error && !state.data) return <ErrorState error={state.error} onRetry={state.refetch} compact />;
  return <>{state.error && <div className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">图表刷新失败，当前为最近成功加载的数据。</div>}{state.data ? children(state.data) : null}</>;
}

function TrendTable({ data }: { data: TrendPoint[] }) {
  if (!data.length) return null;
  return <details className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
    <summary className="rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">查看趋势数据表</summary>
    <div className="mt-2 max-h-64 overflow-auto"><table className="w-full border-collapse text-left"><caption className="sr-only">各时段信息总量与负面信息量</caption><thead><tr className="text-slate-400"><th scope="col" className="py-1.5 pr-2 font-medium">时间</th><th scope="col" className="px-2 py-1.5 font-medium">信息总量</th><th scope="col" className="py-1.5 pl-2 font-medium">负面信息</th></tr></thead><tbody>{data.map((point) => <tr key={point.time} className="border-t border-slate-200/70"><td className="py-1.5 pr-2">{formatDateTime(point.time)}</td><td className="px-2 py-1.5">{formatNumber(point.total)}</td><td className="py-1.5 pl-2">{formatNumber(point.negative)}</td></tr>)}</tbody></table></div>
  </details>;
}

export function OverviewGrid({ trend, sentiment, sources }: { trend: Loadable<TrendPoint[]>; sentiment: Loadable<SentimentStats>; sources: Loadable<SourceStats> }) {
  return (
    <section className="mb-5 grid min-w-0 gap-5 xl:grid-cols-3" aria-label="舆情统计图表">
      <Panel title="信息传播趋势" description="按小时统计；超过 7 天的自定义范围按天聚合" className="xl:col-span-2"
        action={<div className="hidden items-center gap-3 text-[10px] text-slate-400 sm:flex"><span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-blue-500" />信息总量</span><span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-rose-400" />负面信息</span></div>}>
        <ChartBody state={trend}>{(data) => <><OverviewTrendChart data={data} /><TrendTable data={data} /></>}</ChartBody>
      </Panel>
      <Panel title="情感分布" description="正面、中性与负面信息占比">
        <ChartBody state={sentiment}>{(data) => <SentimentDonut stats={data} />}</ChartBody>
      </Panel>
      <Panel title="来源与平台分布" description="有效条目按采集来源与所属平台统计" className="xl:col-span-3" contentClassName="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_220px]">
        <ChartBody state={sources}>{(data) => <>
          <div className="min-w-0"><SourceBarChart data={data.sources} />
            {data.sources.length > 0 && <details className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600"><summary className="rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">查看来源数据表</summary><div className="mt-2 max-h-56 overflow-auto"><table className="w-full text-left"><caption className="sr-only">各来源信息量</caption><thead><tr className="text-slate-400"><th scope="col" className="py-1.5 font-medium">来源</th><th scope="col" className="py-1.5 font-medium">平台</th><th scope="col" className="py-1.5 text-right font-medium">信息量</th></tr></thead><tbody>{data.sources.map((source) => <tr key={`${source.name}-${source.platform}`} className="border-t border-slate-200/70"><td className="py-1.5 pr-2">{source.name}</td><td className="py-1.5 pr-2">{source.platform}</td><td className="py-1.5 text-right">{formatNumber(source.count)}</td></tr>)}</tbody></table></div></details>}
          </div>
          <aside className="min-w-0 rounded-xl bg-slate-50/80 p-4" aria-label="平台信息量"><h3 className="text-xs font-semibold text-slate-700">平台信息量</h3>{data.platforms.length ? <ul className="mt-3 space-y-3">{data.platforms.map((platform) => { const total = data.platforms.reduce((sum, item) => sum + item.count, 0); const percent = total ? platform.count / total * 100 : 0; return <li key={platform.name}><div className="flex items-center justify-between gap-2 text-xs"><span className="truncate text-slate-600">{platform.name}</span><span className="shrink-0 font-medium text-slate-700">{formatNumber(platform.count)}</span></div><div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-cyan-500" style={{ width: `${percent}%` }} /></div><p className="mt-1 text-[10px] text-slate-400">{formatNumber(percent, 1)}%</p></li>; })}</ul> : <p className="mt-3 text-xs leading-5 text-slate-400">当前范围内暂无平台数据</p>}</aside>
        </>}</ChartBody>
      </Panel>
    </section>
  );
}
