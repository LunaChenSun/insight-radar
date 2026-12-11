"use client";

import { useEffect, useRef, useState } from "react";
import { Bookmark, ChevronDown, ChevronUp, RotateCcw, Save, SlidersHorizontal, Trash2, X } from "lucide-react";
import { mutateApi, useApi, type QueryParams } from "@/lib/client/api";
import { formatRegionName, fromLocalInput, toLocalInput } from "@/lib/client/format";
import type { DashboardFilters, FilterMeta, SentimentLabel } from "@/lib/client/types";
import type { SavedView } from "@/lib/client/workflow-types";
import { Badge, Button, Card, Drawer, Field, Input, Select, cn } from "@/components/ui";

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "操作失败，请稍后重试";
}

const DAY = 86_400_000;
function durationFor(range: DashboardFilters["range"]) {
  return range === "7d" ? 7 * DAY : range === "30d" ? 30 * DAY : DAY;
}
const ranges: Array<{ value: DashboardFilters["range"]; label: string }> = [
  { value: "24h", label: "24 小时" },
  { value: "7d", label: "7 天" },
  { value: "30d", label: "30 天" },
  { value: "custom", label: "自定义" },
];

export const defaultDashboardFilters: DashboardFilters = { range: "24h", sort: "heat" };

function validNumber(value: string | null, min = 0, max = Number.MAX_SAFE_INTEGER) {
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : undefined;
}

function validTimestamp(value: string | null) {
  return validNumber(value, 0, 8_640_000_000_000_000);
}

export function parseDashboardFilters(search: string): DashboardFilters {
  const params = new URLSearchParams(search);
  const range = params.get("range");
  const sentiment = params.get("sentiment");
  const sort = params.get("sort");
  const parsed: DashboardFilters = {
    range: ranges.some((item) => item.value === range) ? range as DashboardFilters["range"] : "24h",
    sort: sort === "latest" || sort === "published" ? sort : "heat",
    platform: params.get("platform") || undefined,
    sourceId: params.get("sourceId") || undefined,
    region: params.get("region") || undefined,
    topicId: params.get("topicId") || undefined,
    keyword: params.get("keyword") || undefined,
    sentiment: sentiment === "positive" || sentiment === "neutral" || sentiment === "negative" ? sentiment : undefined,
    minHeat: validNumber(params.get("minHeat"), 0, 100),
    maxHeat: validNumber(params.get("maxHeat"), 0, 100),
  };
  const from = validTimestamp(params.get("from"));
  const to = validTimestamp(params.get("to"));
  if (parsed.range === "custom") {
    // 非法自定义时间安全回退到 24 小时
    if (from === undefined || to === undefined || from > to) {
      parsed.range = "24h";
      parsed.from = undefined;
      parsed.to = undefined;
    } else {
      parsed.from = from;
      parsed.to = to;
    }
  } else if (from !== undefined && to !== undefined && from <= to) {
    // 24h/7d/30d 同样读回绝对时间，保证分享链接可复现
    parsed.from = from;
    parsed.to = to;
  }
  return parsed;
}

export function dashboardFiltersToSearch(filters: DashboardFilters, anchor?: number): string {
  const params = new URLSearchParams();
  const custom = filters.range === "custom";
  let from = filters.from;
  let to = filters.to;
  if (!custom && (from === undefined || to === undefined)) {
    const duration = durationFor(filters.range);
    const base = anchor ?? Date.now();
    from = base - duration;
    to = base;
  }
  // 所有范围都写入绝对上下界，复制/分享链接可复现当前时间窗口
  if (from !== undefined) params.set("from", String(from));
  if (to !== undefined) params.set("to", String(to));
  if (filters.range !== "24h") params.set("range", filters.range);
  if (filters.sort && filters.sort !== "heat") params.set("sort", filters.sort);
  const keys = ["platform", "sourceId", "region", "topicId", "keyword", "sentiment"] as const;
  keys.forEach((key) => {
    if (filters[key]) params.set(key, String(filters[key]));
  });
  if (filters.minHeat !== undefined) params.set("minHeat", String(filters.minHeat));
  if (filters.maxHeat !== undefined) params.set("maxHeat", String(filters.maxHeat));
  return params.toString();
}

export function dashboardFiltersToQuery(filters: DashboardFilters, anchor?: number): QueryParams {
  // 优先沿用 URL 读回的绝对 from/to；仅在缺失且提供锚点时回退，不再每次用独立 Date.now()。
  let from = filters.from;
  let to = filters.to;
  if ((from === undefined || to === undefined) && anchor !== undefined) {
    const duration = durationFor(filters.range);
    from = anchor - duration;
    to = anchor;
  }
  return {
    from,
    to,
    platform: filters.platform,
    sourceId: filters.sourceId,
    region: filters.region,
    topicId: filters.topicId,
    keyword: filters.keyword,
    sentiment: filters.sentiment,
    minHeat: filters.minHeat,
    maxHeat: filters.maxHeat,
    sort: filters.sort || "heat",
  };
}

export function activeFilterCount(filters: DashboardFilters) {
  return [
    filters.range !== "24h",
    Boolean(filters.platform), Boolean(filters.sourceId), Boolean(filters.region), Boolean(filters.topicId),
    Boolean(filters.keyword), Boolean(filters.sentiment),
    filters.minHeat !== undefined, filters.maxHeat !== undefined,
  ].filter(Boolean).length;
}

function KeywordField({ value, onCommit, resetSignal }: { value?: string; onCommit: (value?: string) => void; resetSignal: number }) {
  const [text, setText] = useState(value || "");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const committed = useRef(value || "");
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  const lastReset = useRef(resetSignal);

  const clearPending = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  useEffect(() => {
    const external = value || "";
    const resetChanged = lastReset.current !== resetSignal;
    lastReset.current = resetSignal;
    // 仅外部重置 / 外部值变化才同步；本地防抖提交后的 URL 回显不动 text，避免吞掉后续输入。
    if (resetChanged || external !== committed.current) {
      committed.current = external;
      setText(external);
      clearPending();
    }
  }, [value, resetSignal]);

  useEffect(() => () => clearPending(), []);

  const change = (next: string) => {
    setText(next);
    clearPending();
    timer.current = setTimeout(() => {
      timer.current = null;
      if (committed.current === next) return;
      committed.current = next;
      commitRef.current(next || undefined);
    }, 400);
  };

  const commitNow = () => {
    clearPending();
    if (committed.current === text) return;
    committed.current = text;
    commitRef.current(text || undefined);
  };

  return <Input type="search" maxLength={100} value={text} onChange={(event) => change(event.target.value)} onBlur={commitNow} placeholder="输入关键词" />;
}

function RangePicker({ filters, onChange, anchor }: { filters: DashboardFilters; onChange: (filters: DashboardFilters) => void; anchor?: number }) {
  const changeRange = (range: DashboardFilters["range"]) => {
    if (range === "custom") {
      const to = anchor ?? Date.now();
      onChange({ ...filters, range, from: filters.from ?? to - DAY, to: filters.to ?? to });
    } else {
      onChange({ ...filters, range, from: undefined, to: undefined });
    }
  };
  return (
    <div>
      <span className="mb-2 block text-xs font-medium text-slate-600">时间范围</span>
      <div className="grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1" role="group" aria-label="时间范围">
        {ranges.map((range) => <Button key={range.value} size="sm" variant="ghost" aria-pressed={filters.range === range.value}
          className={cn("h-8 min-w-0 px-1 text-[11px] sm:px-2 sm:text-xs", filters.range === range.value ? "bg-white text-brand-700 shadow-sm hover:bg-white" : "text-slate-500")}
          onClick={() => changeRange(range.value)}>{range.label}</Button>)}
      </div>
    </div>
  );
}

function FilterFields({ filters, meta, metaLoading, onChange, anchor, resetSignal }: {
  filters: DashboardFilters;
  meta: FilterMeta | null;
  metaLoading: boolean;
  onChange: (filters: DashboardFilters) => void;
  anchor?: number;
  resetSignal: number;
}) {
  const patch = (value: Partial<DashboardFilters>) => onChange({ ...filters, ...value });
  const patchRef = useRef(patch);
  patchRef.current = patch;
  const changeTime = (key: "from" | "to", input: HTMLInputElement) => {
    const timestamp = fromLocalInput(input.value);
    if (input.value && timestamp === undefined) {
      input.setCustomValidity("所选时间在业务时区不存在");
      input.reportValidity();
      return;
    }
    input.setCustomValidity("");
    patch({ [key]: timestamp });
  };

  // 热度区间：本地文本 + 400ms 防抖，minHeat > maxHeat 时不发起 patch。
  const [minHeatText, setMinHeatText] = useState(filters.minHeat === undefined ? "" : String(filters.minHeat));
  const [maxHeatText, setMaxHeatText] = useState(filters.maxHeat === undefined ? "" : String(filters.maxHeat));
  const heatTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heatTextRef = useRef({ min: minHeatText, max: maxHeatText });
  heatTextRef.current = { min: minHeatText, max: maxHeatText };
  // 记录本地最近提交 / 外部同步的文本，避免 URL 回显吞掉用户后续输入。
  const committedHeat = useRef({ min: minHeatText, max: maxHeatText });
  const heatLastReset = useRef(resetSignal);

  const clearHeatTimer = () => {
    if (heatTimer.current) clearTimeout(heatTimer.current);
    heatTimer.current = null;
  };

  useEffect(() => {
    const externalMin = filters.minHeat === undefined ? "" : String(filters.minHeat);
    const externalMax = filters.maxHeat === undefined ? "" : String(filters.maxHeat);
    const resetChanged = heatLastReset.current !== resetSignal;
    heatLastReset.current = resetSignal;
    // 仅外部重置 / 外部值变化才同步；本地提交的回显不动输入，也不清除待提交定时器。
    if (resetChanged || externalMin !== committedHeat.current.min || externalMax !== committedHeat.current.max) {
      committedHeat.current = { min: externalMin, max: externalMax };
      setMinHeatText(externalMin);
      setMaxHeatText(externalMax);
      clearHeatTimer();
    }
  }, [filters.minHeat, filters.maxHeat, resetSignal]);

  useEffect(() => () => clearHeatTimer(), []);

  const parsedMin = minHeatText === "" ? undefined : Number(minHeatText);
  const parsedMax = maxHeatText === "" ? undefined : Number(maxHeatText);
  const invalidHeat = parsedMin !== undefined && parsedMax !== undefined && parsedMin > parsedMax;

  const changeHeat = () => {
    clearHeatTimer();
    heatTimer.current = setTimeout(() => {
      heatTimer.current = null;
      const { min: lo, max: hi } = heatTextRef.current;
      const min = lo === "" ? undefined : Number(lo);
      const max = hi === "" ? undefined : Number(hi);
      if (min !== undefined && max !== undefined && min > max) return;
      committedHeat.current = { min: lo, max: hi };
      patchRef.current({ minHeat: min, maxHeat: max });
    }, 400);
  };

  const invalidTime = filters.range === "custom" && filters.from !== undefined && filters.to !== undefined && filters.from > filters.to;
  return (
    <div className="space-y-4">
      <RangePicker filters={filters} onChange={onChange} anchor={anchor} />
      {filters.range === "custom" && <div className="grid gap-3 sm:grid-cols-2">
        <Field label="开始时间" error={invalidTime ? "开始时间不能晚于结束时间" : undefined}>
          <Input type="datetime-local" value={toLocalInput(filters.from)} max={toLocalInput(filters.to) || undefined}
            onChange={(event) => changeTime("from", event.currentTarget)} />
        </Field>
        <Field label="结束时间">
          <Input type="datetime-local" value={toLocalInput(filters.to)} min={toLocalInput(filters.from) || undefined}
            onChange={(event) => changeTime("to", event.currentTarget)} />
        </Field>
      </div>}
      <div className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Field label="平台">
          <Select value={filters.platform || ""} disabled={metaLoading} onChange={(event) => patch({ platform: event.target.value || undefined })}>
            <option value="">全部平台</option>
            {meta?.platforms.map((item) => <option key={item} value={item}>{item}</option>)}
          </Select>
        </Field>
        <Field label="地域">
          <Select value={filters.region || ""} disabled={metaLoading} onChange={(event) => patch({ region: event.target.value || undefined })}>
            <option value="">全部地域</option>
            {meta?.regions.map((item) => <option key={item} value={item}>{formatRegionName(item)}</option>)}
          </Select>
        </Field>
        <Field label="监测话题">
          <Select value={filters.topicId || ""} disabled={metaLoading} onChange={(event) => patch({ topicId: event.target.value || undefined })}>
            <option value="">全部话题</option>
            {meta?.topics.map((item) => <option key={item.id} value={item.id}>{item.name}{!item.enabled ? "（已停用）" : ""}</option>)}
          </Select>
        </Field>
        <Field label="信息来源">
          <Select value={filters.sourceId || ""} disabled={metaLoading} onChange={(event) => patch({ sourceId: event.target.value || undefined })}>
            <option value="">全部来源</option>
            {meta?.sources.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </Select>
        </Field>
        <Field label="事件情感">
          <Select value={filters.sentiment || ""} onChange={(event) => patch({ sentiment: (event.target.value || undefined) as SentimentLabel | undefined })}>
            <option value="">全部情感</option><option value="positive">正面</option><option value="neutral">中性</option><option value="negative">负面</option>
          </Select>
        </Field>
        <Field label="热度区间" error={invalidHeat ? "最低热度不能高于最高热度" : undefined}>
          <div className="grid grid-cols-2 gap-2">
            <Input aria-label="最低热度" type="number" inputMode="decimal" min={0} max={100} placeholder="最低" value={minHeatText}
              onChange={(event) => { setMinHeatText(event.target.value); changeHeat(); }} />
            <Input aria-label="最高热度" type="number" inputMode="decimal" min={0} max={100} placeholder="最高" value={maxHeatText}
              onChange={(event) => { setMaxHeatText(event.target.value); changeHeat(); }} />
          </div>
        </Field>
        <Field label="关键词" hint="匹配标题、摘要、关键词与正文；停止输入 0.4 秒后查询">
          <KeywordField value={filters.keyword} onCommit={(keyword) => patch({ keyword })} resetSignal={resetSignal} />
        </Field>
        <Field label="热点排序">
          <Select value={filters.sort || "heat"} onChange={(event) => patch({ sort: event.target.value as DashboardFilters["sort"] })}>
            <option value="heat">热度优先</option><option value="latest">最近更新</option><option value="published">首发时间</option>
          </Select>
        </Field>
      </div>
    </div>
  );
}

/** 保存 / 应用 / 删除当前页面（scope 固定 /）的视图，筛选条件用 dashboardFiltersToSearch 序列化。 */
function SavedViewsControl({ filters, onChange, embedded = false }: {
  filters: DashboardFilters;
  onChange: (filters: DashboardFilters) => void;
  embedded?: boolean;
}) {
  const [refreshKey, setRefreshKey] = useState(0);
  const viewsApi = useApi<SavedView[]>("/api/v1/saved-views", { scope: "/" }, refreshKey);
  const [showInput, setShowInput] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [selectedId, setSelectedId] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; tone: "success" | "error" } | null>(null);

  const views = viewsApi.data ?? [];
  const refreshViews = () => setRefreshKey((value) => value + 1);

  const saveView = async () => {
    const trimmed = name.trim();
    if (!trimmed) { setFeedback({ message: "请输入视图名称", tone: "error" }); return; }
    setSaving(true);
    try {
      // 相对时间范围（24h/7d/30d）保存视图时不固化历史 from/to，确保后续复用视图时按最新时间窗口查询。
      const viewFilters = filters.range === "custom" ? filters : { ...filters, from: undefined, to: undefined };
      const params = new URLSearchParams(dashboardFiltersToSearch(viewFilters));
      if (filters.range !== "custom") {
        params.delete("from");
        params.delete("to");
      }
      await mutateApi<SavedView>("/api/v1/saved-views", "POST", {
        name: trimmed, scope: "/", filtersJson: params.toString(),
      });
      setFeedback({ message: `已保存视图「${trimmed}」`, tone: "success" });
      setName("");
      setShowInput(false);
      refreshViews();
    } catch (error) {
      setFeedback({ message: `保存视图失败：${messageOf(error)}`, tone: "error" });
    } finally { setSaving(false); }
  };

  const applyView = (id: string) => {
    setSelectedId(id);
    const view = views.find((item) => item.id === id);
    if (!view) return;
    const saved = parseDashboardFilters(view.filtersJson);
    if (saved.range !== "custom") {
      saved.to = Date.now();
      saved.from = saved.to - durationFor(saved.range);
    }
    onChange(saved);
    setFeedback({ message: `已应用视图「${view.name}」`, tone: "success" });
  };

  const deleteView = async () => {
    if (!selectedId) { setFeedback({ message: "请先选择要删除的视图", tone: "error" }); return; }
    const view = views.find((item) => item.id === selectedId);
    setDeleting(true);
    try {
      await mutateApi<{ id: string }>(`/api/v1/saved-views/${encodeURIComponent(selectedId)}`, "DELETE");
      setFeedback({ message: `已删除视图「${view?.name ?? ""}」`, tone: "success" });
      setSelectedId("");
      refreshViews();
    } catch (error) {
      setFeedback({ message: `删除视图失败：${messageOf(error)}`, tone: "error" });
    } finally { setDeleting(false); }
  };

  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-2",
        embedded
          ? "mt-3 border-t border-slate-100 pt-3"
          : "mb-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-panel",
      )}
      aria-label="保存的视图"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="hidden items-center gap-1.5 text-[11px] font-medium text-slate-400 sm:inline-flex">
          <Bookmark className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />视图快照
        </span>
        <Button size="sm" variant="primary" onClick={() => setShowInput((value) => !value)} aria-expanded={showInput} aria-label="保存当前视图">
          <Save className="h-3.5 w-3.5" />保存当前视图
        </Button>
        {showInput && <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div className="w-36 sm:w-44"><Input className="h-8 text-xs" aria-label="视图名称" placeholder="输入视图名称" maxLength={80} value={name}
            onChange={(event) => setName(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void saveView(); }} /></div>
          <Button size="sm" loading={saving} onClick={() => void saveView()}>确认保存</Button>
        </div>}
        <div className="flex min-w-0 flex-wrap items-center gap-2 sm:ml-auto">
          <div className="w-40 sm:w-48"><Select className="h-8 py-1 text-xs" aria-label="已保存视图" value={selectedId} onChange={(event) => applyView(event.target.value)}>
            <option value="">选择已保存视图</option>
            {views.map((view) => <option key={view.id} value={view.id}>{view.name}</option>)}
          </Select></div>
          <Button size="sm" variant="ghost" loading={deleting} disabled={!selectedId} onClick={() => void deleteView()} aria-label="删除已保存视图">
            <Trash2 className="h-3.5 w-3.5" />删除
          </Button>
        </div>
      </div>
      {feedback && <p className={cn("text-[11px] leading-5", feedback.tone === "error" ? "text-rose-600" : "text-emerald-700")}
        role={feedback.tone === "error" ? "alert" : "status"}>{feedback.message}</p>}
      {viewsApi.error && !viewsApi.data && <p className="text-[11px] text-amber-700" role="status">已保存视图加载失败：{messageOf(viewsApi.error)}</p>}
    </div>
  );
}

const sentimentLabels: Record<SentimentLabel, string> = {
  positive: "正面",
  neutral: "中性",
  negative: "负面",
};

function buildActiveChips(filters: DashboardFilters, meta: FilterMeta | null, onChange: (filters: DashboardFilters) => void) {
  const chips: Array<{ key: string; label: string; clear: () => void }> = [];
  if (filters.range !== "24h") {
    const label = filters.range === "7d" ? "近 7 天" : filters.range === "30d" ? "近 30 天" : "自定义时间";
    chips.push({ key: "range", label: `时间：${label}`, clear: () => onChange({ ...filters, range: "24h", from: undefined, to: undefined }) });
  }
  if (filters.platform) {
    chips.push({ key: "platform", label: `平台：${filters.platform}`, clear: () => onChange({ ...filters, platform: undefined }) });
  }
  if (filters.region) {
    chips.push({ key: "region", label: `地域：${formatRegionName(filters.region)}`, clear: () => onChange({ ...filters, region: undefined }) });
  }
  if (filters.topicId) {
    const topicName = meta?.topics.find((item) => item.id === filters.topicId)?.name ?? filters.topicId;
    chips.push({ key: "topicId", label: `话题：${topicName}`, clear: () => onChange({ ...filters, topicId: undefined }) });
  }
  if (filters.sourceId) {
    const sourceName = meta?.sources.find((item) => item.id === filters.sourceId)?.name ?? filters.sourceId;
    chips.push({ key: "sourceId", label: `来源：${sourceName}`, clear: () => onChange({ ...filters, sourceId: undefined }) });
  }
  if (filters.sentiment) {
    chips.push({ key: "sentiment", label: `情感：${sentimentLabels[filters.sentiment]}`, clear: () => onChange({ ...filters, sentiment: undefined }) });
  }
  if (filters.minHeat !== undefined || filters.maxHeat !== undefined) {
    chips.push({
      key: "heat",
      label: `热度：${filters.minHeat ?? 0}–${filters.maxHeat ?? 100}`,
      clear: () => onChange({ ...filters, minHeat: undefined, maxHeat: undefined }),
    });
  }
  if (filters.keyword) {
    chips.push({ key: "keyword", label: `关键词：${filters.keyword}`, clear: () => onChange({ ...filters, keyword: undefined }) });
  }
  return chips;
}

export function FilterBar({ filters, meta, metaLoading, onChange, onReset, anchor, resetSignal = 0 }: {
  filters: DashboardFilters;
  meta: FilterMeta | null;
  metaLoading: boolean;
  onChange: (filters: DashboardFilters) => void;
  onReset: () => void;
  anchor?: number;
  resetSignal?: number;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const count = activeFilterCount(filters);
  const chips = buildActiveChips(filters, meta, onChange);

  return (
    <section aria-label="舆情筛选" className="mb-5">
      <Card className="p-4 sm:p-5">
        <div className="hidden items-center justify-between gap-3 lg:flex">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-brand-600" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-ink">组合筛选</h2>
              <Badge className={count > 0 ? "bg-brand-50 text-brand-700 ring-brand-500/20" : "bg-slate-100 text-slate-500 ring-slate-500/10"}>
                {count ? `已启用 ${count} 项条件` : "默认 24 小时 · 全部平台"}
              </Badge>
            </div>
            <p className="mt-1 text-xs text-slate-400">筛选条件同步至地址栏，可复制链接分享当前视图</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button size="sm" variant="ghost" onClick={onReset} disabled={count === 0 && filters.sort === "heat"}><RotateCcw className="h-3.5 w-3.5" />重置</Button>
            <Button size="sm" onClick={() => setFiltersOpen((value) => !value)} aria-expanded={filtersOpen}>
              {filtersOpen ? <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" /> : <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />}
              {filtersOpen ? "收起筛选" : "展开筛选"}
            </Button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 lg:hidden">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-600">{count ? `已启用 ${count} 项筛选` : "当前查看 24 小时全域态势"}</p>
          </div>
          <Button size="sm" onClick={() => setDrawerOpen(true)} aria-haspopup="dialog">
            <SlidersHorizontal className="h-3.5 w-3.5" />筛选{count > 0 && <span className="rounded-full bg-brand-50 px-1.5 text-[11px] text-brand-700">{count}</span>}
          </Button>
        </div>

        {chips.length > 0 && (
          <div className="mt-3 flex min-w-0 flex-wrap items-center gap-1.5" aria-label="已选筛选条件">
            {chips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={chip.clear}
                aria-label={`清除${chip.label}`}
                className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-brand-50 px-2.5 py-1 text-[11px] font-medium text-brand-700 ring-1 ring-inset ring-brand-500/20 transition-colors hover:bg-brand-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              >
                <span className="truncate">{chip.label}</span>
                <X className="h-3 w-3 shrink-0" aria-hidden="true" />
              </button>
            ))}
          </div>
        )}

        <SavedViewsControl filters={filters} onChange={onChange} embedded />

        {filtersOpen && (
          <div className="mt-4 hidden border-t border-slate-100 pt-4 lg:block">
            <FilterFields filters={filters} meta={meta} metaLoading={metaLoading} onChange={onChange} anchor={anchor} resetSignal={resetSignal} />
          </div>
        )}
      </Card>

      <Drawer open={drawerOpen} onOpenChange={setDrawerOpen} title="筛选舆情" footer={<>
        <Button className="flex-1" onClick={onReset}><RotateCcw className="h-4 w-4" />重置</Button>
        <Button className="flex-1" variant="primary" onClick={() => setDrawerOpen(false)}>查看结果</Button>
      </>}>
        <FilterFields filters={filters} meta={meta} metaLoading={metaLoading} onChange={onChange} anchor={anchor} resetSignal={resetSignal} />
      </Drawer>
    </section>
  );
}
