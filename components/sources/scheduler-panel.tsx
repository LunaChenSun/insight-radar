"use client";

import { Activity, AlertCircle, CalendarClock, ScanSearch } from "lucide-react";
import { formatDateTime } from "@/lib/client/format";
import type { SchedulerStatus } from "@/lib/client/types";
import { Badge, Card, ErrorState, LoadingBlock } from "@/components/ui";

function timeValue(value: unknown) {
  return typeof value === "number" ? value : null;
}

export function SchedulerPanel({ scheduler, loading, error, onRetry }: {
  scheduler: SchedulerStatus | null;
  loading: boolean;
  error: Error | null;
  onRetry: () => void;
}) {
  const lastError = typeof scheduler?.lastError === "string" ? scheduler.lastError : "";
  return (
    <Card className="min-w-0 overflow-hidden">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
        <div className="flex items-center gap-2"><CalendarClock className="h-4 w-4 text-brand-600" aria-hidden="true" /><h2 className="text-[15px] font-semibold text-ink">调度状态</h2></div>
        {scheduler && <div className="flex min-w-0 flex-wrap gap-2">
          <Badge className={scheduler.started === true ? "bg-emerald-50 text-emerald-700 ring-emerald-600/15" : "bg-slate-100 text-slate-600 ring-slate-500/10"} dot>{scheduler.started === true ? "调度器已启动" : "调度器未启动"}</Badge>
          {scheduler.collecting === true && <Badge className="bg-blue-50 text-blue-700 ring-blue-600/15" dot>批量采集中</Badge>}
        </div>}
      </div>
      {loading && !scheduler && <LoadingBlock label="正在读取调度器状态" />}
      {error && <ErrorState compact={Boolean(scheduler)} error={error} onRetry={onRetry} />}
      {scheduler && (
        <div className="p-5 sm:p-6">
          <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="min-w-0 rounded-xl bg-slate-50 p-4"><p className="flex items-center gap-1.5 text-[11px] text-slate-400"><Activity className="h-3.5 w-3.5" aria-hidden="true" />自动采集</p><p className="mt-2 text-sm font-medium text-slate-700">{scheduler.collectEnabled === true ? "已启用" : "已禁用"}</p></div>
            <div className="min-w-0 rounded-xl bg-slate-50 p-4"><p className="flex items-center gap-1.5 text-[11px] text-slate-400"><ScanSearch className="h-3.5 w-3.5" aria-hidden="true" />预警扫描</p><p className="mt-2 text-sm font-medium text-slate-700">{scheduler.alertScanEnabled === true ? "已启用" : "已禁用"}</p></div>
            <div className="min-w-0 rounded-xl bg-slate-50 p-4"><p className="text-[11px] text-slate-400">最近调度采集</p><p className="mt-2 break-words text-sm font-medium text-slate-700">{formatDateTime(timeValue(scheduler.lastCollectionAt), true)}</p></div>
            <div className="min-w-0 rounded-xl bg-slate-50 p-4"><p className="text-[11px] text-slate-400">最近分析任务</p><p className="mt-2 break-words text-sm font-medium text-slate-700">{formatDateTime(timeValue(scheduler.lastAnalysisAt), true)}</p></div>
          </div>
          {lastError && <div className="mt-4 flex min-w-0 items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs leading-5 text-rose-700" role="alert"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><p className="min-w-0 break-words"><span className="font-medium">调度器最近错误：</span>{lastError}</p></div>}
        </div>
      )}
    </Card>
  );
}
