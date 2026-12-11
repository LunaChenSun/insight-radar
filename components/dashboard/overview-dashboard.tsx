"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { apiFetch, toQuery, useApi, useOnlineStatus, useRealtime } from "@/lib/client/api";
import type { AlertListData, EventListItem, FilterMeta, HotEventData, StatsData } from "@/lib/client/types";
import type { StoryClusterListData } from "@/lib/client/story-types";
import { Button, Skeleton } from "@/components/ui";
import { DataNotice, OfflineBanner, PageHeader, StreamStatusBadge, UpdatedAt } from "@/components/status";
import { FilterBar, activeFilterCount, dashboardFiltersToQuery, dashboardFiltersToSearch, defaultDashboardFilters, parseDashboardFilters } from "@/components/filters/filter-bar";
import { StatsCards, type DashboardStats } from "./stats-cards";
import { OverviewGrid } from "./overview-grid";
import { HotList } from "./hot-list";
import { LatestAlerts, StoryClustersPreview } from "./latest-alerts";

const HOT_PAGE_SIZE = 20;

export function OverviewDashboard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchString = searchParams.toString();
  const [filters, setFilters] = useState(() => parseDashboardFilters(searchString));
  // 时间锚点在视图生命周期内保持稳定：优先沿用分享链接中的绝对结束时间，刷新不再漂移。
  // 过小的 to（如手写 epoch 链接）回退到当前时间，确保 anchor - 24h 仍为非负合法时间戳。
  const [timeAnchor] = useState(() => {
    const to = parseDashboardFilters(searchString).to;
    return to && to > 86_400_000 ? to : Date.now();
  });
  const [refreshKey, setRefreshKey] = useState(0);
  const [resetToken, setResetToken] = useState(0);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const online = useOnlineStatus();

  useEffect(() => setFilters(parseDashboardFilters(searchString)), [searchString]);

  // 首次进入或旧链接缺少绝对时间参数时，写入可复现的 from/to，保证复制地址栏即可分享当前视图。
  useEffect(() => {
    const parsed = parseDashboardFilters(searchString);
    if (parsed.range !== "custom" && (parsed.from === undefined || parsed.to === undefined)) {
      const search = dashboardFiltersToSearch(parsed, timeAnchor);
      router.replace(search ? `/?${search}` : "/", { scroll: false });
    }
  }, [searchString, timeAnchor, router]);

  const query = useMemo(() => dashboardFiltersToQuery(filters, timeAnchor), [filters, timeAnchor]);
  const hot = useApi<HotEventData>("/api/v1/hot-events", { ...query, limit: HOT_PAGE_SIZE }, refreshKey);
  // 一次请求聚齐 trend / sentiment / sources / overview，替代三个独立统计请求。
  const statsApi = useApi<StatsData>("/api/v1/stats", query, refreshKey);
  const meta = useApi<FilterMeta>("/api/v1/meta/filters", undefined, refreshKey);
  const alerts = useApi<AlertListData>("/api/v1/alerts", { status: "new" }, refreshKey);
  const stories = useApi<StoryClusterListData>("/api/v1/stories", undefined, refreshKey);

  // 热点榜单「加载更多」：维护追加列表与游标。
  const [extraEvents, setExtraEvents] = useState<EventListItem[]>([]);
  const [hotCursor, setHotCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState("");

  useEffect(() => {
    setExtraEvents([]);
    setHotCursor(hot.data?.nextCursor ?? null);
    setLoadMoreError("");
  }, [hot.data]);

  const loadMoreHot = useCallback(async () => {
    if (!hotCursor || loadingMore) return;
    setLoadingMore(true);
    setLoadMoreError("");
    try {
      const result = await apiFetch<HotEventData>(`/api/v1/hot-events${toQuery({ ...query, limit: HOT_PAGE_SIZE, cursor: hotCursor })}`);
      setExtraEvents((current) => {
        const seen = new Set(current.map((event) => event.id));
        return [...current, ...result.data.items.filter((event) => !seen.has(event.id))];
      });
      setHotCursor(result.data.nextCursor);
    } catch (error) {
      setLoadMoreError(error instanceof Error ? error.message : "加载更多失败");
    } finally {
      setLoadingMore(false);
    }
  }, [hotCursor, loadingMore, query]);

  // 刷新只重新拉数据，不改变时间锚点，避免分享链接随时间漂移。
  const refresh = useCallback(() => setRefreshKey((value) => value + 1), []);

  const { status: streamStatus, reconnect } = useRealtime(useCallback(() => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(refresh, 1500);
  }, [refresh]));

  useEffect(() => () => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
  }, []);

  const updateFilters = useCallback((next: typeof filters) => {
    setFilters(next);
    const search = dashboardFiltersToSearch(next, timeAnchor);
    router.replace(search ? `/?${search}` : "/", { scroll: false });
  }, [timeAnchor, router]);

  const resetFilters = useCallback(() => {
    setFilters({ ...defaultDashboardFilters });
    setResetToken((value) => value + 1);
    const search = dashboardFiltersToSearch(defaultDashboardFilters, timeAnchor);
    router.replace(search ? `/?${search}` : "/", { scroll: false });
  }, [timeAnchor, router]);

  const stats: DashboardStats = useMemo(() => ({
    eventCount: statsApi.data?.overview.eventCount ?? null,
    itemCount: statsApi.data?.overview.itemCount ?? null,
    negativeRatio: statsApi.data?.overview.negativeRatio ?? null,
    activeSourceCount: statsApi.data?.overview.activeSourceCount ?? null,
    alertCount: statsApi.data?.overview.alertCount ?? null,
  }), [statsApi.data]);

  // 兼容 OverviewGrid 的 Loadable<T> 状态对象：三份视图共用同一次请求的状态。
  const chartState = { loading: statsApi.loading, error: statsApi.error, refetch: statsApi.refetch };
  const trend = { ...chartState, data: statsApi.data?.trend ?? null };
  const sentiment = { ...chartState, data: statsApi.data?.sentiment ?? null };
  const sources = { ...chartState, data: statsApi.data?.sources ?? null };

  const statsLoading = [hot, statsApi, meta, alerts].some((state) => state.loading && !state.data);
  const hasFilters = activeFilterCount(filters) > 0 || filters.sort !== "heat";
  const statLinks = useMemo(() => {
    // 使用稳定锚点写入绝对时间参数，明细链接可复现当前视图。
    const itemParams = new URLSearchParams(dashboardFiltersToSearch(filters, timeAnchor));
    const negativeParams = new URLSearchParams(itemParams);
    negativeParams.set("itemSentiment", "negative");
    const suffix = itemParams.toString();
    return {
      events: `/${searchString ? `?${searchString}` : ""}#hot-events`,
      items: `/items${suffix ? `?${suffix}` : ""}`,
      negative: `/items?${negativeParams.toString()}`,
      sources: "/sources",
      alerts: "/alerts?status=new",
    };
  }, [filters, searchString, timeAnchor]);
  const refreshing = [hot, statsApi, meta, alerts].some((state) => state.loading);

  return (
    <>
      <PageHeader eyebrow="OVERVIEW" title="全域舆情总览" description="汇聚公开信息，观察热点演进、情感倾向与传播来源，及时捕捉风险信号。"
        status={<div className="flex flex-wrap items-center gap-2"><StreamStatusBadge status={streamStatus} onRetry={reconnect} /></div>}
        actions={<><UpdatedAt asOf={hot.asOf} /><Button size="sm" onClick={refresh} loading={refreshing && !hot.data} aria-label="刷新总览数据"><RefreshCw className="h-3.5 w-3.5" />刷新</Button></>} />
      {!online && <OfflineBanner />}
      <DataNotice status={hot.data?.dataStatus} onRetry={refresh} />
      {meta.error && !meta.data && <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800" role="alert">筛选项暂时无法加载，仍可手动输入关键词和热度。<button type="button" onClick={meta.refetch} className="ml-2 rounded underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600">重新加载</button></div>}
      <FilterBar filters={filters} meta={meta.data} metaLoading={meta.loading && !meta.data} onChange={updateFilters} onReset={resetFilters} anchor={timeAnchor} resetSignal={resetToken} />
      <StatsCards stats={stats} loading={statsLoading} links={statLinks} />
      <OverviewGrid trend={trend} sentiment={sentiment} sources={sources} />
      <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(300px,0.8fr)]">
        <div id="hot-events" className="min-w-0 scroll-mt-24"><HotList data={hot.data} loading={hot.loading} error={hot.error} onRetry={hot.refetch} hasFilters={hasFilters} onReset={resetFilters} extraItems={extraEvents} onLoadMore={() => void loadMoreHot()} hasMore={Boolean(hotCursor)} loadingMore={loadingMore} loadMoreError={loadMoreError} /></div>
        <div className="min-w-0 space-y-5 xl:sticky xl:top-24">
          <LatestAlerts data={alerts.data?.items || null} loading={alerts.loading} error={alerts.error} onRetry={alerts.refetch} />
          <StoryClustersPreview data={stories.data?.items || null} loading={stories.loading} error={stories.error} onRetry={stories.refetch} />
        </div>
      </div>
    </>
  );
}

export function DashboardFallback() {
  return <div role="status" aria-label="正在初始化总览"><Skeleton className="h-8 w-56" /><Skeleton className="mt-3 h-4 w-full max-w-xl" /><div className="mt-6 grid grid-cols-2 gap-4 xl:grid-cols-4">{[0, 1, 2, 3].map((item) => <Skeleton key={item} className="h-32" />)}</div><Skeleton className="mt-5 h-[320px] w-full" /></div>;
}
