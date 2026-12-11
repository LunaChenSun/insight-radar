"use client";

import { AlertTriangle, Clock3, CloudOff, DatabaseZap, Radio, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { formatDateTime } from "@/lib/client/format";
import type { DataStatus } from "@/lib/client/types";
import type { StreamStatus } from "@/lib/client/api";
import { Badge, Button, cn } from "./ui";

const dataStatusMeta: Record<DataStatus, { label: string; className: string }> = {
  healthy: { label: "数据正常", className: "bg-emerald-50 text-emerald-700 ring-emerald-600/15" },
  stale: { label: "数据过期", className: "bg-amber-50 text-amber-700 ring-amber-600/15" },
  partial: { label: "部分数据", className: "bg-amber-50 text-amber-700 ring-amber-600/15" },
  empty: { label: "暂无数据", className: "bg-slate-100 text-slate-600 ring-slate-500/15" },
  demo: { label: "DEMO 演示数据", className: "bg-violet-50 text-violet-700 ring-violet-600/20" },
};

export function DataStatusBadge({ status }: { status?: DataStatus | string | null }) {
  // 支持 undefined / null（如全局健康接口尚未返回），以及未识别的状态值，统一中文兜底。
  if (!status) return null;
  const meta = dataStatusMeta[status as DataStatus] || dataStatusMeta.empty;
  return <Badge className={meta.className} dot>{meta.label}</Badge>;
}

const streamMeta: Record<StreamStatus, { label: string; className: string; pulse: boolean }> = {
  connecting: { label: "实时连接中", className: "bg-slate-100 text-slate-500 ring-slate-500/10", pulse: true },
  live: { label: "实时更新", className: "bg-emerald-50 text-emerald-700 ring-emerald-600/15", pulse: true },
  reconnecting: { label: "正在重连", className: "bg-amber-50 text-amber-700 ring-amber-600/15", pulse: true },
  offline: { label: "离线", className: "bg-slate-100 text-slate-500 ring-slate-500/10", pulse: false },
};

export function StreamStatusBadge({ status, onRetry }: { status: StreamStatus; onRetry?: () => void }) {
  const meta = streamMeta[status];
  const canRetry = (status === "offline" || status === "reconnecting") && Boolean(onRetry);
  return <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ring-1 ring-inset", meta.className)} role="status">
    <Radio className={cn("h-3 w-3", meta.pulse && status === "live" && "animate-pulse")} aria-hidden="true" />{meta.label}
    {canRetry && <button type="button" onClick={onRetry} className="ml-1 inline-flex items-center gap-1 rounded underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"><RefreshCw className="h-3 w-3" aria-hidden="true" />重新连接</button>}
  </span>;
}

export function UpdatedAt({ asOf }: { asOf?: number | null }) {
  return <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[11px] text-slate-400"><Clock3 className="h-3.5 w-3.5" aria-hidden="true" />更新于 {formatDateTime(asOf, true)}</span>;
}

export function PageHeader({ eyebrow, title, description, actions, status }: {
  eyebrow?: string;
  title: string;
  description: string;
  actions?: ReactNode;
  status?: ReactNode;
}) {
  return (
    <div className="mb-5 flex min-w-0 flex-col gap-4 sm:mb-6 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0">
        {eyebrow && <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-brand-600">{eyebrow}</p>}
        <div className="flex flex-wrap items-center gap-2.5"><h2 className="text-xl font-bold tracking-tight text-ink sm:text-2xl">{title}</h2>{status}</div>
        <p className="mt-2 max-w-3xl text-xs leading-5 text-slate-500 sm:text-sm">{description}</p>
      </div>
      {actions && <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function OfflineBanner() {
  return <div className="mb-4 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-100 px-4 py-3 text-xs text-slate-600" role="alert"><CloudOff className="h-4 w-4 shrink-0" />当前网络已断开，展示的是最近一次成功加载的数据。</div>;
}

export function DataNotice(_props: { status?: DataStatus | null; onRetry?: () => void }) {
  // 全局健康状态横幅已由 AppShell 在顶栏下方统一渲染，页面内不再重复堆叠第二条警告横幅。
  return null;
}
