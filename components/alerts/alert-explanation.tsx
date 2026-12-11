"use client";

import { displayValue, readableKey } from "@/lib/client/format";

function explanationValue(key: string, value: unknown) {
  if (typeof value === "number" && key.toLowerCase().includes("ratio")) {
    return `${(value * 100).toFixed(value * 100 % 1 === 0 ? 0 : 1)}%`;
  }
  return displayValue(value);
}

// 未映射的英文键统一用中文兜底，不把内部键直接暴露给用户。
function labelOf(key: string) {
  const label = readableKey(key);
  return label === key ? `未知项（${key}）` : label;
}

export function AlertExplanation({ explanation }: { explanation: Record<string, unknown> }) {
  const message = typeof explanation.message === "string" ? explanation.message : "暂无文字说明，请查看下方触发指标。";
  const metrics = Object.entries(explanation).filter(([key]) => key !== "message").flatMap(([key, value]) => {
    if (key === "thresholds" && value && typeof value === "object" && !Array.isArray(value)) {
      return Object.entries(value as Record<string, unknown>).map(([nestedKey, nestedValue]) => ({ key: nestedKey, label: labelOf(nestedKey), value: nestedValue }));
    }
    return [{ key, label: labelOf(key), value }];
  });

  return (
    <div className="mt-4 min-w-0 rounded-xl border border-slate-200 bg-slate-50/80 p-4">
      <p className="break-words text-xs leading-6 text-slate-700"><span className="mr-2 font-medium text-slate-500">触发说明</span>{message}</p>
      {metrics.length > 0 && (
        <details className="mt-3">
          <summary className="inline-flex rounded text-xs font-medium text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2">查看阈值与实际值</summary>
          <dl className="mt-3 grid min-w-0 gap-2 sm:grid-cols-2">
            {metrics.map((metric, index) => (
              <div key={`${metric.key}-${index}`} className="flex min-w-0 items-start justify-between gap-3 rounded-lg bg-white px-3 py-2 text-xs ring-1 ring-inset ring-slate-200/70">
                <dt className="shrink-0 text-slate-400">{metric.label}</dt>
                <dd className="min-w-0 break-all text-right font-medium text-slate-700">{explanationValue(metric.key, metric.value)}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </div>
  );
}
