"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, BarChart3, Clock3, Download, Layers, Link2, RefreshCw, Sparkles, Tag } from "lucide-react";
import { apiFetch, mutateApi, toQuery, useApi } from "@/lib/client/api";
import { formatDateTime, formatNumber } from "@/lib/client/format";
import type {
  GenerateLabelCasesResult, LabelCase, LabelCasesData, LabelContext, LabelDecisionInput, LabelEvaluation,
} from "@/lib/client/label-types";
import { DataNotice, PageHeader, UpdatedAt } from "@/components/status";
import { Badge, Button, Card, EmptyState, ErrorState, Input, LoadingBlock, Toast, cn } from "@/components/ui";

type KindFilter = "all" | "event_pair" | "story_pair";
type StatusFilter = "all" | "pending" | "labeled";
type ToastState = { message: string; tone: "success" | "error" };
type DecisionLabel = LabelDecisionInput["label"];

const PAGE_SIZE = 20;

const kindFilters: Array<{ value: KindFilter; label: string }> = [
  { value: "all", label: "全部类型" },
  { value: "event_pair", label: "事件对" },
  { value: "story_pair", label: "议题对" },
];
const statusFilters: Array<{ value: StatusFilter; label: string }> = [
  { value: "all", label: "全部状态" },
  { value: "pending", label: "待标注" },
  { value: "labeled", label: "已标注" },
];

const kindMeta: Record<string, { label: string; className: string }> = {
  event_pair: { label: "事件对", className: "bg-blue-50 text-blue-700 ring-blue-600/15" },
  story_pair: { label: "议题对", className: "bg-violet-50 text-violet-700 ring-violet-600/15" },
};

const labelMeta: Record<string, { label: string; className: string; button: string }> = {
  same: { label: "同一事件", className: "bg-emerald-50 text-emerald-700 ring-emerald-600/15", button: "标记为同一事件" },
  different: { label: "不同事件", className: "bg-rose-50 text-rose-700 ring-rose-600/15", button: "标记为不同事件" },
  skip: { label: "已跳过", className: "bg-slate-100 text-slate-600 ring-slate-500/10", button: "跳过该案例" },
};

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "操作失败，请稍后重试";
}

function contextNumber(context: LabelContext, key: string): number | null {
  const value = context[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** 把服务端写入 contextJson 的指标压缩成一行可读的中文摘要。 */
function ContextSummary({ item }: { item: LabelCase }) {
  const chips: string[] = [];
  if (item.kind === "event_pair") {
    const titleJaccard = contextNumber(item.context, "titleJaccard");
    const contentSimilarity = contextNumber(item.context, "contentSimilarity");
    const timeDiffHours = contextNumber(item.context, "timeDiffHours");
    if (titleJaccard !== null) chips.push(`标题 Jaccard ${formatNumber(titleJaccard, 3)}`);
    if (contentSimilarity !== null) chips.push(`内容相似度 ${formatNumber(contentSimilarity, 3)}`);
    if (timeDiffHours !== null) chips.push(`时间差 ${formatNumber(timeDiffHours, 1)} 小时`);
    if (item.context.sameEvent === true) chips.push("当前属于同一事件");
    else if (item.context.sameEvent === false) chips.push("当前属于不同事件");
  } else {
    const commonCount = contextNumber(item.context, "commonKeywordCount") ?? item.commonKeywords.length;
    const jaccard = contextNumber(item.context, "keywordJaccard");
    chips.push(`共同关键词 ${formatNumber(commonCount)} 个`);
    if (jaccard !== null) chips.push(`关键词 Jaccard ${formatNumber(jaccard, 3)}`);
    if (item.context.sameStory === true) chips.push("同一议题簇");
    else if (item.context.sameStory === false) chips.push("跨议题簇");
  }
  if (chips.length === 0) return null;
  return (
    <div className="mt-3 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500" aria-label="候选上下文指标">
      {chips.map((chip) => <span key={chip} className="inline-flex min-w-0 items-center gap-1 break-words">{chip}</span>)}
    </div>
  );
}

function contextText(context: LabelContext, key: string): string | null {
  const value = context[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function LabelCard({ item, pending, disabled, shortcutTarget, onDecide }: {
  item: LabelCase;
  pending: boolean;
  disabled: boolean;
  shortcutTarget: boolean;
  onDecide: (caseId: string, label: DecisionLabel, note?: string) => void;
}) {
  const kind = kindMeta[item.kind] ?? { label: item.kind, className: "" };
  const decision = item.decision;
  const activeRing = "ring-2 ring-brand-500 ring-offset-1";
  const [note, setNote] = useState(decision?.note ?? "");
  const leftSummary = contextText(item.context, "leftSummary");
  const rightSummary = contextText(item.context, "rightSummary");
  const leftEventId = contextText(item.context, "leftEventId");
  const rightEventId = contextText(item.context, "rightEventId");

  useEffect(() => {
    setNote(decision?.note ?? "");
  }, [item.id, decision?.note, decision?.updatedAt]);

  useEffect(() => {
    if (!shortcutTarget || disabled || item.status !== "pending") return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.repeat || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.isContentEditable || target?.closest("input, textarea, select")) return;
      const labels: Record<string, DecisionLabel> = { "1": "same", "2": "different", "3": "skip" };
      const label = labels[event.key];
      if (!label) return;
      event.preventDefault();
      onDecide(item.id, label, note.trim());
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [shortcutTarget, disabled, item.status, item.id, note, onDecide]);

  return (
    <article className="min-w-0 px-5 py-5 sm:px-6">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Badge className={kind.className}>{kind.label}</Badge>
        {decision
          ? <Badge className={labelMeta[decision.label]?.className ?? ""}>已标注 · {labelMeta[decision.label]?.label ?? decision.label}</Badge>
          : <Badge className="bg-amber-50 text-amber-700 ring-amber-600/15">待标注</Badge>}
        <Badge className="bg-white text-slate-600 ring-slate-200">相似度 {formatNumber(item.similarity, 3)}</Badge>
        <span className="inline-flex min-w-0 items-center gap-1 text-[11px] text-slate-400"><Clock3 className="h-3 w-3 shrink-0" aria-hidden="true" />{formatDateTime(item.createdAt, true)}</span>
      </div>

      <div className="mt-3 grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col rounded-xl border border-slate-100 bg-slate-50/60 p-3">
          <p className="mb-1 flex items-center gap-1 text-[10px] font-medium text-slate-400"><Link2 className="h-3 w-3" aria-hidden="true" />候选 A</p>
          <p className="break-words text-sm font-medium leading-6 text-ink">{item.leftTitle}</p>
          {leftSummary && <p className="mt-1.5 line-clamp-3 break-words text-xs leading-5 text-slate-500">{leftSummary}</p>}
          {leftEventId && (
            <Link href={`/events/${encodeURIComponent(leftEventId)}`} className="mt-2 inline-flex items-center gap-1 self-start rounded text-[11px] font-medium text-brand-700 hover:text-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
              <span>查看事件详情</span><ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          )}
        </div>
        <div className="flex min-w-0 flex-col rounded-xl border border-slate-100 bg-slate-50/60 p-3">
          <p className="mb-1 flex items-center gap-1 text-[10px] font-medium text-slate-400"><Link2 className="h-3 w-3" aria-hidden="true" />候选 B</p>
          <p className="break-words text-sm font-medium leading-6 text-ink">{item.rightTitle ?? "—"}</p>
          {rightSummary && <p className="mt-1.5 line-clamp-3 break-words text-xs leading-5 text-slate-500">{rightSummary}</p>}
          {rightEventId && (
            <Link href={`/events/${encodeURIComponent(rightEventId)}`} className="mt-2 inline-flex items-center gap-1 self-start rounded text-[11px] font-medium text-brand-700 hover:text-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
              <span>查看事件详情</span><ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>

      {item.commonKeywords.length > 0 && (
        <div className="mt-3 flex min-w-0 flex-wrap items-center gap-1.5" aria-label="共同关键词">
          <Tag className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
          {item.commonKeywords.slice(0, 10).map((keyword) => <Badge key={keyword} className="bg-slate-50 text-slate-600 ring-slate-500/10">{keyword}</Badge>)}
        </div>
      )}

      <ContextSummary item={item} />

      <div className="mt-4 flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1 sm:max-w-xs">
          <Input aria-label="标注备注" maxLength={2000} value={note} disabled={disabled}
            onChange={(event) => setNote(event.target.value)}
            placeholder="备注说明（可选，点击下方按钮一并提交）" className="h-8 text-xs" />
        </div>
        <div className="flex min-w-0 flex-wrap gap-2" role="group" aria-label="标注决策">
          <Button size="sm" variant="secondary" loading={pending} disabled={disabled}
            aria-label={labelMeta.same.button} aria-pressed={decision?.label === "same"}
            className={cn(decision?.label === "same" && activeRing)}
            onClick={() => onDecide(item.id, "same", note.trim())}>同一事件</Button>
          <Button size="sm" variant="secondary" loading={pending} disabled={disabled}
            aria-label={labelMeta.different.button} aria-pressed={decision?.label === "different"}
            className={cn(decision?.label === "different" && activeRing)}
            onClick={() => onDecide(item.id, "different", note.trim())}>不同事件</Button>
          <Button size="sm" variant="ghost" loading={pending} disabled={disabled}
            aria-label={labelMeta.skip.button} aria-pressed={decision?.label === "skip"}
            className={cn(decision?.label === "skip" && activeRing)}
            onClick={() => onDecide(item.id, "skip", note.trim())}>跳过</Button>
        </div>
      </div>
    </article>
  );
}

function EvaluationCard({ evaluation }: { evaluation: LabelEvaluation }) {
  if (!evaluation.enough) {
    return (
      <div className="min-w-0 px-5 py-5 sm:px-6">
        <p className="text-sm font-medium text-amber-800">评估数据不足</p>
        <p className="mt-1.5 max-w-2xl break-words text-xs leading-6 text-slate-500">{evaluation.message}</p>
        <p className="mt-2 text-[11px] text-slate-400">当前有效事件对标注 {formatNumber(evaluation.labeledEventPairs)} 条 · 同一事件 {formatNumber(evaluation.sameCount)} 条 · 不同事件 {formatNumber(evaluation.differentCount)} 条</p>
      </div>
    );
  }
  return (
    <div className="min-w-0 px-5 py-5 sm:px-6">
      <div className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="min-w-0 rounded-xl border border-brand-100 bg-brand-50/50 p-3">
          <p className="text-[10px] font-medium text-slate-500">推荐阈值</p>
          <p className="mt-1 text-lg font-bold text-brand-700">{evaluation.recommendedThreshold?.toFixed(2) ?? "—"}</p>
          <p className="mt-0.5 text-[10px] text-slate-400">F1 {formatNumber(evaluation.recommendedF1, 3)}</p>
        </div>
        <div className="min-w-0 rounded-xl border border-slate-100 bg-slate-50/60 p-3">
          <p className="text-[10px] font-medium text-slate-500">有效标注</p>
          <p className="mt-1 text-lg font-bold text-ink">{formatNumber(evaluation.labeledEventPairs)}</p>
          <p className="mt-0.5 text-[10px] text-slate-400">事件对</p>
        </div>
        <div className="min-w-0 rounded-xl border border-slate-100 bg-slate-50/60 p-3">
          <p className="text-[10px] font-medium text-slate-500">同一事件</p>
          <p className="mt-1 text-lg font-bold text-emerald-700">{formatNumber(evaluation.sameCount)}</p>
          <p className="mt-0.5 text-[10px] text-slate-400">正样本</p>
        </div>
        <div className="min-w-0 rounded-xl border border-slate-100 bg-slate-50/60 p-3">
          <p className="text-[10px] font-medium text-slate-500">不同事件</p>
          <p className="mt-1 text-lg font-bold text-rose-600">{formatNumber(evaluation.differentCount)}</p>
          <p className="mt-0.5 text-[10px] text-slate-400">负样本</p>
        </div>
      </div>

      <p className="mt-5 text-[11px] font-medium text-slate-500">阈值 0.50–0.75（步长 0.05）· P 精确率 / R 召回率 / F1</p>
      <div className="mt-2 flex min-w-0 flex-wrap gap-2">
        {evaluation.coarseThresholds.map((metric) => (
          <div key={metric.threshold} className="min-w-0 rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2 text-[11px] leading-5">
            <span className="font-semibold text-ink">{metric.threshold.toFixed(2)}</span>
            <span className="ml-2 text-slate-500">P {formatNumber(metric.precision, 2)} · R {formatNumber(metric.recall, 2)} · F1 {formatNumber(metric.f1, 2)}</span>
          </div>
        ))}
      </div>

      <p className="mt-5 text-[11px] font-medium text-slate-500">议题对分桶（总 / 同一事件 / 不同事件 / 跳过）</p>
      <div className="mt-2 flex min-w-0 flex-wrap gap-2">
        {evaluation.storyPairBuckets.byCommonKeywordCount.map((bucket) => (
          <div key={`c-${bucket.bucket}`} className="min-w-0 rounded-lg border border-slate-100 px-3 py-2 text-[11px] leading-5">
            <span className="font-semibold text-ink">共词 {bucket.bucket}</span>
            <span className="ml-2 text-slate-500">{bucket.total} / {bucket.same} / {bucket.different} / {bucket.skip}</span>
          </div>
        ))}
      </div>
      <div className="mt-2 flex min-w-0 flex-wrap gap-2">
        {evaluation.storyPairBuckets.byJaccard.map((bucket) => (
          <div key={`j-${bucket.bucket}`} className="min-w-0 rounded-lg border border-slate-100 px-3 py-2 text-[11px] leading-5">
            <span className="font-semibold text-ink">J {bucket.bucket}</span>
            <span className="ml-2 text-slate-500">{bucket.total} / {bucket.same} / {bucket.different} / {bucket.skip}</span>
          </div>
        ))}
      </div>
      <p className="mt-4 break-words text-[11px] leading-5 text-slate-400">{evaluation.message}</p>
    </div>
  );
}

export function LabelsPage() {
  const [kind, setKind] = useState<KindFilter>("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [refreshKey, setRefreshKey] = useState(0);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [generating, setGenerating] = useState(false);
  const [pendingDecisionId, setPendingDecisionId] = useState<string | null>(null);

  const baseParams = useMemo(() => ({
    kind: kind === "all" ? undefined : kind,
    status: status === "all" ? undefined : status,
    limit: PAGE_SIZE,
    pagination: "keyset",
  }), [kind, status]);

  const casesApi = useApi<LabelCasesData>("/api/v1/labels", baseParams, refreshKey);
  const evalApi = useApi<LabelEvaluation>("/api/v1/labels", { view: "evaluation" }, refreshKey);

  // 基于 nextCursor 的「加载更多」：追加页并维护游标；标注结果就地更新以保留翻页进度。
  const [extraCases, setExtraCases] = useState<LabelCase[]>([]);
  const [updatedCases, setUpdatedCases] = useState<Record<string, LabelCase>>({});
  const [countDelta, setCountDelta] = useState({ labeled: 0, pending: 0 });
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState("");
  const pageRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    setExtraCases([]);
    setUpdatedCases({});
    setCountDelta({ labeled: 0, pending: 0 });
    setCursor(casesApi.data?.nextCursor ?? null);
    setLoadMoreError("");
    setLoadingMore(false);
    return () => pageRequest.current?.abort();
  }, [casesApi.data, kind, status]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const notify = (message: string, tone: "success" | "error" = "success") => setToast({ message, tone });
  const refreshAll = useCallback(() => setRefreshKey((value) => value + 1), []);

  const loadMore = useCallback(async () => {
    if (!cursor || loadingMore) return;
    const controller = new AbortController();
    pageRequest.current = controller;
    setLoadingMore(true);
    setLoadMoreError("");
    try {
      const result = await apiFetch<LabelCasesData>(`/api/v1/labels${toQuery({ ...baseParams, cursor })}`, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setExtraCases((current) => {
        const seen = new Set(current.map((item) => item.id));
        return [...current, ...result.data.items.filter((item) => !seen.has(item.id))];
      });
      setCursor(result.data.nextCursor);
    } catch (error) {
      if (!controller.signal.aborted) setLoadMoreError(messageOf(error));
    } finally {
      if (!controller.signal.aborted) setLoadingMore(false);
    }
  }, [cursor, loadingMore, baseParams]);

  const generate = async () => {
    setGenerating(true);
    try {
      const result = await mutateApi<GenerateLabelCasesResult>("/api/v1/labels", "POST", { action: "generate", limit: 300 });
      notify(`已新增 ${result.data.generated} 条候选（事件对 ${result.data.eventPairs} 条、议题对 ${result.data.storyPairs} 条）`);
      refreshAll();
    } catch (error) {
      notify(`生成失败：${messageOf(error)}`, "error");
    } finally {
      setGenerating(false);
    }
  };

  const rawCases = [...(casesApi.data?.items ?? []), ...extraCases];
  const cases = rawCases.map((entry) => updatedCases[entry.id] ?? entry)
    .filter((entry) => status === "all" || entry.status === status);
  const firstPendingId = cases.find((entry) => entry.status === "pending")?.id;

  const decide = useCallback(async (caseId: string, label: DecisionLabel, note?: string) => {
    const previous = updatedCases[caseId] ?? rawCases.find((entry) => entry.id === caseId);
    setPendingDecisionId(caseId);
    try {
      const result = await mutateApi<LabelCase>(`/api/v1/labels/${encodeURIComponent(caseId)}/decision`, "POST", { label, note });
      setUpdatedCases((current) => ({ ...current, [caseId]: result.data }));
      if (previous?.status === "pending" && result.data.status === "labeled") {
        setCountDelta((delta) => ({ labeled: delta.labeled + 1, pending: delta.pending - 1 }));
      }
      notify(label === "same" ? "已标记为同一事件" : label === "different" ? "已标记为不同事件" : "已跳过该案例");
      evalApi.refetch();
    } catch (error) {
      notify(`保存失败：${messageOf(error)}`, "error");
    } finally {
      setPendingDecisionId(null);
    }
  }, [updatedCases, rawCases, evalApi]);


  const exportCsv = () => {
    const link = document.createElement("a");
    link.href = "/api/v1/labels?format=csv";
    link.download = `labels-${Date.now()}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const pendingCount = Math.max(0, (casesApi.data?.pendingCount ?? 0) + countDelta.pending);
  const labeledCount = Math.max(0, (casesApi.data?.labeledCount ?? 0) + countDelta.labeled);
  const total = (casesApi.data?.total ?? 0) + (status === "pending" ? countDelta.pending : 0);

  return (
    <div className="min-w-0">
      <PageHeader
        eyebrow="ANNOTATION REVIEW"
        title="人工标注评估"
        description="对真实数据生成的事件对 / 议题对候选进行人工标注（同一事件 / 不同事件 / 跳过），再据标注结果评估聚类相似度阈值；候选只来自真实条目与议题簇，不预置任何结论。"
        status={<div className="flex min-w-0 flex-wrap items-center gap-2">
          <Badge className="bg-amber-50 text-amber-700 ring-amber-600/15">待标注 {formatNumber(pendingCount)}</Badge>
          <Badge className="bg-emerald-50 text-emerald-700 ring-emerald-600/15">已标注 {formatNumber(labeledCount)}</Badge>
        </div>}
        actions={<>
          <UpdatedAt asOf={casesApi.asOf} />
          <Button onClick={refreshAll} loading={casesApi.loading && !casesApi.data} aria-label="刷新标注列表"><RefreshCw className="h-4 w-4" aria-hidden="true" />刷新</Button>
          <Button onClick={() => void generate()} loading={generating} aria-label="生成待标注候选"><Sparkles className="h-4 w-4" aria-hidden="true" />生成候选</Button>
          <Button onClick={exportCsv} aria-label="导出标注结果 CSV"><Download className="h-4 w-4" aria-hidden="true" />导出 CSV</Button>
        </>}
      />
      <DataNotice status={casesApi.data?.dataStatus} onRetry={refreshAll} />

      <div className="space-y-6">
        <section className="min-w-0" aria-labelledby="evaluation-title">
          <Card className="min-w-0 overflow-hidden">
            <div className="flex min-w-0 items-center gap-2 border-b border-slate-100 px-5 py-4 sm:px-6">
              <BarChart3 className="h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
              <h2 id="evaluation-title" className="text-[15px] font-semibold text-ink">评估结果摘要</h2>
            </div>
            {evalApi.loading && !evalApi.data && <LoadingBlock label="正在计算阈值评估" />}
            {evalApi.error && <ErrorState compact error={evalApi.error} onRetry={evalApi.refetch} />}
            {evalApi.data && <EvaluationCard evaluation={evalApi.data} />}
          </Card>
        </section>

        <section className="min-w-0" aria-labelledby="cases-title">
          <Card className="min-w-0 overflow-hidden">
            <div className="border-b border-slate-100 px-5 py-4 sm:px-6">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <Layers className="h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                <h2 id="cases-title" className="text-[15px] font-semibold text-ink">待标注案例</h2>
                <Badge className="bg-slate-100 text-slate-500 ring-slate-500/10 sm:ml-auto">快捷键：1 同一 · 2 不同 · 3 跳过</Badge>
              </div>
              <div className="mt-4 flex min-w-0 flex-col gap-3">
                <div className="flex min-w-0 flex-wrap gap-2" role="group" aria-label="按类型筛选">
                  {kindFilters.map((filter) => (
                    <button key={filter.value} type="button" aria-pressed={kind === filter.value} aria-label={`按类型筛选：${filter.label}`} onClick={() => setKind(filter.value)}
                      className={cn("h-8 rounded-lg border px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2", kind === filter.value ? "border-brand-600 bg-brand-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50")}>
                      {filter.label}
                    </button>
                  ))}
                </div>
                <div className="flex min-w-0 flex-wrap gap-2" role="group" aria-label="按状态筛选">
                  {statusFilters.map((filter) => (
                    <button key={filter.value} type="button" aria-pressed={status === filter.value} aria-label={`按状态筛选：${filter.label}`} onClick={() => setStatus(filter.value)}
                      className={cn("h-8 rounded-lg border px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2", status === filter.value ? "border-brand-600 bg-brand-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50")}>
                      {filter.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {casesApi.loading && !casesApi.data && <LoadingBlock label="正在加载标注案例" />}
            {casesApi.error && <ErrorState compact={Boolean(casesApi.data)} error={casesApi.error} onRetry={casesApi.refetch} />}
            {casesApi.error && casesApi.data && <div className="flex items-center gap-2 border-b border-amber-100 bg-amber-50 px-5 py-2 text-xs text-amber-800 sm:px-6" role="alert">刷新失败，当前展示最近一次成功加载的数据。</div>}
            {!casesApi.loading && !casesApi.error && casesApi.data && cases.length === 0 && !cursor && (
              <EmptyState title="暂无标注案例" description="当前筛选下没有案例。可点击「生成候选」从真实数据生成待标注样本，或调整筛选条件。" action={<Button size="sm" variant="primary" loading={generating} onClick={() => void generate()} aria-label="生成待标注候选">生成候选</Button>} />
            )}
            {cases.length > 0 && <ol className="divide-y divide-slate-100">
              {cases.map((item) => <li key={item.id} className="min-w-0">
                <LabelCard item={item} pending={pendingDecisionId === item.id} disabled={pendingDecisionId !== null} shortcutTarget={item.id === firstPendingId} onDecide={decide} />
              </li>)}
            </ol>}
            {casesApi.data && (cases.length > 0 || cursor) && <div className="border-t border-slate-100 px-5 py-3 sm:px-6">
              {loadMoreError && <p className="mb-2 text-xs text-rose-600" role="alert">{loadMoreError}</p>}
              {cursor
                ? <div className="flex min-w-0 items-center justify-between gap-3">
                    <span className="text-[11px] text-slate-400">当前筛选共 {formatNumber(total)} 条，已展示 {formatNumber(cases.length)} 条</span>
                    <Button size="sm" variant="ghost" loading={loadingMore} onClick={() => void loadMore()} aria-label="加载更多标注案例">加载更多</Button>
                  </div>
                : <p className="text-[11px] text-slate-400">当前筛选共 {formatNumber(total)} 条，已全部展示 {formatNumber(cases.length)} 条</p>}
            </div>}
          </Card>
        </section>
      </div>
      {toast && <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />}
    </div>
  );
}
