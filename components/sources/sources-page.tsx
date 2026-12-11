"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Database, KeyRound, RefreshCw } from "lucide-react";
import { mutateApi, useApi, useOnlineStatus } from "@/lib/client/api";
import type { JobsData, Source } from "@/lib/client/types";
import { OfflineBanner, PageHeader, UpdatedAt } from "@/components/status";
import { Badge, Button, Card, EmptyState, ErrorState, LoadingBlock, Skeleton, Toast } from "@/components/ui";
import { CollectionRunsPanel } from "./collection-runs";
import { SchedulerPanel } from "./scheduler-panel";
import { SourceCard } from "./source-card";

type ToastState = { message: string; tone: "success" | "error" };
interface CollectResult {
  runId: string;
  fetchedCount: number;
  insertedCount: number;
  duplicateCount: number;
  filteredCount: number;
  notModified: boolean;
  processingErrors: number;
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "操作失败，请稍后重试";
}

// 独立信源组的展示名；未登记的组名直接显示原始 key（缺省回退到来源 id 时亦然）。
const groupLabels: Record<string, string> = {
  chinanews: "中国新闻网", people: "人民网", sina: "新浪",
  gov: "中国政府网", sspai: "少数派", tmtpost: "钛媒体",
};

/** 独立信源组：优先用配置的 publisherGroup，缺省回退到来源 id（自成一组）。 */
function publisherGroupOf(source: Source): string {
  const group = source.config.publisherGroup;
  return typeof group === "string" && group.trim() ? group.trim() : source.id;
}

function groupLabel(group: string): string {
  return groupLabels[group] || group;
}

function SummaryCard({ label, value, detail, tone = "default" }: { label: string; value: number; detail: string; tone?: "default" | "success" | "danger" | "warning" }) {
  const styles = {
    default: "bg-brand-50 text-brand-600",
    success: "bg-emerald-50 text-emerald-600",
    danger: "bg-rose-50 text-rose-600",
    warning: "bg-amber-50 text-amber-600",
  };
  const Icon = tone === "success" ? CheckCircle2 : tone === "danger" ? AlertTriangle : tone === "warning" ? KeyRound : Database;
  return (
    <Card className="flex min-w-0 items-center gap-4 p-4 sm:p-5">
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${styles[tone]}`}><Icon className="h-5 w-5" aria-hidden="true" /></span>
      <div className="min-w-0"><p className="text-[11px] text-slate-400">{label}</p><p className="mt-0.5 text-xl font-semibold tracking-tight text-ink">{value}</p><p className="mt-0.5 truncate text-[10px] text-slate-400" title={detail}>{detail}</p></div>
    </Card>
  );
}

export function SourcesPage() {
  const online = useOnlineStatus();
  const [refreshKey, setRefreshKey] = useState(0);
  const sourcesApi = useApi<Source[]>("/api/v1/sources", undefined, refreshKey);
  const jobsApi = useApi<JobsData>("/api/v1/jobs", undefined, refreshKey);
  const [collectingId, setCollectingId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const refreshAll = () => setRefreshKey((value) => value + 1);
  const notify = (message: string, tone: "success" | "error") => setToast({ message, tone });

  const collect = async (source: Source) => {
    setCollectingId(source.id);
    try {
      const response = await mutateApi<CollectResult>(`/api/v1/sources/${source.id}/collect`, "POST");
      const result = response.data;
      setToast({
        message: result.processingErrors > 0
          ? `${source.name}部分完成：${result.processingErrors} 条处理失败；新增 ${result.insertedCount} 条，将保留原缓存以便重试`
          : result.notModified
            ? `${source.name}：来源内容未变化，本次未重复入库`
            : `${source.name}采集完成：抓取 ${result.fetchedCount} 条，新增 ${result.insertedCount} 条，去重 ${result.duplicateCount} 条，过滤 ${result.filteredCount} 条`,
        tone: result.processingErrors > 0 ? "error" : "success",
      });
    } catch (error) {
      setToast({ message: `${source.name}采集失败：${messageOf(error)}`, tone: "error" });
    } finally {
      setCollectingId(null);
      refreshAll();
    }
  };

  const sources = sourcesApi.data || [];
  const publicSources = sources.filter((source) => source.type !== "official_api");
  const activePublicSources = publicSources.filter((source) => source.enabled);
  const inactivePublicSources = publicSources.filter((source) => !source.enabled);
  const officialSources = sources.filter((source) => source.type === "official_api");
  const enabled = sources.filter((source) => source.enabled).length;
  const healthy = sources.filter((source) => source.enabled && source.status === "healthy" && !source.stale).length;
  const issues = sources.filter((source) => source.enabled && (source.status === "failed" || source.stale)).length;
  // 独立信源组数：只统计启用的公开来源，按 publisherGroup 去重（同一媒体集团多频道只算一个）。
  const independentGroupCount = new Set(activePublicSources.map(publisherGroupOf)).size;
  // 启用来源按独立信源组分区展示，组内保持服务端返回顺序。
  const groupedActive = new Map<string, Source[]>();
  for (const source of activePublicSources) {
    const group = publisherGroupOf(source);
    const list = groupedActive.get(group) || [];
    list.push(source);
    groupedActive.set(group, list);
  }
  const activeGroups = [...groupedActive.entries()].sort((a, b) => a[0].localeCompare(b[0]));

  return (
    <div className="min-w-0">
      {!online && <OfflineBanner />}
      <PageHeader eyebrow="SOURCE OPERATIONS" title="数据源" description="监控真实采集来源、最近成功与错误、调度任务和运行记录；官方接口未配置时明确停用，不以网页抓取或模拟数据替代。"
        status={sourcesApi.data ? <Badge className="bg-white text-slate-600 ring-slate-200">{enabled} 启用 · {independentGroupCount} 个独立信源组 · {sources.length} 个已登记</Badge> : undefined}
        actions={<>
          {sourcesApi.asOf && <UpdatedAt asOf={sourcesApi.asOf} />}
          <Button onClick={refreshAll}><RefreshCw className="h-4 w-4" aria-hidden="true" />刷新状态</Button>
        </>} />

      {sourcesApi.loading && !sourcesApi.data ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((item) => <Card key={item} className="p-4 sm:p-5"><Skeleton className="h-10 w-10" /><Skeleton className="mt-3 h-3 w-16" /><Skeleton className="mt-2 h-6 w-12" /></Card>)}</div>
      ) : sourcesApi.data ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <SummaryCard label="已启用来源" value={enabled} detail={`${inactivePublicSources.length} 个公开来源已停用`} />
          <SummaryCard label="运行正常" value={healthy} detail="最近采集成功且未过期" tone="success" />
          <SummaryCard label="异常或过期" value={issues} detail="需要检查错误与最近成功时间" tone="danger" />
          <SummaryCard label="官方 API 未配置" value={officialSources.filter((source) => source.status === "not_configured").length} detail="需授权凭据与官方适配器" tone="warning" />
        </div>
      ) : null}

      <div className="mt-5"><SchedulerPanel scheduler={jobsApi.data?.scheduler || null} loading={jobsApi.loading} error={jobsApi.error} onRetry={jobsApi.refetch} /></div>

      <section className="mt-7 min-w-0" aria-labelledby="public-sources-title">
        <div className="mb-4 flex min-w-0 flex-wrap items-center justify-between gap-2">
          <div><h2 id="public-sources-title" className="text-base font-semibold text-ink">公开信息采集源</h2><p className="mt-1 text-xs text-slate-500">RSS 与公开内容适配器，可立即执行一次真实采集；按独立信源组归并展示，同一媒体集团各频道不重复计入来源广度。</p></div>
          {sourcesApi.data && <div className="flex items-center gap-2"><Badge>{activePublicSources.length} 个启用</Badge><Badge className="bg-white text-slate-600 ring-slate-200">{independentGroupCount} 个独立信源组</Badge></div>}
        </div>
        {sourcesApi.loading && !sourcesApi.data && <Card><LoadingBlock label="正在加载数据源状态" /></Card>}
        {sourcesApi.error && <Card className="mb-4"><ErrorState compact={Boolean(sourcesApi.data)} error={sourcesApi.error} onRetry={sourcesApi.refetch} /></Card>}
        {!sourcesApi.loading && !sourcesApi.error && sourcesApi.data && sources.length === 0 && <Card><EmptyState title="尚未配置数据源" description="请先在服务端 config/sources.yaml 中登记来源并重新启动服务。" /></Card>}
        {activePublicSources.length > 0 && (
          <div className="min-w-0 space-y-6">
            {activeGroups.map(([group, groupSources]) => (
              <div key={group} className="min-w-0">
                <div className="mb-3 flex min-w-0 items-center gap-2">
                  <h3 className="text-sm font-semibold text-slate-700">{groupLabel(group)}</h3>
                  <Badge className="bg-white text-slate-600 ring-slate-200">{groupSources.length} 个频道</Badge>
                  <span className="truncate text-[11px] text-slate-400">{group}</span>
                </div>
                <div className="grid min-w-0 gap-4 md:grid-cols-2 2xl:grid-cols-3">
                  {groupSources.map((source) => <SourceCard key={source.id} source={source} pending={collectingId === source.id} disabled={collectingId !== null} onCollect={(value) => void collect(value)} onChanged={refreshAll} onNotify={notify} />)}
                </div>
              </div>
            ))}
          </div>
        )}
        {!sourcesApi.loading && sourcesApi.data && activePublicSources.length === 0 && sources.length > 0 && <Card><EmptyState compact title="暂无启用的公开采集源" description="请在服务端配置并启用 RSS 或公开内容来源。" /></Card>}
        {inactivePublicSources.length > 0 && (
          <details className="mt-4 rounded-xl border border-slate-200 bg-white px-4 py-3">
            <summary className="cursor-pointer rounded text-xs font-medium text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">已停用来源 · {inactivePublicSources.length} 个（保留历史记录，不参与调度）</summary>
            <div className="mt-4 grid min-w-0 gap-4 md:grid-cols-2 2xl:grid-cols-3">{inactivePublicSources.map((source) => <SourceCard key={source.id} source={source} pending={false} disabled onCollect={(value) => void collect(value)} onChanged={refreshAll} onNotify={notify} />)}</div>
          </details>
        )}
      </section>

      {officialSources.length > 0 && (
        <section className="mt-7 min-w-0" aria-labelledby="official-sources-title">
          <div className="mb-4"><h2 id="official-sources-title" className="text-base font-semibold text-ink">官方 API 扩展点</h2><p className="mt-1 text-xs leading-5 text-slate-500">这些平台必须取得官方授权并完成适配器配置；未配置状态不会参与调度或手动采集。</p></div>
          <div className="grid min-w-0 gap-4 md:grid-cols-2 2xl:grid-cols-3">{officialSources.map((source) => <SourceCard key={source.id} source={source} pending={false} disabled onCollect={(value) => void collect(value)} onChanged={refreshAll} onNotify={notify} />)}</div>
        </section>
      )}

      <div className="mt-7"><CollectionRunsPanel sources={sources} runs={jobsApi.data?.runs || null} loading={jobsApi.loading} error={jobsApi.error} onRetry={jobsApi.refetch} refreshKey={refreshKey} /></div>
      {toast && <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />}
    </div>
  );
}
