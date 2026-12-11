"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, ArrowUpRight, Clock3, Download, FileText, MapPin, RefreshCw } from "lucide-react";
import { apiFetch, toQuery, useApi, useOnlineStatus } from "@/lib/client/api";
import { formatDateTime, formatNumber, formatRegionName, sentimentMeta } from "@/lib/client/format";
import type { DashboardFilters, FilterMeta, ItemListItem, ItemListData, SentimentLabel } from "@/lib/client/types";
import { activeFilterCount, dashboardFiltersToQuery, dashboardFiltersToSearch, parseDashboardFilters } from "@/components/filters/filter-bar";
import { DataNotice, OfflineBanner, PageHeader, UpdatedAt } from "@/components/status";
import { Badge, Button, Card, EmptyState, ErrorState, Input, LoadingBlock, Select } from "@/components/ui";

const rangeLabels = { "24h": "最近 24 小时", "7d": "最近 7 天", "30d": "最近 30 天", custom: "自定义时间" } as const;
const sentimentLabels = { positive: "正面", neutral: "中性", negative: "负面" } as const;
const ITEMS_PAGE_SIZE = 100;

export function ItemsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const search = searchParams.toString();
  const online = useOnlineStatus();
  const [refreshKey, setRefreshKey] = useState(0);
  const [timeAnchor] = useState(() => {
    const to = parseDashboardFilters(search).to;
    return to && to > 86_400_000 ? to : Date.now();
  });
  const filters = useMemo(() => parseDashboardFilters(search), [search]);
  const rawItemSentiment = searchParams.get("itemSentiment");
  const itemSentiment = rawItemSentiment === "positive" || rawItemSentiment === "neutral" || rawItemSentiment === "negative" ? rawItemSentiment : undefined;

  const [keywordText, setKeywordText] = useState(filters.keyword || "");
  const keywordTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    setKeywordText(filters.keyword || "");
  }, [filters.keyword]);
  useEffect(() => () => { if (keywordTimer.current) clearTimeout(keywordTimer.current); }, []);

  const navigateWithFilters = useCallback((nextFilters: DashboardFilters, nextItemSentiment: SentimentLabel | undefined) => {
    const params = new URLSearchParams(dashboardFiltersToSearch(nextFilters, timeAnchor));
    if (nextItemSentiment) params.set("itemSentiment", nextItemSentiment);
    const nextSearch = params.toString();
    router.replace(nextSearch ? `/items?${nextSearch}` : "/items", { scroll: false });
  }, [router, timeAnchor]);

  const handleRangeChange = (nextRange: DashboardFilters["range"]) => {
    if (nextRange === "custom") return;
    navigateWithFilters({ ...filters, range: nextRange, from: undefined, to: undefined }, itemSentiment);
  };

  const handleSentimentChange = (value: string) => {
    const next = value === "positive" || value === "neutral" || value === "negative" ? value : undefined;
    navigateWithFilters(filters, next);
  };

  const handleSortChange = (value: string) => {
    const nextSort: DashboardFilters["sort"] = value === "published" ? "published" : "latest";
    navigateWithFilters({ ...filters, sort: nextSort }, itemSentiment);
  };

  const handleSourceChange = (value: string) => {
    navigateWithFilters({ ...filters, sourceId: value || undefined }, itemSentiment);
  };

  const commitKeyword = useCallback((value: string) => {
    const nextKeyword = value.trim() || undefined;
    if (nextKeyword === filters.keyword) return;
    navigateWithFilters({ ...filters, keyword: nextKeyword }, itemSentiment);
  }, [filters, itemSentiment, navigateWithFilters]);

  const handleKeywordInput = (value: string) => {
    setKeywordText(value);
    if (keywordTimer.current) clearTimeout(keywordTimer.current);
    keywordTimer.current = setTimeout(() => commitKeyword(value), 400);
  };
  // 读取 URL 中的筛选（若从左侧导航直接进入、未带绝对 from/to，则按 timeAnchor 应用默认 24h 时间范围）。
  const query = useMemo(() => dashboardFiltersToQuery(filters, timeAnchor), [filters, timeAnchor]);
  const baseParams = useMemo(() => ({
    ...query,
    itemSentiment,
    sort: filters.sort === "published" ? "published" : "latest",
    limit: ITEMS_PAGE_SIZE,
  }), [query, itemSentiment, filters.sort]);
  const itemsApi = useApi<ItemListData>("/api/v1/items", baseParams, refreshKey);
  const metaApi = useApi<FilterMeta>("/api/v1/meta/filters", undefined, refreshKey);

  // 基于 nextCursor 的「加载更多」：追加页并维护游标。
  const [extraItems, setExtraItems] = useState<ItemListItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState("");

  useEffect(() => {
    setExtraItems([]);
    setCursor(itemsApi.data?.nextCursor ?? null);
    setLoadMoreError("");
  }, [itemsApi.data]);

  const loadMore = useCallback(async () => {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    setLoadMoreError("");
    try {
      const result = await apiFetch<ItemListData>(`/api/v1/items${toQuery({ ...baseParams, cursor })}`);
      setExtraItems((current) => {
        const seen = new Set(current.map((item) => item.id));
        return [...current, ...result.data.items.filter((item) => !seen.has(item.id))];
      });
      setCursor(result.data.nextCursor);
    } catch (error) {
      setLoadMoreError(error instanceof Error ? error.message : "加载更多失败");
    } finally {
      setLoadingMore(false);
    }
  }, [cursor, loadingMore, baseParams]);

  const refresh = useCallback(() => setRefreshKey((value) => value + 1), []);
  // 导出链接带上当前生效的查询参数（含默认 24h 窗口的 from/to 以及 itemSentiment），指向统一导出接口。
  const exportSearch = useMemo(() => {
    const params = new URLSearchParams(dashboardFiltersToSearch(filters, timeAnchor));
    if (itemSentiment) params.set("itemSentiment", itemSentiment);
    return params.toString();
  }, [filters, timeAnchor, itemSentiment]);
  const exportHref = `/api/v1/export?type=items${exportSearch ? `&${exportSearch}` : ""}`;
  const exportCsv = () => {
    const link = document.createElement("a");
    link.href = exportHref;
    link.download = `items-${Date.now()}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };
  const negativeOnly = itemSentiment === "negative";
  const items = [...(itemsApi.data?.items || []), ...extraItems];
  const count = activeFilterCount(filters) + (itemSentiment ? 1 : 0);
  const backParams = new URLSearchParams(search);
  backParams.delete("itemSentiment");
  const backSearch = backParams.toString();
  const backHref = backSearch ? `/?${backSearch}` : "/";
  const effectiveSort = filters.sort === "published" ? "首发时间" : "最近更新";

  const selectedSourceName = useMemo(
    () => (filters.sourceId ? metaApi.data?.sources.find((source) => source.id === filters.sourceId)?.name || filters.sourceId : null),
    [filters.sourceId, metaApi.data],
  );

  const chips = [
    rangeLabels[filters.range],
    `排序：${effectiveSort}`,
    filters.sentiment ? `事件情感：${sentimentLabels[filters.sentiment]}` : null,
    itemSentiment ? `信息情感：${sentimentLabels[itemSentiment]}` : null,
    filters.platform ? `平台：${filters.platform}` : null,
    selectedSourceName ? `来源：${selectedSourceName}` : null,
    filters.region ? `地域：${formatRegionName(filters.region)}` : null,
    filters.keyword ? `关键词：${filters.keyword}` : null,
    filters.topicId ? "已限定监测话题" : null,
  ].filter((value): value is string => Boolean(value));

  return (
    <div className="min-w-0">
      {!online && <OfflineBanner />}
      <div className="mb-4"><Link href={backHref} className="inline-flex items-center gap-1.5 rounded-lg px-1 py-1 text-xs font-medium text-slate-500 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"><ArrowLeft className="h-4 w-4" />返回总览</Link></div>
      <PageHeader eyebrow="INFORMATION DETAILS" title={negativeOnly ? "负面信息明细" : "信息明细"}
        description="当前筛选范围内的有效信息。可打开原文阅读正文，或进入所属事件查看聚合与情感分析。"
        status={<div className="flex flex-wrap items-center gap-2"><Badge className="bg-white text-slate-600 ring-slate-200">{itemsApi.data && itemsApi.data.total > 0 ? `${formatNumber(itemsApi.data.total)} 条${negativeOnly ? "负面信息" : "信息"}` : "—"}</Badge></div>}
        actions={<>
          <UpdatedAt asOf={itemsApi.asOf} />
          <Button onClick={exportCsv} aria-label="导出当前信息 CSV"><Download className="h-4 w-4" aria-hidden="true" />导出 CSV</Button>
          <Button onClick={refresh} loading={itemsApi.loading && !itemsApi.data}><RefreshCw className="h-4 w-4" aria-hidden="true" />刷新</Button>
        </>} />
      <DataNotice status={itemsApi.data?.dataStatus} onRetry={refresh} />
      <div className="mb-4 flex min-w-0 flex-wrap items-center gap-2" aria-label="当前筛选条件">
        {chips.map((chip) => <Badge key={chip}>{chip}</Badge>)}
        {count > 0 && <Link href={backHref} className="rounded text-[11px] font-medium text-brand-700 hover:text-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">返回总览调整</Link>}
      </div>

      <Card className="mb-5 p-4" aria-label="信息快捷筛选">
        <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="min-w-0 text-xs text-slate-500">
            <span className="mb-1 block text-[11px] font-medium">时间范围</span>
            <Select aria-label="筛选时间范围" className="h-9 text-xs" value={filters.range} onChange={(event) => handleRangeChange(event.target.value as DashboardFilters["range"])}>
              <option value="24h">最近 24 小时</option>
              <option value="7d">最近 7 天</option>
              <option value="30d">最近 30 天</option>
              {filters.range === "custom" && <option value="custom">自定义范围</option>}
            </Select>
          </label>
          <label className="min-w-0 text-xs text-slate-500">
            <span className="mb-1 block text-[11px] font-medium">信息情感</span>
            <Select aria-label="筛选信息情感" className="h-9 text-xs" value={itemSentiment || ""} onChange={(event) => handleSentimentChange(event.target.value)}>
              <option value="">全部情感</option>
              <option value="positive">正面</option>
              <option value="neutral">中性</option>
              <option value="negative">负面</option>
            </Select>
          </label>
          <label className="min-w-0 text-xs text-slate-500">
            <span className="mb-1 block text-[11px] font-medium">信息来源</span>
            <Select aria-label="筛选信息来源" className="h-9 text-xs" disabled={metaApi.loading && !metaApi.data} value={filters.sourceId || ""} onChange={(event) => handleSourceChange(event.target.value)}>
              <option value="">全部来源</option>
              {metaApi.data?.sources.map((source) => <option key={source.id} value={source.id}>{source.name}</option>)}
            </Select>
          </label>
          <label className="min-w-0 text-xs text-slate-500">
            <span className="mb-1 block text-[11px] font-medium">排序方式</span>
            <Select aria-label="选择信息排序" className="h-9 text-xs" value={filters.sort === "published" ? "published" : "latest"} onChange={(event) => handleSortChange(event.target.value)}>
              <option value="latest">最近更新</option>
              <option value="published">首发时间</option>
            </Select>
          </label>
          <label className="min-w-0 text-xs text-slate-500">
            <span className="mb-1 block text-[11px] font-medium">关键词</span>
            <Input type="search" aria-label="按关键词筛选信息" maxLength={100} value={keywordText}
              onChange={(event) => handleKeywordInput(event.target.value)}
              onBlur={() => { if (keywordTimer.current) clearTimeout(keywordTimer.current); commitKeyword(keywordText); }}
              onKeyDown={(event) => { if (event.key === "Enter") { if (keywordTimer.current) clearTimeout(keywordTimer.current); commitKeyword(keywordText); } }}
              placeholder="搜索标题、摘要或正文" className="h-9 text-xs" />
          </label>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-4 sm:px-6"><FileText className="h-4 w-4 text-brand-600" aria-hidden="true" /><h2 className="text-[15px] font-semibold text-ink">信息列表</h2></div>
        {itemsApi.loading && !itemsApi.data && <LoadingBlock label="正在加载信息明细" />}
        {itemsApi.error && !itemsApi.data && <ErrorState error={itemsApi.error} onRetry={itemsApi.refetch} compact />}
        {itemsApi.error && itemsApi.data && <div className="flex items-center gap-2 border-b border-amber-100 bg-amber-50 px-5 py-2 text-xs text-amber-800 sm:px-6" role="alert">
          <span>刷新失败，当前展示最近一次成功加载的数据。</span>
          <button type="button" onClick={itemsApi.refetch} className="ml-auto shrink-0 rounded underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600">重试</button>
        </div>}
        {!itemsApi.loading && !itemsApi.error && itemsApi.data && items.length === 0 && (
          <EmptyState title={negativeOnly ? "当前范围没有负面信息" : "当前范围没有信息"} description="可以返回总览调整时间、来源、平台或关键词条件后重试。" />
        )}
        {items.length > 0 && <ol className="divide-y divide-slate-100">
          {items.map((item) => {
            const originalUrl = item.url || item.canonicalUrl;
            const sentiment = sentimentMeta[item.sentimentLabel];
            return <li key={item.id} className="min-w-0 px-5 py-5 sm:px-6">
              <article>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <Badge className="bg-blue-50 text-blue-700 ring-blue-600/10">{item.sourceName}</Badge>
                  <Badge>{item.platform}</Badge>
                  <Badge className={sentiment.className} dot>{sentiment.label}</Badge>
                  {item.regionName !== "未识别" && <span className="inline-flex items-center gap-1 text-[11px] text-slate-400"><MapPin className="h-3 w-3" aria-hidden="true" />{item.regionName}</span>}
                </div>
                {originalUrl ? <a href={originalUrl} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex max-w-full items-start gap-2 break-words rounded text-[15px] font-semibold leading-6 text-ink hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                  <span>{item.title}</span><ArrowUpRight className="mt-1 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" /><span className="sr-only">在新窗口打开原文</span>
                </a> : <h3 className="mt-3 break-words text-[15px] font-semibold leading-6 text-ink">{item.title}</h3>}
                {item.summary && <p className="mt-2 line-clamp-3 break-words text-xs leading-6 text-slate-600">{item.summary}</p>}
                <div className="mt-3 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-400">
                  <span className="inline-flex items-center gap-1"><Clock3 className="h-3 w-3" aria-hidden="true" />发布 {formatDateTime(item.publishedAt, true)}</span>
                  <span>采集 {formatDateTime(item.fetchedAt, true)}</span>
                </div>
                <div className="mt-3 flex min-w-0 flex-wrap items-center gap-2">
                  <Link href={`/events/${encodeURIComponent(item.eventId)}`} className="inline-flex min-w-0 items-center gap-1 rounded text-[11px] font-medium text-brand-700 hover:text-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                    <span className="truncate">查看所属事件：{item.eventTitle}</span><ArrowRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                  </Link>
                </div>
              </article>
            </li>;
          })}
        </ol>}
        {itemsApi.data && items.length > 0 && <div className="border-t border-slate-100 px-5 py-3 sm:px-6">
          {loadMoreError && <p className="mb-2 text-xs text-rose-600" role="alert">{loadMoreError}</p>}
          {cursor ? <div className="flex items-center justify-between gap-3">
            <span className="text-[11px] text-slate-400">共 {formatNumber(itemsApi.data.total)} 条，已展示 {formatNumber(items.length)} 条</span>
            <Button size="sm" variant="ghost" loading={loadingMore} onClick={() => void loadMore()}>加载更多</Button>
          </div> : <p className="text-[11px] text-slate-400">共 {formatNumber(itemsApi.data.total)} 条，已全部展示 {formatNumber(items.length)} 条</p>}
        </div>}
      </Card>
    </div>
  );
}
