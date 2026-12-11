"use client";

import { CheckCircle2, XCircle } from "lucide-react";
import type { TopicPreview, TopicPreviewItem } from "@/lib/client/types";
import { formatDateTime } from "@/lib/client/format";
import { Badge, EmptyState } from "@/components/ui";

function KeywordBadges({ values, excluded = false }: { values: string[]; excluded?: boolean }) {
  if (!values.length) return null;
  return (
    <div className="flex min-w-0 flex-wrap gap-1.5">
      {values.map((keyword) => (
        <Badge key={keyword} className={excluded ? "bg-rose-50 text-rose-700 ring-rose-600/15" : "bg-emerald-50 text-emerald-700 ring-emerald-600/15"}>
          {excluded ? "排除" : "命中"} · {keyword}
        </Badge>
      ))}
    </div>
  );
}

function PreviewResult({ entry, matched }: { entry: TopicPreviewItem; matched: boolean }) {
  const reasons = entry.result.explanation.reasons || [];
  return (
    <article className="min-w-0 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex min-w-0 items-start gap-3">
        {matched
          ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
          : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />}
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <h4 className="min-w-0 break-words text-sm font-medium text-ink">{entry.item.title}</h4>
            <span className="shrink-0 text-[11px] text-slate-400">得分 {entry.result.score}</span>
          </div>
          <p className="mt-1 break-words text-xs leading-5 text-slate-500">{entry.item.summary || "暂无摘要"}</p>
          <p className="mt-2 text-[11px] text-slate-400">
            {entry.item.platform} · {formatDateTime(entry.item.publishedAt ?? entry.item.fetchedAt, true)}
          </p>
          <div className="mt-2 space-y-1.5">
            <KeywordBadges values={entry.result.matchedKeywords} />
            <KeywordBadges values={entry.result.excludedKeywords} excluded />
          </div>
          {reasons.length > 0 && (
            <details className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
              <summary className="rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">查看匹配解释</summary>
              <ul className="mt-2 list-disc space-y-1 pl-4 leading-5">
                {reasons.map((reason, index) => <li key={`${index}-${reason}`} className="break-words">{reason}</li>)}
              </ul>
            </details>
          )}
        </div>
      </div>
    </article>
  );
}

export function TopicPreviewResults({ preview }: { preview: TopicPreview }) {
  if (preview.scanned === 0) {
    return <EmptyState compact title="暂无可预览内容" description="信息库当前没有有效条目。请先前往数据源手动采集，或等待调度器完成首次采集。" />;
  }

  return (
    <div className="min-w-0 space-y-5">
      <div className="grid grid-cols-3 gap-2 rounded-xl border border-brand-100 bg-brand-50/60 p-3 text-center" aria-live="polite">
        <div><p className="text-lg font-semibold text-ink">{preview.scanned}</p><p className="mt-0.5 text-[11px] text-slate-500">扫描条目</p></div>
        <div><p className="text-lg font-semibold text-emerald-700">{preview.matches.length}</p><p className="mt-0.5 text-[11px] text-slate-500">匹配样本</p></div>
        <div><p className="text-lg font-semibold text-slate-600">{preview.excluded.length}</p><p className="mt-0.5 text-[11px] text-slate-500">未匹配样本</p></div>
      </div>
      <p className="text-[11px] leading-5 text-slate-400">预览基于最近抓取的 {preview.scanned} 条有效信息，最多展示 30 条匹配与 10 条未匹配样本；保存并重处理后才会更新正式关联。</p>

      <section aria-labelledby="preview-matches-title">
        <h3 id="preview-matches-title" className="mb-2 text-xs font-semibold text-slate-700">匹配样本</h3>
        {preview.matches.length ? (
          <div className="space-y-2">{preview.matches.map((entry) => <PreviewResult key={entry.item.id} entry={entry} matched />)}</div>
        ) : (
          <EmptyState compact title="没有匹配样本" description="可调整包含词或排除词后重新预览。未配置包含词时会匹配全部，但排除词始终优先。" />
        )}
      </section>

      {preview.excluded.length > 0 && (
        <section aria-labelledby="preview-excluded-title">
          <h3 id="preview-excluded-title" className="mb-2 text-xs font-semibold text-slate-700">未匹配 / 排除样本</h3>
          <div className="space-y-2">{preview.excluded.map((entry) => <PreviewResult key={entry.item.id} entry={entry} matched={false} />)}</div>
        </section>
      )}
    </div>
  );
}
