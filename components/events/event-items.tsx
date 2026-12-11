"use client";

import { useState } from "react";
import { ChevronDown, ExternalLink, FileText, MapPin } from "lucide-react";
import { displayValue, formatDateTime, formatNumber, formatRegionName, readableKey, sentimentMeta } from "@/lib/client/format";
import type { EventItem } from "@/lib/client/types";
import { Badge, Button, EmptyState, Panel } from "@/components/ui";

const clusterLabels: Record<string, string> = {
  reason: "聚类原因", keywords: "提取关键词", score: "综合相似度", titleScore: "标题相似度", contentScore: "正文相似度",
  timeScore: "时间相似度", commonKeywords: "共同关键词", shouldMerge: "达到合并条件", weights: "计算权重",
};

function recordOf(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function SentimentEvidence({ item }: { item: EventItem }) {
  const evidence = Array.isArray(item.sentimentEvidence) ? item.sentimentEvidence : [];
  return (
    <details className="group rounded-xl border border-slate-100 bg-slate-50/70 px-4 py-3">
      <summary className="flex items-center justify-between gap-3 rounded text-xs font-medium text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
        <span>情感证据（{evidence.length}）</span><ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="mt-3 border-t border-slate-200/70 pt-3">
        {evidence.length ? <ul className="space-y-2.5">{evidence.map((entry, index) => {
          const evidenceItem = recordOf(entry);
          if (!evidenceItem) return <li key={index} className="break-words text-xs text-slate-600">{displayValue(entry)}</li>;
          // 非正/负的 polarity（如中性）用中性样式，避免一律标成负面。
          const polarity: "positive" | "negative" | "neutral" = evidenceItem.polarity === "positive" ? "positive"
            : evidenceItem.polarity === "negative" ? "negative" : "neutral";
          return <li key={`${String(evidenceItem.term || "evidence")}-${index}`} className="text-xs leading-5 text-slate-600">
            <div className="flex flex-wrap items-center gap-2"><Badge className={sentimentMeta[polarity].className}>{String(evidenceItem.term || "未知词项")}</Badge><span>贡献 {displayValue(evidenceItem.contribution)}</span>{evidenceItem.negated === true && <Badge className="bg-amber-50 text-amber-700 ring-amber-600/15">受否定词影响</Badge>}</div>
            <p className="mt-1 break-words text-[11px] text-slate-400">基础分 {displayValue(evidenceItem.baseScore)} · 程度倍率 {displayValue(evidenceItem.degreeMultiplier)}{Array.isArray(evidenceItem.negations) && evidenceItem.negations.length > 0 ? ` · 否定词 ${displayValue(evidenceItem.negations)}` : ""}{Array.isArray(evidenceItem.degrees) && evidenceItem.degrees.length > 0 ? ` · 程度词 ${displayValue(evidenceItem.degrees)}` : ""}</p>
          </li>;
        })}</ul> : <p className="text-xs leading-5 text-slate-500">未提取到情感词证据，中性结果不代表内容已经人工审核。</p>}
        {item.sentiment && <p className="mt-3 text-[11px] text-slate-400">算法版本 {item.sentiment.algorithmVersion} · 得分 {formatNumber(item.sentiment.score, 3)} · 置信度 {formatNumber(item.sentiment.confidence * 100, 1)}%</p>}
      </div>
    </details>
  );
}

function ClusterExplanation({ item }: { item: EventItem }) {
  const explanation = recordOf(item.clusterExplanation) || {};
  const reasons = Array.isArray(explanation.explanation) ? explanation.explanation : [];
  const entries = Object.entries(explanation).filter(([key]) => key !== "explanation");
  return (
    <details className="group mt-2 rounded-xl border border-slate-100 bg-slate-50/70 px-4 py-3">
      <summary className="flex items-center justify-between gap-3 rounded text-xs font-medium text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
        <span>聚类解释</span><ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="mt-3 border-t border-slate-200/70 pt-3">
        {reasons.length > 0 && <ul className="mb-3 list-disc space-y-1 pl-4 text-xs leading-5 text-slate-600">{reasons.map((reason, index) => <li key={index} className="break-words">{displayValue(reason)}</li>)}</ul>}
        {entries.length ? <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-2">{entries.map(([key, value]) => <div key={key} className="min-w-0 text-xs"><dt className="text-slate-400">{clusterLabels[key] || readableKey(key)}</dt><dd className="mt-0.5 break-words leading-5 text-slate-600">{displayValue(value)}</dd></div>)}</dl> : reasons.length === 0 ? <p className="text-xs text-slate-500">该条目没有更多聚类解释。</p> : null}
      </div>
    </details>
  );
}

const INITIAL_ITEMS_LIMIT = 50;

export function EventItems({ items }: { items: EventItem[] }) {
  // 默认只渲染前 50 条，超过时提供「展开全部」，避免长事件一次性铺开海量 DOM。
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? items : items.slice(0, INITIAL_ITEMS_LIMIT);
  return (
    <Panel title="相关信息条目" description={items.length > INITIAL_ITEMS_LIMIT
      ? `共 ${formatNumber(items.length)} 条有效信息，按发布时间倒序排列；默认展示前 ${INITIAL_ITEMS_LIMIT} 条`
      : `共 ${formatNumber(items.length)} 条有效信息，按发布时间倒序排列`} contentClassName="!p-0">
      {!items.length ? <EmptyState title="暂无关联信息" description="该事件当前没有可展示的有效条目，可能已被清理或停用。" /> : <>
        <ol className="divide-y divide-slate-100">
        {shown.map((item) => {
          const originalUrl = item.url || item.canonicalUrl;
          return <li key={item.id} className="p-4 sm:p-5">
            <article>
              <div className="flex flex-wrap items-center gap-2">
                <Badge className="bg-blue-50 text-blue-700 ring-blue-600/10">{item.sourceName}</Badge><Badge>{item.platform}</Badge>
                {item.sentiment && <Badge className={sentimentMeta[item.sentiment.label].className} dot>{sentimentMeta[item.sentiment.label].label}</Badge>}
              </div>
              {originalUrl ? <a href={originalUrl} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex max-w-full items-start gap-2 break-words rounded text-[15px] font-semibold leading-6 text-ink hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                <span>{item.title}</span><ExternalLink className="mt-1 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" /><span className="sr-only">（在新窗口打开原文）</span>
              </a> : <h3 className="mt-3 break-words text-[15px] font-semibold leading-6 text-ink">{item.title}</h3>}
              {(item.summary || item.contentText) && <p className="mt-2 line-clamp-3 break-words text-xs leading-6 text-slate-600">{item.summary || item.contentText}</p>}
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" />{formatRegionName(item.regionCode)}</span>
                <span className="break-words">发布 {formatDateTime(item.publishedAt, true)}</span><span className="break-words">采集 {formatDateTime(item.fetchedAt, true)}</span>{item.author && <span className="break-words">作者 {item.author}</span>}
              </div>
              {!originalUrl && <p className="mt-2 text-[11px] text-amber-600">该条目未提供可用的原文链接。</p>}
              <div className="mt-4"><SentimentEvidence item={item} /><ClusterExplanation item={item} /></div>
              <p className="mt-3 flex items-center gap-1.5 text-[10px] text-slate-300"><FileText className="h-3 w-3" />条目 ID：{item.id}</p>
            </article>
          </li>;
        })}
        </ol>
        {items.length > INITIAL_ITEMS_LIMIT && <div className="border-t border-slate-100 p-4 text-center">
          <Button size="sm" variant="ghost" onClick={() => setExpanded((value) => !value)}>
            {expanded ? "收起" : `展开全部（${formatNumber(items.length)} 条）`}
          </Button>
        </div>}
      </>}
    </Panel>
  );
}
