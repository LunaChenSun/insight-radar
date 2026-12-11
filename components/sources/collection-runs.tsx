"use client";

import { useState } from "react";
import { History } from "lucide-react";
import { useApi } from "@/lib/client/api";
import { formatDateTime } from "@/lib/client/format";
import type { CollectionRun, Source } from "@/lib/client/types";
import { Badge, Card, EmptyState, ErrorState, LoadingBlock, Select } from "@/components/ui";

const runStatus: Record<string, { label: string; className: string }> = {
  success: { label: "成功", className: "bg-emerald-50 text-emerald-700 ring-emerald-600/15" },
  failed: { label: "失败", className: "bg-rose-50 text-rose-700 ring-rose-600/15" },
  running: { label: "运行中", className: "bg-blue-50 text-blue-700 ring-blue-600/15" },
};

// 未映射的 triggerType 用中文兜底，避免直接显示内部英文键。
const triggerLabels: Record<string, string> = { manual: "手动采集", schedule: "自动调度" };
function triggerLabel(type: string) {
  return triggerLabels[type] || "其他触发方式";
}

function duration(value: number | null) {
  if (value === null) return "—";
  if (value < 1000) return `${value} 毫秒`;
  return `${(value / 1000).toFixed(value < 10000 ? 1 : 0)} 秒`;
}

function RunList({ runs }: { runs: CollectionRun[] }) {
  if (!runs.length) return <EmptyState compact title="暂无运行记录" description="手动采集或自动调度执行后，抓取、入库、去重和过滤数量会记录在这里。" />;
  return (
    <ol className="divide-y divide-slate-100">
      {runs.map((run) => {
        const status = runStatus[run.status] || { label: "未知状态", className: "bg-slate-100 text-slate-600 ring-slate-500/10" };
        return (
          <li key={run.id} className="min-w-0 px-5 py-4 sm:px-6">
            <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <div className="flex min-w-0 flex-wrap items-center gap-2"><h3 className="break-words text-sm font-medium text-ink">{run.sourceName}</h3><Badge className={status.className} dot>{status.label}</Badge></div>
                <p className="mt-1 text-[11px] text-slate-400">{formatDateTime(run.startedAt, true)} · {triggerLabel(run.triggerType)} · 耗时 {duration(run.durationMs)}</p>
              </div>
              {run.finishedAt && <p className="shrink-0 text-[11px] text-slate-400">完成于 {formatDateTime(run.finishedAt)}</p>}
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-lg bg-slate-50 px-3 py-2"><dt className="text-[10px] text-slate-400">抓取</dt><dd className="mt-0.5 text-sm font-semibold text-slate-700">{run.fetchedCount}</dd></div>
              <div className="rounded-lg bg-emerald-50/70 px-3 py-2"><dt className="text-[10px] text-emerald-600">新增</dt><dd className="mt-0.5 text-sm font-semibold text-emerald-700">{run.insertedCount}</dd></div>
              <div className="rounded-lg bg-slate-50 px-3 py-2"><dt className="text-[10px] text-slate-400">去重</dt><dd className="mt-0.5 text-sm font-semibold text-slate-700">{run.duplicateCount}</dd></div>
              <div className="rounded-lg bg-slate-50 px-3 py-2"><dt className="text-[10px] text-slate-400">过滤</dt><dd className="mt-0.5 text-sm font-semibold text-slate-700">{run.filteredCount}</dd></div>
            </dl>
            {run.errorMessage && <div className="mt-3 min-w-0 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-700" role="alert"><span className="font-medium">{run.errorCode || "采集错误"}：</span><span className="break-words">{run.errorMessage}</span></div>}
          </li>
        );
      })}
    </ol>
  );
}

function SourceRuns({ sourceId, refreshKey }: { sourceId: string; refreshKey: number }) {
  const api = useApi<CollectionRun[]>(`/api/v1/sources/${sourceId}/runs`, undefined, refreshKey);
  if (api.loading && !api.data) return <LoadingBlock label="正在加载来源运行记录" />;
  return <>
    {api.error && <ErrorState compact={Boolean(api.data)} error={api.error} onRetry={api.refetch} />}
    {api.data && <RunList runs={api.data} />}
  </>;
}

export function CollectionRunsPanel({ sources, runs, loading, error, onRetry, refreshKey }: {
  sources: Source[];
  runs: CollectionRun[] | null;
  loading: boolean;
  error: Error | null;
  onRetry: () => void;
  refreshKey: number;
}) {
  const [sourceId, setSourceId] = useState("all");
  return (
    <Card className="min-w-0 overflow-hidden">
      <div className="flex min-w-0 flex-col gap-4 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex min-w-0 items-center gap-2"><History className="h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" /><div><h2 className="text-[15px] font-semibold text-ink">采集运行记录</h2><p className="mt-1 text-[11px] text-slate-400">全局显示最近 30 次；单来源显示最近 100 次真实运行</p></div></div>
        <label className="flex min-w-0 items-center gap-2 text-xs text-slate-500"><span className="shrink-0">筛选来源</span>
          <Select value={sourceId} onChange={(event) => setSourceId(event.target.value)} className="h-9 sm:w-52" aria-label="按数据源筛选运行记录">
            <option value="all">全部来源</option>
            {sources.map((source) => <option key={source.id} value={source.id}>{source.name}</option>)}
          </Select>
        </label>
      </div>
      {sourceId === "all" ? <>
        {loading && !runs && <LoadingBlock label="正在加载运行记录" />}
        {error && <ErrorState compact={Boolean(runs)} error={error} onRetry={onRetry} />}
        {runs && <RunList runs={runs} />}
      </> : <SourceRuns key={sourceId} sourceId={sourceId} refreshKey={refreshKey} />}
    </Card>
  );
}
