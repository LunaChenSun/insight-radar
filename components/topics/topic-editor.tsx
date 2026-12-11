"use client";

import { useEffect, useRef, useState } from "react";
import { Eye, Save } from "lucide-react";
import { apiFetch } from "@/lib/client/api";
import { formatRegionName, splitKeywords } from "@/lib/client/format";
import type { Topic, TopicInput, TopicPreview } from "@/lib/client/types";
import { Button, ErrorState, Field, Input, LoadingBlock, Modal, Textarea, Toggle, cn } from "@/components/ui";
import { TopicPreviewResults } from "./topic-preview";

interface FormState {
  name: string;
  description: string;
  includeKeywords: string;
  excludeKeywords: string;
  platforms: string;
  regions: string;
  enabled: boolean;
}

function formFromTopic(topic: Topic | null, draft?: TopicInput | null): FormState {
  return {
    name: topic?.name || draft?.name || "",
    description: topic?.description || draft?.description || "",
    includeKeywords: topic?.includeKeywords.join("，") || draft?.includeKeywords.join("，") || "",
    excludeKeywords: topic?.excludeKeywords.join("，") || draft?.excludeKeywords.join("，") || "",
    platforms: topic?.platforms.join("，") || draft?.platforms.join("，") || "",
    regions: topic?.regions.join("，") || draft?.regions.join("，") || "",
    enabled: topic?.enabled ?? draft?.enabled ?? true,
  };
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "操作失败，请稍后重试";
}

export function TopicEditor({ open, topic, initialInput, platformSuggestions, regionSuggestions, onOpenChange, onSave, onError }: {
  open: boolean;
  topic: Topic | null;
  initialInput?: TopicInput | null;
  platformSuggestions: string[];
  regionSuggestions: string[];
  onOpenChange: (open: boolean) => void;
  onSave: (input: TopicInput) => Promise<void>;
  onError: (message: string) => void;
}) {
  const [form, setForm] = useState<FormState>(() => formFromTopic(topic, initialInput));
  const [saving, setSaving] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<TopicPreview | null>(null);
  const [previewError, setPreviewError] = useState("");
  const [formError, setFormError] = useState("");
  const previewRequestRef = useRef(0);
  const previewAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    previewRequestRef.current++;
    previewAbortRef.current?.abort();
    previewAbortRef.current = null;
    if (!open) return;
    setForm(formFromTopic(topic, initialInput));
    setPreview(null);
    setPreviewError("");
    setFormError("");
    setSaving(false);
    setPreviewing(false);
  }, [open, topic, initialInput]);

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setFormError("");
    if (key === "includeKeywords" || key === "excludeKeywords" || key === "platforms" || key === "regions") {
      previewRequestRef.current++;
      previewAbortRef.current?.abort();
      previewAbortRef.current = null;
      setPreview(null);
      setPreviewError("");
      setPreviewing(false);
    }
  };

  const toggleSuggestion = (key: "platforms" | "regions", value: string) => {
    const values = splitKeywords(form[key]);
    const next = values.includes(value) ? values.filter((item) => item !== value) : [...values, value];
    update(key, next.join("，"));
  };

  const keywordInput = () => ({
    includeKeywords: splitKeywords(form.includeKeywords),
    excludeKeywords: splitKeywords(form.excludeKeywords),
    platforms: splitKeywords(form.platforms),
    regions: splitKeywords(form.regions),
  });

  const validateKeywords = () => {
    const input = keywordInput();
    if (input.includeKeywords.length > 100 || input.excludeKeywords.length > 100) {
      setFormError("包含词和排除词分别最多 100 个");
      return null;
    }
    return input;
  };

  const runPreview = async () => {
    const input = validateKeywords();
    if (!input) return;
    const requestId = ++previewRequestRef.current;
    // 取消上一个仍在途中的预览请求；配合 previewRequestRef 双重竞态保护。
    previewAbortRef.current?.abort();
    const controller = new AbortController();
    previewAbortRef.current = controller;
    setPreviewing(true);
    setPreviewError("");
    setFormError("");
    try {
      const response = await apiFetch<TopicPreview>("/api/v1/topics/preview", {
        method: "POST", body: input, admin: true, signal: controller.signal,
      });
      if (previewRequestRef.current === requestId) setPreview(response.data);
    } catch (error) {
      if (controller.signal.aborted || previewRequestRef.current !== requestId) return;
      const message = messageOf(error);
      setPreview(null);
      setPreviewError(message);
      onError(`预览失败：${message}`);
    } finally {
      if (previewRequestRef.current === requestId) {
        setPreviewing(false);
        previewAbortRef.current = null;
      }
    }
  };

  const submit = async () => {
    const name = form.name.trim();
    if (name.length < 2 || name.length > 60) {
      setFormError("话题名称需为 2–60 个字符");
      return;
    }
    const keywords = validateKeywords();
    if (!keywords) return;
    setSaving(true);
    setFormError("");
    try {
      await onSave({
        name,
        description: form.description.trim(),
        ...keywords,
        enabled: form.enabled,
      });
    } catch (error) {
      setFormError(messageOf(error));
    } finally {
      setSaving(false);
    }
  };

  const renderSuggestions = (key: "platforms" | "regions", suggestions: string[]) => {
    if (!suggestions.length) return null;
    const selected = splitKeywords(form[key]);
    return (
      <div className="mt-2 flex max-h-28 min-w-0 flex-wrap gap-1.5 overflow-y-auto pr-1" aria-label={key === "platforms" ? "可选平台" : "可选地域"}>
        {suggestions.map((suggestion) => {
          const active = selected.includes(suggestion);
          const label = key === "regions" ? formatRegionName(suggestion) : suggestion;
          return (
            <button key={suggestion} type="button" aria-pressed={active} onClick={() => toggleSuggestion(key, suggestion)}
              className={cn("max-w-full break-all rounded-lg border px-2.5 py-1 text-left text-[11px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500", active ? "border-brand-200 bg-brand-50 text-brand-700" : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50")}>
              {label}
            </button>
          );
        })}
      </div>
    );
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      previewRequestRef.current++;
      previewAbortRef.current?.abort();
      previewAbortRef.current = null;
      setPreviewing(false);
    }
    onOpenChange(nextOpen);
  };

  useEffect(() => () => { previewAbortRef.current?.abort(); }, []);

  return (
    <Modal open={open} onOpenChange={handleOpenChange} title={topic ? "编辑话题" : "新建监测话题"} wide
      description="包含词采用任一命中语义，排除词优先；平台与地域留空表示不限制。"
      footer={<>
        <Button onClick={() => handleOpenChange(false)} disabled={saving || previewing}>取消</Button>
        <Button onClick={runPreview} loading={previewing} disabled={saving}><Eye className="h-4 w-4" aria-hidden="true" />真实预览</Button>
        <Button variant="primary" type="submit" form="topic-editor-form" loading={saving} disabled={previewing}><Save className="h-4 w-4" aria-hidden="true" />保存话题</Button>
      </>}>
      <form id="topic-editor-form" className="min-w-0 space-y-5" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <div className="grid min-w-0 gap-4 sm:grid-cols-2">
          <Field label="话题名称" required hint="2–60 个字符">
            <Input required aria-required="true" aria-invalid={Boolean(formError)} aria-describedby={formError ? "topic-editor-error" : undefined} value={form.name} onChange={(event) => update("name", event.target.value)} maxLength={60} autoComplete="off" placeholder="例如：人工智能产业动态" autoFocus />
          </Field>
          <div className="flex min-h-[72px] items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
            <div><p className="text-xs font-medium text-slate-700">启用话题</p><p className="mt-1 text-[11px] leading-4 text-slate-400">停用后不再关联新采集的信息</p></div>
            <Toggle checked={form.enabled} onChange={(value) => update("enabled", value)} label="启用话题" />
          </div>
        </div>
        <Field label="话题说明" hint="可选，最多 500 个字符">
          <Textarea value={form.description} onChange={(event) => update("description", event.target.value)} maxLength={500} placeholder="说明监测范围与业务背景" className="min-h-20" />
        </Field>
        <div className="grid min-w-0 gap-4 sm:grid-cols-2">
          <Field label="包含关键词" hint="逗号或换行分隔，任一命中即可；留空匹配全部">
            <Textarea value={form.includeKeywords} onChange={(event) => update("includeKeywords", event.target.value)} placeholder="人工智能，大模型，生成式 AI" />
          </Field>
          <Field label="排除关键词" hint="命中任一排除词即不纳入话题">
            <Textarea value={form.excludeKeywords} onChange={(event) => update("excludeKeywords", event.target.value)} placeholder="招聘，课程推广，广告" />
          </Field>
        </div>
        <div className="grid min-w-0 gap-4 sm:grid-cols-2">
          <div className="min-w-0">
            <Field label="监测平台" hint="逗号分隔，留空表示全部平台">
              <Input value={form.platforms} onChange={(event) => update("platforms", event.target.value)} placeholder="新闻网站，社交媒体" autoComplete="off" />
            </Field>
            {renderSuggestions("platforms", platformSuggestions)}
          </div>
          <div className="min-w-0">
            <Field label="监测地域" hint="逗号分隔，留空表示全部地域">
              <Input value={form.regions} onChange={(event) => update("regions", event.target.value)} placeholder="CN，unknown" autoComplete="off" />
            </Field>
            {renderSuggestions("regions", regionSuggestions)}
          </div>
        </div>
        {formError && <p id="topic-editor-error" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs leading-5 text-rose-700" role="alert">{formError}</p>}
      </form>

      {(previewing || previewError || preview) && (
        <section className="mt-6 min-w-0 border-t border-slate-100 pt-5" aria-label="话题预览结果">
          <h3 className="mb-3 text-sm font-semibold text-ink">真实数据预览</h3>
          {previewing && <LoadingBlock label="正在按当前关键词、平台与地域匹配真实条目" />}
          {!previewing && previewError && <ErrorState compact error={previewError} onRetry={() => void runPreview()} />}
          {!previewing && !previewError && preview && <TopicPreviewResults preview={preview} />}
        </section>
      )}
    </Modal>
  );
}
