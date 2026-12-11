"use client";

import { useEffect, useState } from "react";
import { BellRing, Send, Settings2 } from "lucide-react";
import { mutateApi } from "@/lib/client/api";
import { displayValue, formatDateTime, readableKey } from "@/lib/client/format";
import type { AlertRule } from "@/lib/client/types";
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, LoadingBlock, Toggle } from "@/components/ui";

type Notify = (message: string, tone?: "success" | "error") => void;
type BusyRule = { id: string; action: "enabled" | "webhook" | "cooldown" | "test" } | null;

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "操作失败，请稍后重试";
}

const configLabels: Record<string, string> = {
  windowHours: "监测窗口（小时）",
  minItems: "最少条目",
  minBaseline: "最少基线小时",
  robustSigmaMultiplier: "稳健阈值倍数",
  minHeatIncrease: "最低热度增量",
  minNegativeItems: "最少负面条目",
  minNegativeRatio: "最低负面占比",
  minSources: "最少来源数",
  minHeat: "最低热度",
  minEvidenceItems: "最少证据条目",
};

function configText(key: string, value: number) {
  if (key.toLowerCase().includes("ratio")) return `${(value * 100).toFixed(0)}%`;
  return displayValue(value);
}

function configLabel(key: string) {
  return configLabels[key] || readableKey(key);
}

function RuleCard({ rule, busy, onPatch, onTest }: {
  rule: AlertRule;
  busy: BusyRule;
  onPatch: (rule: AlertRule, body: { enabled?: boolean; webhookEnabled?: boolean; cooldownMinutes?: number }, action: "enabled" | "webhook" | "cooldown") => Promise<void>;
  onTest: (rule: AlertRule) => Promise<void>;
}) {
  const [cooldown, setCooldown] = useState(String(rule.cooldownMinutes));
  const [error, setError] = useState("");
  const disabled = busy !== null;
  const isHeat = rule.type === "heat_spike";

  useEffect(() => setCooldown(String(rule.cooldownMinutes)), [rule.cooldownMinutes]);

  const saveCooldown = async () => {
    const value = Number(cooldown);
    if (!Number.isInteger(value) || value < 5 || value > 10080) {
      setError("冷却时间需为 5–10080 分钟的整数");
      return;
    }
    setError("");
    await onPatch(rule, { cooldownMinutes: value }, "cooldown");
  };

  return (
    <Card className="min-w-0 p-5">
      <div className="flex min-w-0 items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {isHeat ? <BellRing className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" /> : <Settings2 className="h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />}
            <h3 className="min-w-0 break-words text-sm font-semibold text-ink">{rule.name}</h3>
          </div>
          <p className="mt-2 text-xs leading-5 text-slate-500">{isHeat ? "对比近 24 小时基线，识别信息量异常上升与热度跃升。" : "综合负面占比、来源数、热度与情感证据，识别重大负面舆情。"}</p>
        </div>
        <Toggle checked={rule.enabled} onChange={(enabled) => void onPatch(rule, { enabled }, "enabled")} label={`${rule.enabled ? "停用" : "启用"}规则 ${rule.name}`} disabled={disabled} />
      </div>

      <div className="mt-4 flex min-w-0 flex-wrap gap-1.5">
        <Badge className={rule.enabled ? "bg-emerald-50 text-emerald-700 ring-emerald-600/15" : "bg-slate-100 text-slate-500 ring-slate-500/10"} dot>{rule.enabled ? "规则已启用" : "规则已停用"}</Badge>
        <Badge className={rule.webhookEnabled ? "bg-brand-50 text-brand-700 ring-brand-600/15" : "bg-slate-100 text-slate-500 ring-slate-500/10"}>Webhook {rule.webhookEnabled ? "已开启" : "已关闭"}</Badge>
      </div>

      <div className="mt-4 flex min-w-0 flex-wrap gap-1.5" aria-label="规则阈值">
        {Object.entries(rule.config).map(([key, value]) => (
          <span key={key} className="max-w-full break-all rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-500 ring-1 ring-inset ring-slate-200/70">{configLabel(key)} {configText(key, value)}</span>
        ))}
      </div>

      <div className="mt-5 grid min-w-0 gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2">
        <form onSubmit={(event) => { event.preventDefault(); void saveCooldown(); }} className="min-w-0">
          <Field label="冷却时间（分钟）" hint="5–10080，避免同一事件重复预警" error={error}>
            <div className="flex min-w-0 gap-2">
              <Input type="number" min={5} max={10080} step={1} inputMode="numeric" value={cooldown} onChange={(event) => { setCooldown(event.target.value); setError(""); }} disabled={disabled} aria-label={`${rule.name}冷却时间（分钟）`} />
              <Button type="submit" size="sm" className="h-10" loading={busy?.id === rule.id && busy.action === "cooldown"} disabled={disabled}>保存</Button>
            </div>
          </Field>
        </form>
        <div className="flex min-w-0 items-center justify-between gap-3 rounded-xl bg-slate-50 px-4 py-3">
          <div><p className="text-xs font-medium text-slate-700">Webhook 投递</p><p className="mt-1 text-[11px] leading-4 text-slate-400">使用服务端配置的预警接收地址</p></div>
          <Toggle checked={rule.webhookEnabled} onChange={(webhookEnabled) => void onPatch(rule, { webhookEnabled }, "webhook")} label={`${rule.webhookEnabled ? "关闭" : "开启"} ${rule.name} Webhook`} disabled={disabled} />
        </div>
      </div>

      <div className="mt-4 flex min-w-0 flex-wrap items-center justify-between gap-3">
        <p className="text-[11px] text-slate-400">更新于 {formatDateTime(rule.updatedAt, true)}</p>
        <Button size="sm" onClick={() => void onTest(rule)} loading={busy?.id === rule.id && busy.action === "test"} disabled={disabled} title="发送一条真实测试通知；不会伪造舆情事件">
          <Send className="h-3.5 w-3.5" aria-hidden="true" />测试 Webhook
        </Button>
      </div>
    </Card>
  );
}

export function AlertRulesPanel({ rules, loading, error, onRetry, onChanged, onTested, onNotify }: {
  rules: AlertRule[] | null;
  loading: boolean;
  error: Error | null;
  onRetry: () => void;
  onChanged: () => void;
  onTested: () => void;
  onNotify: Notify;
}) {
  const [busy, setBusy] = useState<BusyRule>(null);

  const patchRule = async (rule: AlertRule, body: { enabled?: boolean; webhookEnabled?: boolean; cooldownMinutes?: number }, action: "enabled" | "webhook" | "cooldown") => {
    setBusy({ id: rule.id, action });
    try {
      await mutateApi<{ id: string; updated: boolean }>(`/api/v1/alert-rules/${rule.id}`, "PATCH", body);
      const success = action === "enabled" ? `规则已${body.enabled ? "启用" : "停用"}` : action === "webhook" ? `Webhook 已${body.webhookEnabled ? "开启" : "关闭"}` : `冷却时间已更新为 ${body.cooldownMinutes} 分钟`;
      onNotify(success);
      onChanged();
    } catch (cause) {
      onNotify(`规则更新失败：${messageOf(cause)}`, "error");
    } finally {
      setBusy(null);
    }
  };

  const testRule = async (rule: AlertRule) => {
    setBusy({ id: rule.id, action: "test" });
    try {
      await mutateApi<{ delivered: boolean }>(`/api/v1/alert-rules/${rule.id}/test`, "POST");
      onNotify(`“${rule.name}”测试通知已成功投递`);
    } catch (cause) {
      onNotify(`测试通知失败：${messageOf(cause)}`, "error");
    } finally {
      setBusy(null);
      onTested();
    }
  };

  return (
    <section className="min-w-0" aria-labelledby="alert-rules-title">
      <div className="mb-4 flex min-w-0 flex-wrap items-end justify-between gap-3">
        <div><h2 id="alert-rules-title" className="text-base font-semibold text-ink">预警规则</h2><p className="mt-1 text-xs leading-5 text-slate-500">控制规则启停、冷却窗口和 Webhook。测试会真实投递，并生成一条已确认的测试记录。</p></div>
      </div>
      {loading && !rules && <Card><LoadingBlock label="正在加载预警规则" /></Card>}
      {error && <Card><ErrorState compact={Boolean(rules)} error={error} onRetry={onRetry} /></Card>}
      {!loading && !error && rules && rules.length === 0 && <Card><EmptyState title="暂无预警规则" description="启动脚本会创建热度异常与重大负面两条默认规则，请检查服务初始化状态。" /></Card>}
      {rules && rules.length > 0 && <div className="grid min-w-0 gap-4 xl:grid-cols-2">{rules.map((rule) => <RuleCard key={rule.id} rule={rule} busy={busy} onPatch={patchRule} onTest={testRule} />)}</div>}
    </section>
  );
}
