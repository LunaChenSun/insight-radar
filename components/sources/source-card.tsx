"use client";

import { useState } from "react";
import { AlertCircle, Clock3, Database, Download, ExternalLink, KeyRound, Settings2, Zap } from "lucide-react";
import { mutateApi } from "@/lib/client/api";
import { formatDateTime, formatRegionName, relativeTime } from "@/lib/client/format";
import type { Source } from "@/lib/client/types";
import { Badge, Button, Card, Field, Input, Modal, Toggle, cn } from "@/components/ui";

const statusMeta: Record<string, { label: string; className: string }> = {
  healthy: { label: "运行正常", className: "bg-emerald-50 text-emerald-700 ring-emerald-600/15" },
  collecting: { label: "正在采集", className: "bg-blue-50 text-blue-700 ring-blue-600/15" },
  failed: { label: "采集失败", className: "bg-rose-50 text-rose-700 ring-rose-600/15" },
  idle: { label: "等待采集", className: "bg-slate-100 text-slate-600 ring-slate-500/10" },
  not_configured: { label: "官方 API 未配置", className: "bg-amber-50 text-amber-700 ring-amber-600/15" },
};

interface TestResult {
  ok: boolean;
  status: number | string;
  contentType: string;
  message: string;
  missingEnv?: string[];
}

function sourceHost(url: string) {
  try { return new URL(url).hostname; } catch { return url; }
}

function sourceTypeLabel(type: string) {
  return ({ rss: "RSS 订阅", html: "网页采集", official_api: "官方接口", demo: "演示数据" } as Record<string, string>)[type] || "公开来源";
}

function sourceStatus(source: Source) {
  if (source.status === "not_configured") return statusMeta.not_configured;
  if (!source.enabled) return { label: "已停用", className: "bg-slate-100 text-slate-500 ring-slate-500/10" };
  return statusMeta[source.status] || { label: source.status || "未知状态", className: "bg-slate-100 text-slate-600 ring-slate-500/10" };
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "操作失败，请稍后重试";
}

function SourceTime({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="min-w-0 rounded-lg bg-slate-50 px-3 py-2.5">
      <p className="text-[11px] text-slate-400">{label}</p>
      <p className="mt-1 truncate text-xs font-medium text-slate-700" title={formatDateTime(value, true)}>{relativeTime(value)}</p>
      <p className="mt-0.5 truncate text-[10px] text-slate-400" title={formatDateTime(value, true)}>{formatDateTime(value)}</p>
    </div>
  );
}

export function SourceCard({ source, pending, disabled, onCollect, onChanged, onNotify }: {
  source: Source;
  pending: boolean;
  disabled: boolean;
  onCollect: (source: Source) => void;
  onChanged?: () => void;
  onNotify?: (message: string, tone: "success" | "error") => void;
}) {
  const status = sourceStatus(source);
  const official = source.type === "official_api";
  const demo = source.type === "demo";
  // demo 来源不在 config/sources.yaml 中登记，不提供在线启用/停用于连接测试。
  const manageable = !demo;
  const unavailable = official || demo || !source.enabled;
  const interval = typeof source.config.intervalMinutes === "number" ? source.config.intervalMinutes : null;
  const group = typeof source.config.publisherGroup === "string" && source.config.publisherGroup ? source.config.publisherGroup : null;
  const category = typeof source.config.category === "string" && source.config.category ? source.config.category : null;
  const weight = typeof source.config.sourceWeight === "number" ? source.config.sourceWeight : null;
  const requiredEnv = Array.isArray(source.config.requiredEnv)
    ? source.config.requiredEnv.filter((key): key is string => typeof key === "string") : [];

  const [toggling, setToggling] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [editError, setEditError] = useState("");
  const [editInterval, setEditInterval] = useState(interval !== null ? String(interval) : "");
  const [editCategory, setEditCategory] = useState(category ?? "综合新闻");
  const [editGroup, setEditGroup] = useState(group ?? source.id);
  const [editWeight, setEditWeight] = useState(weight !== null ? String(weight) : "1");

  const openEdit = () => {
    setEditInterval(interval !== null ? String(interval) : "");
    setEditCategory(category ?? "综合新闻");
    setEditGroup(group ?? source.id);
    setEditWeight(weight !== null ? String(weight) : "1");
    setEditError("");
    setEditOpen(true);
  };

  const saveConfig = async () => {
    const trimmedCategory = editCategory.trim();
    const trimmedGroup = editGroup.trim();
    const weightNum = Number(editWeight);
    const intervalTrimmed = editInterval.trim();
    const intervalNum = intervalTrimmed ? Number(intervalTrimmed) : undefined;
    if (!trimmedCategory) { setEditError("栏目分类不能为空"); return; }
    if (!trimmedGroup) { setEditError("独立信源组不能为空"); return; }
    if (!Number.isFinite(weightNum) || weightNum < 0.5 || weightNum > 1.5) {
      setEditError("来源权重需为 0.5 到 1.5 之间的数值");
      return;
    }
    if (intervalNum !== undefined && (!Number.isInteger(intervalNum) || intervalNum < 1 || intervalNum > 10080)) {
      setEditError("采集间隔需为 1 到 10080 分钟的整数");
      return;
    }
    setSavingConfig(true);
    setEditError("");
    try {
      await mutateApi(`/api/v1/sources/${encodeURIComponent(source.id)}`, "PATCH", {
        ...(intervalNum !== undefined ? { intervalMinutes: intervalNum } : {}),
        category: trimmedCategory,
        publisherGroup: trimmedGroup,
        sourceWeight: weightNum,
      });
      setEditOpen(false);
      onNotify?.(`${source.name}配置已更新`, "success");
      onChanged?.();
    } catch (error) {
      const msg = messageOf(error);
      setEditError(msg);
      onNotify?.(`保存配置失败：${msg}`, "error");
    } finally { setSavingConfig(false); }
  };

  const toggleEnabled = async (next: boolean) => {
    setToggling(true);
    try {
      await mutateApi(`/api/v1/sources/${encodeURIComponent(source.id)}`, "PATCH", { enabled: next });
      onNotify?.(`${source.name}已${next ? "启用" : "停用"}`, "success");
      onChanged?.();
    } catch (error) {
      onNotify?.(`切换启用状态失败：${messageOf(error)}`, "error");
    } finally { setToggling(false); }
  };

  const testConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const response = await mutateApi<TestResult>(`/api/v1/sources/${encodeURIComponent(source.id)}/test`, "POST");
      setTestResult(response.data);
      onNotify?.(`${source.name}：${response.data.message}`, response.data.ok ? "success" : "error");
    } catch (error) {
      const message = `连接测试失败：${messageOf(error)}`;
      setTestResult({ ok: false, status: 0, contentType: "", message });
      onNotify?.(message, "error");
    } finally { setTesting(false); }
  };

  return (
    <Card className="flex min-w-0 flex-col p-5">
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600"><Database className="h-4 w-4" aria-hidden="true" /></span>
            <div className="min-w-0"><h3 className="break-words text-sm font-semibold text-ink">{source.name}</h3><p className="mt-0.5 text-[11px] text-slate-400">{source.platform} · {sourceTypeLabel(source.type)}</p></div>
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <Badge className={status.className} dot>{status.label}</Badge>
          {source.stale && <Badge className="bg-amber-50 text-amber-700 ring-amber-600/15">数据可能过期</Badge>}
        </div>
      </div>

      <a href={source.baseUrl} target="_blank" rel="noopener noreferrer" className="mt-4 flex min-w-0 items-center gap-1.5 rounded text-[11px] text-slate-400 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
        <span className="min-w-0 truncate">{sourceHost(source.baseUrl)}</span><ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" /><span className="sr-only">在新窗口打开来源网站</span>
      </a>

      {(group || category || weight !== null) && (
        <div className="mt-3 flex min-w-0 flex-wrap items-center gap-1.5">
          {group && <span className="rounded-md bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-700" title="独立信源组">信源组 {group}</span>}
          {category && <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">{category}</span>}
          {weight !== null && <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600" title="来源权重 0.5–1.5">权重 {weight.toFixed(2)}</span>}
        </div>
      )}

      {official && (
        <div className="mt-4 flex min-w-0 items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-xs leading-5 text-amber-800">
          <KeyRound className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <p className="break-words">官方 API 未配置或未启用。需在服务端完成授权凭据与适配器配置；当前不会抓取网页，也不会生成模拟数据。</p>
            {requiredEnv.length > 0 && <p className="mt-1.5 break-words">缺失环境变量：{requiredEnv.join("、")}</p>}
          </div>
        </div>
      )}

      <div className="mt-4 grid min-w-0 grid-cols-2 gap-2">
        <SourceTime label="最近成功" value={source.lastSuccessAt} />
        <SourceTime label="最近入库" value={source.lastItemAt} />
      </div>
      <div className="mt-3 flex min-w-0 flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-400">
        <span>最近启动 {formatDateTime(source.lastStartedAt)}</span>
        <span>地域 {formatRegionName(source.regionCode)}</span>
        {interval !== null && <span>间隔 {interval} 分钟</span>}
      </div>

      {source.lastErrorMessage && (
        <div className="mt-4 min-w-0 rounded-xl border border-rose-200 bg-rose-50 px-3 py-3 text-xs text-rose-700" role="alert">
          <p className="flex items-center gap-1.5 font-medium"><AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />最近采集错误</p>
          <p className="mt-1.5 break-words leading-5">{source.lastErrorMessage}</p>
          {source.lastErrorCode && <p className="mt-1 break-all text-[10px] text-rose-400">技术代码：{source.lastErrorCode}</p>}
          {source.consecutiveFailures > 0 && <p className="mt-1 text-[11px] text-rose-500">连续失败 {source.consecutiveFailures} 次</p>}
        </div>
      )}

      {manageable && <div className="mt-4 flex min-w-0 flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
        <div className="inline-flex items-center gap-2">
          <Toggle checked={source.enabled} onChange={(next) => void toggleEnabled(next)} disabled={toggling}
            label={`${source.enabled ? "停用" : "启用"}来源：${source.name}`} />
          <span className="text-[11px] text-slate-500">{source.enabled ? "已启用" : "已停用"}</span>
        </div>
        <Button size="sm" variant="ghost" loading={testing} onClick={() => void testConnection()} aria-label={`测试连接：${source.name}`}>
          <Zap className="h-3.5 w-3.5" aria-hidden="true" />连接测试
        </Button>
        <Button size="sm" variant="ghost" onClick={openEdit} aria-label={`编辑配置：${source.name}`}>
          <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />编辑配置
        </Button>
      </div>}
      {testResult && <p className={cn("mt-2 break-words text-[11px] leading-5", testResult.ok ? "text-emerald-700" : "text-rose-600")} role="status">
        {testResult.message}
        {testResult.missingEnv && testResult.missingEnv.length > 0 && <>（缺失：{testResult.missingEnv.join("、")}）</>}
      </p>}

      <div className="mt-4 flex min-w-0 flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
        <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-400"><Clock3 className="h-3.5 w-3.5" aria-hidden="true" />{demo ? "演示数据源，不执行真实采集" : official ? "等待官方授权配置" : source.enabled ? "可手动或按调度采集" : "来源已停用"}</span>
        <Button size="sm" variant={unavailable ? "secondary" : "primary"} loading={pending} disabled={disabled || unavailable || source.status === "collecting"}
          onClick={() => onCollect(source)} title={demo ? "演示来源使用固定数据，不执行网络采集" : official ? "官方 API 未配置，不能手动采集" : !source.enabled ? "来源已停用" : "立即执行一次真实采集"}>
          <Download className="h-3.5 w-3.5" aria-hidden="true" />{source.status === "collecting" ? "采集中" : "手动采集"}
        </Button>
      </div>
      {manageable && (
        <Modal open={editOpen} onOpenChange={(open) => { if (!savingConfig) setEditOpen(open); }}
          title={`编辑来源配置 · ${source.name}`}
          description="修改会同步写回 config/sources.yaml（保留原有分组与注释）并刷新数据库配置。"
          footer={<>
            <Button onClick={() => setEditOpen(false)} disabled={savingConfig}>取消</Button>
            <Button variant="primary" type="submit" form={`source-edit-${source.id}`} loading={savingConfig}>保存配置</Button>
          </>}>
          <form id={`source-edit-${source.id}`} className="space-y-4" onSubmit={(event) => { event.preventDefault(); void saveConfig(); }}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="独立信源组" required hint="同集团多频道共用同一组名">
                <Input required maxLength={100} value={editGroup} onChange={(event) => { setEditGroup(event.target.value); setEditError(""); }} />
              </Field>
              <Field label="栏目分类" required hint="例如：综合新闻、科技、财经">
                <Input required maxLength={100} value={editCategory} onChange={(event) => { setEditCategory(event.target.value); setEditError(""); }} />
              </Field>
              <Field label="来源权重" required hint="0.5 – 1.5，温和参与热度加权">
                <Input required type="number" min={0.5} max={1.5} step={0.05} value={editWeight} onChange={(event) => { setEditWeight(event.target.value); setEditError(""); }} />
              </Field>
              <Field label="采集间隔（分钟）" hint={official ? "可选，1–10080" : "1–10080 分钟"}>
                <Input type="number" min={1} max={10080} step={1} placeholder="如 15" value={editInterval} onChange={(event) => { setEditInterval(event.target.value); setEditError(""); }} />
              </Field>
            </div>
            {editError && <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700" role="alert">{editError}</p>}
          </form>
        </Modal>
      )}
    </Card>
  );
}
