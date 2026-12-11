"use client";

import Link from "next/link";
import { ArrowRight, BellRing, Layers } from "lucide-react";
import { formatDateTime, formatNumber, severityMeta } from "@/lib/client/format";
import type { StoryCluster } from "@/lib/client/story-types";
import type { AlertItem } from "@/lib/client/types";
import { Badge, EmptyState, ErrorState, Panel, Skeleton, cn } from "@/components/ui";

export function LatestAlerts({ data, loading, error, onRetry }: { data: AlertItem[] | null; loading: boolean; error: Error | null; onRetry: () => void }) {
  const alerts = data?.slice(0, 6) || [];
  return (
    <Panel title="最新预警" description="未确认风险信号，按触发时间排序" action={<Link href="/alerts" className="inline-flex items-center gap-1 rounded text-xs font-medium text-brand-600 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">全部预警<ArrowRight className="h-3.5 w-3.5" /></Link>} contentClassName="!p-0">
      {loading && !data ? <div className="space-y-5 p-5" role="status" aria-label="正在加载预警">{[0, 1, 2, 3].map((item) => <div key={item}><Skeleton className="h-4 w-20" /><Skeleton className="mt-2 h-5 w-full" /><Skeleton className="mt-2 h-3 w-1/2" /></div>)}</div>
        : error && !data ? <ErrorState error={error} onRetry={onRetry} compact />
          : !alerts.length ? <EmptyState compact title="暂无未确认预警" description="规则触发后，新的风险信号会显示在这里" />
            : <div>
              {error && <div className="bg-rose-50 px-4 py-2 text-xs text-rose-700" role="alert">预警刷新失败，显示最近成功加载的数据。</div>}
              <ul className="divide-y divide-slate-100">
                {alerts.map((alert) => {
                  const severity = severityMeta[alert.severity] || severityMeta.info;
                  const message = typeof alert.explanation.message === "string" ? alert.explanation.message : null;
                  return <li key={alert.id} className="p-4 transition-colors hover:bg-slate-50/70 sm:px-5">
                    <div className="flex flex-wrap items-center gap-2"><Badge className={cn(severity.className)} dot>{severity.label}</Badge><span className="text-[11px] text-slate-400">{formatDateTime(alert.triggeredAt)}</span></div>
                    {alert.eventId ? <Link href={`/events/${encodeURIComponent(alert.eventId)}`} className="mt-2 block break-words rounded text-sm font-medium leading-6 text-slate-800 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">{alert.title}</Link> : <p className="mt-2 break-words text-sm font-medium leading-6 text-slate-800">{alert.title}</p>}
                    {message && <p className="mt-1 line-clamp-2 break-words text-xs leading-5 text-slate-500">{message}</p>}
                    <p className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-400"><BellRing className="h-3 w-3" />{alert.ruleName || "系统预警规则"}</p>
                  </li>;
                })}
              </ul>
            </div>}
    </Panel>
  );
}

export function StoryClustersPreview({ data, loading, error, onRetry }: { data: StoryCluster[] | null; loading: boolean; error: Error | null; onRetry: () => void }) {
  const clusters = data
    ? [...data]
      .sort((a, b) => Number(b.eventCount > 1) - Number(a.eventCount > 1) || b.heatScore - a.heatScore)
      .slice(0, 5)
    : [];

  return (
    <Panel
      title="热点议题簇"
      description="跨事件归并的议题脉络，识别持续发酵主线"
      action={
        <Link href="/stories" className="inline-flex items-center gap-1 rounded text-xs font-medium text-brand-600 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
          全部议题<ArrowRight className="h-3.5 w-3.5" />
        </Link>
      }
      contentClassName="!p-0"
    >
      {loading && !data ? (
        <div className="space-y-4 p-5" role="status" aria-label="正在加载热点议题簇">
          {[0, 1, 2].map((item) => <div key={item}><Skeleton className="h-4 w-24" /><Skeleton className="mt-2 h-4 w-full" /><Skeleton className="mt-2 h-3 w-2/3" /></div>)}
        </div>
      ) : error && !data ? (
        <ErrorState error={error} onRetry={onRetry} compact />
      ) : !clusters.length ? (
        <EmptyState compact title="暂无议题聚合" description="多源信息汇聚后将自动生成跨事件议题簇" />
      ) : (
        <ul className="divide-y divide-slate-100">
          {clusters.map((cluster) => (
            <li key={cluster.id} className="min-w-0 p-4 transition-colors hover:bg-slate-50/70 sm:px-5">
              <div className="flex flex-wrap items-center gap-2">
                {cluster.eventCount > 1 ? (
                  <Badge className="bg-brand-50 text-brand-700 ring-brand-600/15" dot>{formatNumber(cluster.eventCount)} 个事件</Badge>
                ) : (
                  <Badge>单事件议题</Badge>
                )}
                <Badge className="bg-amber-50 text-amber-700 ring-amber-600/15">热度 {formatNumber(cluster.heatScore, 1)}</Badge>
              </div>
              <Link
                href="/stories"
                aria-label={`查看议题：${cluster.title}`}
                className="mt-2 flex items-start justify-between gap-2 rounded text-sm font-medium leading-6 text-slate-800 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              >
                <span className="min-w-0 break-words">{cluster.title}</span>
                <ArrowRight className="mt-1.5 h-3.5 w-3.5 shrink-0 text-slate-300" aria-hidden="true" />
              </Link>
              {cluster.keywords.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Layers className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                  {cluster.keywords.slice(0, 4).map((keyword) => (
                    <span key={keyword} className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">#{keyword}</span>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
