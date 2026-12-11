"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, BellRing, Check, CheckCheck, Download, RefreshCw } from "lucide-react";
import { apiFetch, mutateApi, toQuery, useApi, useOnlineStatus } from "@/lib/client/api";
import { formatDateTime, severityMeta } from "@/lib/client/format";
import type { AlertItem, AlertListData, AlertRule } from "@/lib/client/types";
import type { AlertReview, AlertVerdict } from "@/lib/client/workflow-types";
import { OfflineBanner, PageHeader, UpdatedAt } from "@/components/status";
import { Badge, Button, Card, EmptyState, ErrorState, LoadingBlock, Textarea, Toast, cn } from "@/components/ui";
import { AlertExplanation } from "./alert-explanation";
import { AlertRulesPanel } from "./alert-rules";

type StatusFilter = "all" | "new" | "acknowledged";
type ReviewFilter = "all" | AlertVerdict | "unreviewed";
type ToastState = { message: string; tone: "success" | "error" };

const statusFilters: Array<{ value: StatusFilter; label: string }> = [
  { value: "all", label: "全部预警" },
  { value: "new", label: "待确认" },
  { value: "acknowledged", label: "已确认" },
];

const reviewFilters: Array<{ value: ReviewFilter; label: string }> = [
  { value: "all", label: "全部复核" },
  { value: "confirmed", label: "确认有效" },
  { value: "false_positive", label: "误报" },
  { value: "need_followup", label: "需跟进" },
  { value: "unreviewed", label: "未复核" },
];

const typeLabels: Record<string, string> = { heat_spike: "热度异常", major_negative: "重大负面", test: "测试通知" };

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "操作失败，请稍后重试";
}

const verdictOptions: Array<{ value: AlertVerdict; label: string }> = [
  { value: "confirmed", label: "确认有效" },
  { value: "false_positive", label: "误报" },
  { value: "need_followup", label: "需跟进" },
];
const verdictLabels: Record<AlertVerdict, string> = {
  confirmed: "确认有效", false_positive: "误报", need_followup: "需跟进",
};

/** 单条预警的复核结论区：确认有效 / 误报 / 需跟进 + 备注，保存后由父组件刷新。 */
function ReviewSection({ alertId, review, onReviewed, notify }: {
  alertId: string;
  review: AlertReview | undefined;
  onReviewed: () => void;
  notify: (message: string, tone?: "success" | "error") => void;
}) {
  const [verdict, setVerdict] = useState<AlertVerdict | null>(review?.verdict ?? null);
  const [conclusion, setConclusion] = useState(review?.conclusion ?? "");
  const [saving, setSaving] = useState(false);

  // 已有复核结论或刷新后，把服务端结果同步回本地草稿。
  useEffect(() => {
    setVerdict(review?.verdict ?? null);
    setConclusion(review?.conclusion ?? "");
  }, [review?.verdict, review?.conclusion, review?.updatedAt]);

  const save = async () => {
    if (!verdict) { notify("请先选择复核结论", "error"); return; }
    setSaving(true);
    try {
      await mutateApi<AlertReview>(`/api/v1/alerts/${encodeURIComponent(alertId)}/review`, "POST", { verdict, conclusion });
      notify("复核结论已保存");
      onReviewed();
    } catch (error) {
      notify(`保存失败：${messageOf(error)}`, "error");
    } finally { setSaving(false); }
  };

  return (
    <section className="mt-4 rounded-xl border border-slate-100 bg-slate-50/60 px-4 py-4" aria-label="复核结论">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-semibold text-slate-700">复核结论</h4>
        {review && <Badge className="bg-white text-slate-600 ring-slate-200">
          已复核 · {verdictLabels[review.verdict] ?? review.verdict}{review.reviewer ? ` · ${review.reviewer}` : ""} · {formatDateTime(review.updatedAt, true)}
        </Badge>}
      </div>
      <div className="mt-3 flex min-w-0 flex-wrap gap-2" role="group" aria-label="选择复核结论">
        {verdictOptions.map((option) => (
          <button key={option.value} type="button" aria-pressed={verdict === option.value} disabled={saving}
            onClick={() => setVerdict(option.value)}
            className={cn("h-8 rounded-lg border px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:opacity-50",
              verdict === option.value ? "border-brand-600 bg-brand-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50")}>
            {option.label}
          </button>
        ))}
      </div>
      <div className="mt-3 flex min-w-0 flex-col gap-2 sm:flex-row sm:items-end">
        <label className="min-w-0 flex-1">
          <span className="mb-1.5 block text-[11px] font-medium text-slate-500">备注（可选）</span>
          <Textarea aria-label="复核备注" maxLength={2000} rows={2} value={conclusion}
            placeholder="补充说明复核依据与后续处理" onChange={(event) => setConclusion(event.target.value)} className="text-xs" />
        </label>
        <Button size="sm" variant="primary" loading={saving} onClick={() => void save()} className="shrink-0" aria-label="保存复核结论">保存复核</Button>
      </div>
    </section>
  );
}

function AlertCard({ alert, acknowledging, disabled, onAcknowledge, review, onReviewed, notify }: {
  alert: AlertItem;
  acknowledging: boolean;
  disabled: boolean;
  onAcknowledge: (alert: AlertItem) => void;
  review: AlertReview | undefined;
  onReviewed: () => void;
  notify: (message: string, tone?: "success" | "error") => void;
}) {
  const severity = severityMeta[alert.severity] || { label: alert.severity || "未知", className: "bg-slate-100 text-slate-600 ring-slate-500/10" };
  return (
    <article className="min-w-0 px-5 py-5 sm:px-6">
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Badge className={severity.className} dot>{severity.label}</Badge>
            <Badge className="bg-slate-100 text-slate-600 ring-slate-500/10">{typeLabels[alert.type] || alert.type}</Badge>
            <Badge className={alert.status === "new" ? "bg-rose-50 text-rose-700 ring-rose-600/15" : "bg-emerald-50 text-emerald-700 ring-emerald-600/15"}>{alert.status === "new" ? "待确认" : "已确认"}</Badge>
          </div>
          <h3 className="mt-3 min-w-0 break-words text-sm font-semibold leading-6 text-ink sm:text-[15px]">{alert.title}</h3>
          <p className="mt-1.5 text-[11px] leading-5 text-slate-400">触发于 {formatDateTime(alert.triggeredAt, true)}{alert.ruleName ? ` · ${alert.ruleName}` : ""}</p>
        </div>
        {alert.status === "new" && (
          <Button size="sm" variant="primary" className="shrink-0 self-start" loading={acknowledging} disabled={disabled} onClick={() => onAcknowledge(alert)}>
            <Check className="h-3.5 w-3.5" aria-hidden="true" />确认预警
          </Button>
        )}
      </div>

      <AlertExplanation explanation={alert.explanation} />

      <div className="mt-4 flex min-w-0 flex-wrap items-center justify-between gap-3 text-xs">
        {alert.eventId ? (
          <Link href={`/events/${alert.eventId}`} className="inline-flex min-w-0 items-center gap-1.5 rounded-lg font-medium text-brand-700 hover:text-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2" aria-label={`查看关联事件：${alert.eventTitle || alert.title}`}>
            <span className="truncate">{alert.eventTitle || "查看关联事件"}</span><ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </Link>
        ) : <span className="text-slate-400">{alert.type === "test" ? "测试通知 · 无关联事件" : "关联事件当前不可用"}</span>}
        {alert.status === "acknowledged" && <span className="inline-flex items-center gap-1.5 text-emerald-700"><CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />确认于 {formatDateTime(alert.acknowledgedAt, true)}</span>}
      </div>

      <ReviewSection alertId={alert.id} review={review} onReviewed={onReviewed} notify={notify} />
    </article>
  );
}

function statusFromSearch(value: string | null): StatusFilter {
  return value === "new" || value === "acknowledged" ? value : "all";
}

export function AlertsPage() {
  const online = useOnlineStatus();
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlStatus = statusFromSearch(searchParams.get("status"));
  const [status, setStatus] = useState<StatusFilter>(urlStatus);
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>("all");
  useEffect(() => setStatus(urlStatus), [urlStatus]);
  const changeStatus = (next: StatusFilter) => {
    setStatus(next);
    router.replace(next === "all" ? "/alerts" : `/alerts?status=${next}`, { scroll: false });
  };
  const [refreshKey, setRefreshKey] = useState(0);
  const statusParam = status === "all" ? undefined : status;
  const reviewParam = reviewFilter === "all" ? undefined : reviewFilter;
  const alertsApi = useApi<AlertListData>("/api/v1/alerts", { status: statusParam, review: reviewParam }, refreshKey);
  const rulesApi = useApi<AlertRule[]>("/api/v1/alert-rules", undefined, refreshKey);
  const reviewsApi = useApi<AlertReview[]>("/api/v1/alert-reviews", undefined, refreshKey);
  const [acknowledgingId, setAcknowledgingId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  // 基于 nextCursor 的「加载更多」：追加页并维护游标。
  const [extraAlerts, setExtraAlerts] = useState<AlertItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState("");
  const pageRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    setExtraAlerts([]);
    setCursor(alertsApi.data?.nextCursor ?? null);
    setLoadMoreError("");
    setLoadingMore(false);
    return () => pageRequest.current?.abort();
  }, [alertsApi.data, statusParam, reviewParam]);

  const loadMore = useCallback(async () => {
    if (!cursor || loadingMore) return;
    const controller = new AbortController();
    pageRequest.current = controller;
    setLoadingMore(true);
    setLoadMoreError("");
    try {
      const result = await apiFetch<AlertListData>(`/api/v1/alerts${toQuery({ status: statusParam, review: reviewParam, cursor })}`, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setExtraAlerts((current) => {
        const seen = new Set(current.map((alert) => alert.id));
        return [...current, ...result.data.items.filter((alert) => !seen.has(alert.id))];
      });
      setCursor(result.data.nextCursor ?? null);
    } catch (error) {
      if (!controller.signal.aborted) setLoadMoreError(error instanceof Error ? error.message : "加载更多失败");
    } finally {
      if (!controller.signal.aborted) setLoadingMore(false);
    }
  }, [cursor, loadingMore, statusParam, reviewParam]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const notify = (message: string, tone: "success" | "error" = "success") => setToast({ message, tone });
  const refreshAll = () => setRefreshKey((value) => value + 1);

  const acknowledge = async (alert: AlertItem) => {
    setAcknowledgingId(alert.id);
    try {
      await mutateApi<{ id: string; status: string }>(`/api/v1/alerts/${alert.id}/acknowledge`, "POST");
      notify("预警已确认");
      alertsApi.refetch();
    } catch (error) {
      notify(`确认失败：${messageOf(error)}`, "error");
    } finally {
      setAcknowledgingId(null);
    }
  };

  const alerts = [...(alertsApi.data?.items || []), ...extraAlerts];
  const reviewMap = useMemo(() => new Map((reviewsApi.data ?? []).map((review) => [review.alertId, review])), [reviewsApi.data]);
  const total = alertsApi.data?.total ?? 0;
  const currentFilterLabel = statusFilters.find((filter) => filter.value === status)?.label || "预警";
  const exportCsv = () => {
    const link = document.createElement("a");
    link.href = `/api/v1/export${toQuery({ type: "alerts", status: statusParam, review: reviewParam })}`;
    link.download = `alerts-${Date.now()}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  return (
    <div className="min-w-0">
      {!online && <OfflineBanner />}
      <PageHeader eyebrow="ALERT CENTER" title="预警中心" description="查看预警级别、触发阈值与实际值，确认处理状态，并管理自动检测规则与真实 Webhook 投递。"
        status={<Badge className="bg-white text-slate-600 ring-slate-200">{alertsApi.data ? `${total} 条${currentFilterLabel}` : "—"}</Badge>}
        actions={<>
          {alertsApi.asOf && <UpdatedAt asOf={alertsApi.asOf} />}
          <Button onClick={exportCsv} aria-label="导出预警 CSV"><Download className="h-4 w-4" aria-hidden="true" />导出 CSV</Button>
          <Button onClick={refreshAll}><RefreshCw className="h-4 w-4" aria-hidden="true" />刷新</Button>
        </>} />

      <div className="space-y-7">
        <section className="min-w-0" aria-labelledby="alert-list-title">
          <Card className="min-w-0 overflow-hidden">
            <div className="border-b border-slate-100 px-5 py-4 sm:px-6">
              <div className="flex min-w-0 items-center gap-2"><BellRing className="h-4 w-4 text-brand-600" aria-hidden="true" /><h2 id="alert-list-title" className="text-[15px] font-semibold text-ink">预警记录</h2></div>
              <div className="mt-4 flex min-w-0 flex-wrap gap-2" role="group" aria-label="按确认状态筛选">
                {statusFilters.map((filter) => (
                  <button key={filter.value} type="button" aria-pressed={status === filter.value} onClick={() => changeStatus(filter.value)}
                    className={cn("h-8 rounded-lg border px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2", status === filter.value ? "border-brand-600 bg-brand-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50")}>
                    {filter.label}
                  </button>
                ))}
              </div>
              <div className="mt-2.5 flex min-w-0 flex-wrap items-center gap-2" role="group" aria-label="按复核结论筛选">
                <span className="text-[11px] font-medium text-slate-400">复核筛选</span>
                {reviewFilters.map((filter) => (
                  <button key={filter.value} type="button" aria-pressed={reviewFilter === filter.value} aria-label={`按复核筛选：${filter.label}`} onClick={() => setReviewFilter(filter.value)}
                    className={cn("h-7 rounded-lg border px-2.5 text-[11px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2", reviewFilter === filter.value ? "border-brand-600 bg-brand-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50")}>
                    {filter.label}
                  </button>
                ))}
              </div>
            </div>
            {alertsApi.loading && !alertsApi.data && <LoadingBlock label="正在加载预警记录" />}
            {alertsApi.error && <ErrorState compact={Boolean(alertsApi.data)} error={alertsApi.error} onRetry={alertsApi.refetch} />}
            {!alertsApi.loading && !alertsApi.error && alertsApi.data && alerts.length === 0 && reviewFilter === "all" && (
              <EmptyState title={status === "new" ? "没有待确认预警" : status === "acknowledged" ? "还没有已确认预警" : "暂无预警记录"}
                description={status === "new" ? "当前没有待处理的预警记录。系统会按规则持续检测新采集的信息。" : "采集并分析真实事件后，达到规则阈值的预警会显示在这里。"} />
            )}
            {!alertsApi.loading && !alertsApi.error && alertsApi.data && alerts.length === 0 && reviewFilter !== "all" && (
              <EmptyState compact title="当前复核筛选下没有预警" description="可以切换复核结论筛选，或点击「全部复核」查看全部记录。" />
            )}
            {alerts.length > 0 && <div className="divide-y divide-slate-100">{alerts.map((alert) => <AlertCard key={alert.id} alert={alert} acknowledging={acknowledgingId === alert.id} disabled={acknowledgingId !== null} onAcknowledge={(value) => void acknowledge(value)} review={reviewMap.get(alert.id)} onReviewed={refreshAll} notify={notify} />)}</div>}
            {alertsApi.data && alerts.length > 0 && <div className="border-t border-slate-100 px-5 py-3 sm:px-6">
              {loadMoreError && <p className="mb-2 text-xs text-rose-600" role="alert">{loadMoreError}</p>}
              {cursor ? <div className="flex items-center justify-between gap-3">
                <span className="text-[11px] text-slate-400">共 {total} 条，已展示 {alerts.length} 条</span>
                <Button size="sm" variant="ghost" loading={loadingMore} onClick={() => void loadMore()}>加载更多</Button>
              </div> : <p className="text-[11px] text-slate-400">共 {total} 条，已全部展示 {alerts.length} 条</p>}
            </div>}
          </Card>
        </section>

        <AlertRulesPanel rules={rulesApi.data} loading={rulesApi.loading} error={rulesApi.error} onRetry={rulesApi.refetch} onChanged={rulesApi.refetch} onTested={alertsApi.refetch} onNotify={notify} />
      </div>
      {toast && <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />}
    </div>
  );
}
