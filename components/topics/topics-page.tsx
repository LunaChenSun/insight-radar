"use client";

import { useEffect, useState } from "react";
import { Globe2, MapPin, Pencil, Plus, RefreshCw, RotateCcw, Tags, Trash2 } from "lucide-react";
import { mutateApi, useApi, useOnlineStatus } from "@/lib/client/api";
import { formatDateTime, formatRegionName } from "@/lib/client/format";
import type { FilterMeta, Topic, TopicInput } from "@/lib/client/types";
import { OfflineBanner, PageHeader, UpdatedAt } from "@/components/status";
import { Badge, Button, Card, ConfirmDialog, ErrorState, LoadingBlock, Toast, Toggle } from "@/components/ui";
import { TopicEditor } from "./topic-editor";

type ToastState = { message: string; tone: "success" | "error" };
type BusyState = { id: string; action: "toggle" | "reprocess" | "delete" } | null;

const recommendedTopics: Array<TopicInput & { summary: string }> = [
  {
    name: "极端天气与灾害", description: "监测暴雨、暴雪、台风、洪涝、地震等灾害及应急救援信息。",
    summary: "暴雨、暴雪、台风、洪涝与救援",
    includeKeywords: ["暴雨", "暴雪", "台风", "洪水", "山洪", "地震", "高温", "预警", "救援"],
    excludeKeywords: [], platforms: [], regions: [], enabled: true,
  },
  {
    name: "公共安全与事故", description: "监测火灾、交通、生产安全等事故及处置进展。",
    summary: "事故、火灾、交通与安全隐患",
    includeKeywords: ["事故", "火灾", "坍塌", "交通", "伤亡", "失联", "救援", "安全隐患"],
    excludeKeywords: [], platforms: [], regions: [], enabled: true,
  },
  {
    name: "科技与产业动态", description: "跟踪人工智能、新能源、芯片和产业创新等重要进展。",
    summary: "人工智能、新能源、芯片与创新",
    includeKeywords: ["人工智能", "大模型", "新能源", "电池", "芯片", "科技", "产业", "创新"],
    excludeKeywords: [], platforms: [], regions: [], enabled: true,
  },
];

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "操作失败，请稍后重试";
}

function KeywordGroup({ label, values, excluded = false }: { label: string; values: string[]; excluded?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="mb-2 text-[11px] font-medium text-slate-400">{label}</p>
      {values.length ? (
        <div className="flex min-w-0 flex-wrap gap-1.5">
          {values.map((value) => (
            <span key={value} className={`max-w-full break-all rounded-lg px-2 py-1 text-[11px] ring-1 ring-inset ${excluded ? "bg-rose-50 text-rose-700 ring-rose-600/10" : "bg-brand-50 text-brand-700 ring-brand-600/10"}`}>{value}</span>
          ))}
        </div>
      ) : <p className="text-xs text-slate-400">{excluded ? "未设置排除词" : "未设置，按匹配全部处理"}</p>}
    </div>
  );
}

function TopicCard({ topic, busy, onToggle, onEdit, onReprocess, onDelete }: {
  topic: Topic;
  busy: BusyState;
  onToggle: (topic: Topic) => void;
  onEdit: (topic: Topic) => void;
  onReprocess: (topic: Topic) => void;
  onDelete: (topic: Topic) => void;
}) {
  const currentBusy = busy?.id === topic.id;
  const disabled = busy !== null;
  return (
    <Card className="flex min-w-0 flex-col p-5">
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h3 className="min-w-0 break-words text-base font-semibold text-ink">{topic.name}</h3>
            <Badge className={topic.enabled ? "bg-emerald-50 text-emerald-700 ring-emerald-600/15" : "bg-slate-100 text-slate-500 ring-slate-500/10"} dot>
              {topic.enabled ? "监测中" : "已停用"}
            </Badge>
          </div>
          <p className="mt-2 break-words text-xs leading-5 text-slate-500">{topic.description || "暂无话题说明"}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="hidden text-[11px] text-slate-400 sm:inline">启用</span>
          <Toggle checked={topic.enabled} onChange={() => onToggle(topic)} label={`${topic.enabled ? "停用" : "启用"}话题 ${topic.name}`} disabled={disabled} />
        </div>
      </div>

      <div className="mt-5 grid min-w-0 gap-4 rounded-xl bg-slate-50/80 p-4 sm:grid-cols-2">
        <KeywordGroup label="包含关键词" values={topic.includeKeywords} />
        <KeywordGroup label="排除关键词" values={topic.excludeKeywords} excluded />
      </div>

      <div className="mt-4 grid min-w-0 gap-3 text-xs text-slate-500 sm:grid-cols-2">
        <div className="flex min-w-0 items-start gap-2"><Globe2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" /><span className="min-w-0 break-words"><span className="text-slate-400">平台：</span>{topic.platforms.length ? topic.platforms.join("、") : "全部平台"}</span></div>
        <div className="flex min-w-0 items-start gap-2"><MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" /><span className="min-w-0 break-words"><span className="text-slate-400">地域：</span>{topic.regions.length ? topic.regions.map(formatRegionName).join("、") : "全部地域"}</span></div>
      </div>
      <p className="mt-4 flex items-center gap-1.5 text-[11px] text-slate-400"><Tags className="h-3.5 w-3.5" aria-hidden="true" />最近修改 {formatDateTime(topic.updatedAt, true)}</p>

      <div className="mt-5 flex min-w-0 flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
        <Button size="sm" onClick={() => onEdit(topic)} disabled={disabled}><Pencil className="h-3.5 w-3.5" aria-hidden="true" />编辑与预览</Button>
        <Button size="sm" onClick={() => onReprocess(topic)} loading={currentBusy && busy?.action === "reprocess"} disabled={disabled}>
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />重处理
        </Button>
        <Button size="sm" variant="danger" className="sm:ml-auto" onClick={() => onDelete(topic)} disabled={disabled}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" />删除</Button>
      </div>
      {currentBusy && busy?.action === "toggle" && <p className="mt-2 text-right text-[11px] text-slate-400" role="status">正在更新状态…</p>}
    </Card>
  );
}

export function TopicsPage() {
  const online = useOnlineStatus();
  const topicsApi = useApi<Topic[]>("/api/v1/topics");
  const filtersApi = useApi<FilterMeta>("/api/v1/meta/filters");
  const [editor, setEditor] = useState<{ open: boolean; topic: Topic | null; draft: TopicInput | null }>({ open: false, topic: null, draft: null });
  const [deleting, setDeleting] = useState<Topic | null>(null);
  const [busy, setBusy] = useState<BusyState>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const notifyError = (message: string) => setToast({ message, tone: "error" });

  const saveTopic = async (input: TopicInput) => {
    try {
      if (editor.topic) {
        await mutateApi<Topic>(`/api/v1/topics/${editor.topic.id}`, "PATCH", input);
        setToast({ message: `话题“${input.name}”已更新`, tone: "success" });
      } else {
        await mutateApi<{ id: string }>("/api/v1/topics", "POST", input);
        setToast({ message: `话题“${input.name}”已创建`, tone: "success" });
      }
      setEditor({ open: false, topic: null, draft: null });
      topicsApi.refetch();
      filtersApi.refetch();
    } catch (error) {
      notifyError(`保存失败：${messageOf(error)}`);
      throw error;
    }
  };

  const toggleTopic = async (topic: Topic) => {
    setBusy({ id: topic.id, action: "toggle" });
    try {
      await mutateApi<Topic>(`/api/v1/topics/${topic.id}`, "PATCH", { enabled: !topic.enabled });
      setToast({ message: `话题“${topic.name}”已${topic.enabled ? "停用" : "启用"}`, tone: "success" });
      topicsApi.refetch();
      filtersApi.refetch();
    } catch (error) {
      notifyError(`状态更新失败：${messageOf(error)}`);
    } finally {
      setBusy(null);
    }
  };

  const reprocess = async (topic: Topic) => {
    setBusy({ id: topic.id, action: "reprocess" });
    try {
      const response = await mutateApi<{ processed: number }>(`/api/v1/topics/${topic.id}/reprocess`, "POST");
      setToast({ message: `重处理完成：已重新匹配 ${response.data.processed} 条有效信息`, tone: "success" });
      topicsApi.refetch();
    } catch (error) {
      notifyError(`重处理失败：${messageOf(error)}`);
    } finally {
      setBusy(null);
    }
  };

  const deleteTopic = async () => {
    if (!deleting) return;
    setBusy({ id: deleting.id, action: "delete" });
    try {
      await mutateApi<{ id: string; deleted: boolean }>(`/api/v1/topics/${deleting.id}`, "DELETE");
      setToast({ message: `话题“${deleting.name}”已删除`, tone: "success" });
      setDeleting(null);
      topicsApi.refetch();
      filtersApi.refetch();
    } catch (error) {
      notifyError(`删除失败：${messageOf(error)}`);
    } finally {
      setBusy(null);
    }
  };

  const topics = topicsApi.data || [];
  const topic = editor.topic;
  const platformSuggestions = [...new Set([...(filtersApi.data?.platforms || []), ...(topic?.platforms || [])])];
  const regionSuggestions = [...new Set([...(filtersApi.data?.regions || []), ...(topic?.regions || [])])];

  return (
    <div className="min-w-0">
      {!online && <OfflineBanner />}
      <PageHeader eyebrow="TOPIC MONITORING" title="话题监测" description="通过包含词、排除词、平台与地域定义监测范围；保存后可重处理存量信息，预览不会修改正式数据。"
        status={topicsApi.data ? <Badge className="bg-white text-slate-600 ring-slate-200">{topics.length} 个话题</Badge> : undefined}
        actions={<>
          {topicsApi.asOf && <UpdatedAt asOf={topicsApi.asOf} />}
          <Button onClick={() => { topicsApi.refetch(); filtersApi.refetch(); }}><RefreshCw className="h-4 w-4" aria-hidden="true" />刷新</Button>
          {topics.length > 0 && <Button variant="primary" onClick={() => setEditor({ open: true, topic: null, draft: null })}><Plus className="h-4 w-4" aria-hidden="true" />新建话题</Button>}
        </>} />

      {topicsApi.loading && !topicsApi.data && <Card><LoadingBlock label="正在加载话题与监测规则" /></Card>}
      {topicsApi.error && (
        <Card className="mb-4"><ErrorState compact={Boolean(topicsApi.data)} error={topicsApi.error} onRetry={topicsApi.refetch} /></Card>
      )}
      {!topicsApi.loading && !topicsApi.error && topicsApi.data && topics.length === 0 && (
        <Card className="p-6">
          <div className="mx-auto max-w-3xl text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600"><Tags className="h-5 w-5" aria-hidden="true" /></div>
            <h2 className="mt-4 text-base font-semibold text-ink">还没有监测话题</h2>
            <p className="mt-2 text-xs leading-5 text-slate-500">先从常用方向开始，创建后可以再调整关键词、平台和地域，并对存量信息重处理。</p>
          </div>
          <div className="mx-auto mt-5 grid max-w-4xl gap-3 md:grid-cols-3">
            {recommendedTopics.map((preset) => (
              <button key={preset.name} type="button" onClick={() => setEditor({ open: true, topic: null, draft: preset })}
                className="rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-brand-200 hover:bg-brand-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                <span className="block text-sm font-semibold text-ink">{preset.name}</span>
                <span className="mt-1.5 block text-[11px] leading-5 text-slate-500">{preset.summary}</span>
                <span className="mt-3 inline-flex items-center gap-1 text-[11px] font-medium text-brand-700">使用此模板 <Plus className="h-3 w-3" aria-hidden="true" /></span>
              </button>
            ))}
          </div>
          <div className="mt-5 text-center"><Button onClick={() => setEditor({ open: true, topic: null, draft: null })}><Plus className="h-4 w-4" aria-hidden="true" />从空白话题开始</Button></div>
        </Card>
      )}
      {topics.length > 0 && (
        <div className="grid min-w-0 gap-4 xl:grid-cols-2">
          {topics.map((item) => <TopicCard key={item.id} topic={item} busy={busy} onToggle={(value) => void toggleTopic(value)} onEdit={(value) => setEditor({ open: true, topic: value, draft: null })} onReprocess={(value) => void reprocess(value)} onDelete={setDeleting} />)}
        </div>
      )}

      <TopicEditor open={editor.open} topic={editor.topic} initialInput={editor.draft} platformSuggestions={platformSuggestions} regionSuggestions={regionSuggestions}
        onOpenChange={(open) => setEditor((current) => open ? { ...current, open } : { open: false, topic: null, draft: null })} onSave={saveTopic} onError={notifyError} />
      <ConfirmDialog open={Boolean(deleting)} onOpenChange={(open) => { if (!open && !busy) setDeleting(null); }} title="删除监测话题"
        description={deleting ? `确定删除“${deleting.name}”吗？话题定义将被移除，此操作不会删除已采集的原始信息。` : "确定删除该话题吗？"}
        confirmLabel="确认删除" loading={busy?.action === "delete"} onConfirm={() => void deleteTopic()} />
      {toast && <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />}
    </div>
  );
}
