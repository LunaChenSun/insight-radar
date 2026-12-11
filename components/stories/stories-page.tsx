"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Clock3, Database, Download, FileText, Layers, RefreshCw, Tag, Zap } from "lucide-react";
import { toQuery, useApi } from "@/lib/client/api";
import { filterStories } from "@/lib/story-filter";
import { formatDateTime, formatNumber } from "@/lib/client/format";
import type { StoryClusterListData } from "@/lib/client/story-types";
import { DataNotice, PageHeader, UpdatedAt } from "@/components/status";
import { Badge, Button, Card, EmptyState, ErrorState, Input, LoadingBlock, cn } from "@/components/ui";

const PAGE_SIZE = 30;

export function StoriesPage() {
  const storiesApi = useApi<StoryClusterListData>("/api/v1/stories");
  const allClusters = storiesApi.data?.items ?? [];
  const [multiOnly, setMultiOnly] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const filteredClusters = useMemo(() => filterStories(allClusters, multiOnly, keyword), [allClusters, multiOnly, keyword]);

  const clusters = filteredClusters.slice(0, visibleCount);
  const hasMore = visibleCount < filteredClusters.length;

  const exportCsv = () => {
    const link = document.createElement("a");
    link.href = `/api/v1/export${toQuery({ type: "stories", multiOnly: multiOnly || undefined, keyword: keyword.trim() })}`;
    link.download = `stories-${Date.now()}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  return (
    <div className="min-w-0">
      <PageHeader
        eyebrow="STORY CLUSTERS"
        title="议题聚合"
        description="在事件之上按共同关键词聚合出议题簇，把零散的单条事件归并到同一议题下；多事件议题优先展示。该层独立于事件聚类，不改变事件本身。"
        status={<div className="flex flex-wrap items-center gap-2">
          <Badge className="bg-white text-slate-600 ring-slate-200">{formatNumber(storiesApi.data?.total ?? 0)} 个议题</Badge>
        </div>}
        actions={<>
          <UpdatedAt asOf={storiesApi.asOf} />
          <Button onClick={exportCsv} aria-label="导出议题 CSV"><Download className="h-4 w-4" aria-hidden="true" />导出 CSV</Button>
          <Button onClick={storiesApi.refetch} loading={storiesApi.loading && !storiesApi.data}><RefreshCw className="h-4 w-4" aria-hidden="true" />刷新</Button>
        </>}
      />
      <DataNotice status={storiesApi.data?.dataStatus} onRetry={storiesApi.refetch} />

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-brand-600" aria-hidden="true" />
            <h2 className="text-[15px] font-semibold text-ink">议题列表</h2>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1" role="group" aria-label="议题范围筛选">
              <button type="button" aria-pressed={!multiOnly} onClick={() => { setMultiOnly(false); setVisibleCount(PAGE_SIZE); }}
                className={cn("h-7 rounded-md px-2.5 text-xs font-medium transition-colors", !multiOnly ? "bg-white text-brand-700 shadow-sm" : "text-slate-500 hover:text-ink")}>
                全部议题
              </button>
              <button type="button" aria-pressed={multiOnly} onClick={() => { setMultiOnly(true); setVisibleCount(PAGE_SIZE); }}
                className={cn("h-7 rounded-md px-2.5 text-xs font-medium transition-colors", multiOnly ? "bg-white text-brand-700 shadow-sm" : "text-slate-500 hover:text-ink")}>
                仅看多事件议题
              </button>
            </div>
            <div className="w-44 sm:w-52">
              <Input type="search" value={keyword} onChange={(event) => { setKeyword(event.target.value); setVisibleCount(PAGE_SIZE); }}
                placeholder="搜索议题或关键词" className="h-8 text-xs" aria-label="搜索议题或关键词" />
            </div>
          </div>
        </div>
        {storiesApi.loading && !storiesApi.data && <LoadingBlock label="正在加载议题聚合" />}
        {storiesApi.error && <ErrorState error={storiesApi.error} onRetry={storiesApi.refetch} />}
        {!storiesApi.loading && !storiesApi.error && storiesApi.data && clusters.length === 0 && (
          <EmptyState title="暂无议题" description={multiOnly || keyword ? "当前筛选条件下没有匹配的议题簇，可切换为全部议题或清空搜索词。" : "当前还没有可用的议题簇，请先运行议题重建脚本，或等待有效信息采集后重试。"} />
        )}
        {clusters.length > 0 && <ol className="divide-y divide-slate-100">
          {clusters.map((cluster) => (
            <li key={cluster.id} className={cn(
              "min-w-0 px-5 py-5 transition-colors hover:bg-slate-50/60 sm:px-6",
              cluster.eventCount > 1 && "border-l-[3px] border-l-brand-500 bg-brand-50/15",
            )}>
              <article className="min-w-0">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  {cluster.eventCount > 1
                    ? <Badge className="bg-brand-50 text-brand-700 ring-brand-600/15" dot>{formatNumber(cluster.eventCount)} 个事件</Badge>
                    : <Badge>单事件议题</Badge>}
                  <Badge className="bg-amber-50 text-amber-700 ring-amber-600/15">热度 {formatNumber(cluster.heatScore, 1)}</Badge>
                </div>

                <h3 className="mt-3 break-words text-[15px] font-semibold leading-6 text-ink">{cluster.title}</h3>
                {cluster.summary && <p className="mt-2 line-clamp-2 break-words text-xs leading-6 text-slate-600">{cluster.summary}</p>}

                <div className="mt-3 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-500">
                  <span className="inline-flex items-center gap-1"><Layers className="h-3 w-3" aria-hidden="true" />事件 {formatNumber(cluster.eventCount)}</span>
                  <span className="inline-flex items-center gap-1"><FileText className="h-3 w-3" aria-hidden="true" />信息 {formatNumber(cluster.itemCount)}</span>
                  <span className="inline-flex items-center gap-1"><Database className="h-3 w-3" aria-hidden="true" />来源 {formatNumber(cluster.sourceCount)}</span>
                  <span className="inline-flex items-center gap-1"><Zap className="h-3 w-3" aria-hidden="true" />热度 {formatNumber(cluster.heatScore, 1)}</span>
                </div>

                {cluster.keywords.length > 0 && <div className="mt-3 flex min-w-0 flex-wrap items-center gap-1.5" aria-label="议题关键词">
                  <Tag className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                  {cluster.keywords.map((keyword) => <Badge key={keyword} className="bg-slate-50 text-slate-600 ring-slate-500/10">{keyword}</Badge>)}
                </div>}

                <div className="mt-3 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400">
                  <span className="inline-flex items-center gap-1"><Clock3 className="h-3 w-3" aria-hidden="true" />首次 {formatDateTime(cluster.firstSeenAt, true)}</span>
                  <span>最近 {formatDateTime(cluster.lastSeenAt, true)}</span>
                </div>

                {cluster.events.length > 0 && <div className="mt-3.5 min-w-0">
                  <p className="mb-2 text-[11px] font-medium text-slate-500">簇内事件</p>
                  <ul className="grid min-w-0 gap-2 sm:grid-cols-2">
                    {cluster.events.map((event) => <li key={event.eventId} className="min-w-0">
                      <Link
                        href={`/events/${encodeURIComponent(event.eventId)}`}
                        className="group flex h-full min-w-0 flex-col justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 transition-colors hover:border-brand-200 hover:bg-brand-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                      >
                        <div className="flex min-w-0 items-start justify-between gap-2">
                          <span className="line-clamp-2 min-w-0 break-words text-xs font-medium leading-5 text-slate-700 group-hover:text-brand-700">{event.title}</span>
                          <ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-brand-600" aria-hidden="true" />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
                          <span className="rounded-md bg-amber-50 px-1.5 py-0.5 font-medium text-amber-700">热度 {formatNumber(event.heatScore, 1)}</span>
                          <span className="truncate">{formatDateTime(event.lastSeenAt)}</span>
                        </div>
                      </Link>
                    </li>)}
                  </ul>
                </div>}
              </article>
            </li>
          ))}
        </ol>}
        {storiesApi.data && clusters.length > 0 && (
          <div className="border-t border-slate-100 px-5 py-3 sm:px-6">
            {hasMore ? (
              <div className="flex items-center justify-between gap-3">
                <span className="text-[11px] text-slate-400">当前筛选共 {formatNumber(filteredClusters.length)} 个议题，已展示 {formatNumber(clusters.length)} 个</span>
                <Button size="sm" variant="ghost" onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}>加载更多</Button>
              </div>
            ) : (
              <p className="text-[11px] text-slate-400">当前筛选共 {formatNumber(filteredClusters.length)} 个议题，已全部展示 {formatNumber(clusters.length)} 个</p>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
