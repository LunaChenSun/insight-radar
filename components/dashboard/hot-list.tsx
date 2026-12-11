"use client";

import Link from "next/link";
import { ArrowRight, Clock3, Flame, Layers3, RadioTower } from "lucide-react";
import { formatDateTime, formatNumber, relativeTime, sentimentMeta } from "@/lib/client/format";
import type { EventListItem, HotEventData } from "@/lib/client/types";
import { Badge, Button, EmptyState, ErrorState, Panel, Skeleton, cn } from "@/components/ui";

export function HotList({ data, loading, error, onRetry, hasFilters, onReset, extraItems, onLoadMore, hasMore, loadingMore, loadMoreError }: {
  data: HotEventData | null;
  loading: boolean;
  error: Error | null;
  onRetry: () => void;
  hasFilters: boolean;
  onReset: () => void;
  extraItems?: EventListItem[];
  onLoadMore?: () => void;
  hasMore?: boolean;
  loadingMore?: boolean;
  loadMoreError?: string;
}) {
  const items = [...(data?.items || []), ...(extraItems || [])];
  return (
    <Panel title="热点事件榜单" description={data ? `共 ${formatNumber(data.total)} 个符合条件的事件，按当前排序展示前 ${items.length} 个` : "聚合多源信息，追踪事件热度与传播广度"}
      action={<Badge className="bg-blue-50 text-blue-700 ring-blue-600/10"><Flame className="h-3 w-3" />实时热度</Badge>} contentClassName="!p-0">
      {loading && !data ? <div className="space-y-4 p-5" role="status" aria-label="正在加载热点榜单">{[0, 1, 2, 3].map((item) => <div key={item} className="flex gap-3"><Skeleton className="h-10 w-8" /><div className="flex-1"><Skeleton className="h-5 w-3/4" /><Skeleton className="mt-3 h-4 w-full" /><Skeleton className="mt-3 h-4 w-1/2" /></div></div>)}</div>
        : error && !data ? <ErrorState error={error} onRetry={onRetry} />
          : !items.length ? <EmptyState title={data?.dataStatus === "empty" ? "系统尚未采集到信息" : "当前条件下没有热点"}
            description={data?.dataStatus === "empty" ? "启动服务后会自动采集已启用的公开来源；未配置官方凭据的平台不会生成数据。" : "可调整时间范围或清除部分筛选条件后重试。"}
            action={data?.dataStatus !== "empty" && hasFilters ? <Button size="sm" onClick={onReset}>清除筛选</Button> : undefined} />
            : <div>
              {error && <div className="border-b border-rose-100 bg-rose-50 px-4 py-2 text-xs text-rose-700" role="alert">刷新失败，当前展示最近一次成功加载的数据。<button type="button" className="ml-1 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500" onClick={onRetry}>重试</button></div>}
              <ol className="divide-y divide-slate-100">
                {items.map((event, index) => {
                  const rankBadgeClass = index === 0
                    ? "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-500/25"
                    : index === 1
                      ? "bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-500/20"
                      : index === 2
                        ? "bg-cyan-50 text-cyan-700 ring-1 ring-inset ring-cyan-500/20"
                        : "bg-slate-50 text-slate-400";
                  return <li key={event.id} className="group p-4 transition-colors hover:bg-slate-50/70 sm:p-5">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className={cn("flex h-8 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold", rankBadgeClass)}>{String(index + 1).padStart(2, "0")}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge className={sentimentMeta[event.sentimentLabel].className} dot>{sentimentMeta[event.sentimentLabel].label}</Badge>
                        {event.status === "stale" && <Badge>热度趋缓</Badge>}
                        <span className="text-[11px] text-slate-400">{relativeTime(event.lastSeenAt)}更新</span>
                      </div>
                      <Link href={`/events/${encodeURIComponent(event.id)}`} className="mt-2 inline-flex max-w-full items-start gap-1.5 rounded text-[15px] font-semibold leading-6 text-ink transition-colors hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:text-base">
                        <span className="min-w-0 break-words">{event.title}</span><ArrowRight className="mt-1 h-4 w-4 shrink-0 text-slate-300 group-hover:text-brand-500" aria-hidden="true" />
                      </Link>
                      {event.summary && <p className="mt-1.5 line-clamp-2 break-words text-xs leading-5 text-slate-500">{event.summary}</p>}
                      {event.keywords.length > 0 && <div className="mt-2.5 flex flex-wrap gap-1.5">{event.keywords.slice(0, 5).map((keyword) => <Badge key={keyword}>#{keyword}</Badge>)}</div>}
                      <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-[11px] text-slate-500 sm:grid-cols-4">
                        <span className="flex min-w-0 items-center gap-1.5"><Layers3 className="h-3.5 w-3.5 shrink-0 text-slate-400" />{formatNumber(event.itemCount)} 条信息</span>
                        <span className="flex min-w-0 items-center gap-1.5"><RadioTower className="h-3.5 w-3.5 shrink-0 text-slate-400" />{formatNumber(event.sourceCount)} 个来源 · {formatNumber(event.platformCount)} 平台</span>
                        <span className="flex min-w-0 items-center gap-1.5"><Clock3 className="h-3.5 w-3.5 shrink-0 text-slate-400" />首发 {formatDateTime(event.firstSeenAt)}</span>
                        <span className="min-w-0 truncate">最近 {formatDateTime(event.lastSeenAt)}</span>
                      </div>
                      {event.platforms.length > 0 && <div className="mt-2.5 flex flex-wrap gap-1.5">{event.platforms.map((platform) => <span key={platform} className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">{platform}</span>)}</div>}
                    </div>
                    <div className="w-14 shrink-0 text-right sm:w-16">
                      <p className="text-xl font-bold tracking-tight text-amber-600 sm:text-2xl">{formatNumber(event.heatScore, 1)}</p><p className="mt-0.5 text-[10px] text-slate-400">热度 / 100</p>
                      <div className="mt-2 h-1 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-amber-400" style={{ width: `${Math.max(0, Math.min(100, event.heatScore))}%` }} /></div>
                    </div>
                  </div>
                </li>;
                })}
              </ol>
              {(hasMore || loadMoreError) && <div className="border-t border-slate-100 p-4 text-center">
                {loadMoreError && <p className="mb-2 text-xs text-rose-600" role="alert">{loadMoreError}</p>}
                {hasMore && onLoadMore && <Button size="sm" variant="ghost" onClick={onLoadMore} loading={loadingMore}>{loadingMore ? "加载中…" : "加载更多"}</Button>}
              </div>}
            </div>}
    </Panel>
  );
}
