import type { SentimentLabel } from "./types";

const APP_TIMEZONE = process.env.NEXT_PUBLIC_APP_TIMEZONE || "Asia/Shanghai";

const dateTimeFormatter = new Intl.DateTimeFormat("zh-CN", {
  timeZone: APP_TIMEZONE,
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const fullDateTimeFormatter = new Intl.DateTimeFormat("zh-CN", {
  timeZone: APP_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

export function formatDateTime(value?: number | null, full = false) {
  if (!value || !Number.isFinite(value)) return "—";
  return (full ? fullDateTimeFormatter : dateTimeFormatter).format(new Date(value));
}

export function formatNumber(value?: number | null, maximumFractionDigits = 0) {
  if (value === undefined || value === null || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("zh-CN", { maximumFractionDigits }).format(value);
}

export function formatCompact(value?: number | null) {
  if (value === undefined || value === null || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("zh-CN", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

export function relativeTime(value?: number | null) {
  if (!value) return "暂无记录";
  const diff = Date.now() - value;
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  return formatDateTime(value);
}

export const sentimentMeta: Record<SentimentLabel, { label: string; color: string; className: string }> = {
  positive: { label: "正面", color: "#159a78", className: "bg-emerald-50 text-emerald-700 ring-emerald-600/15" },
  neutral: { label: "中性", color: "#71809a", className: "bg-slate-100 text-slate-600 ring-slate-500/15" },
  negative: { label: "负面", color: "#e45656", className: "bg-rose-50 text-rose-700 ring-rose-600/15" },
};

export const severityMeta: Record<string, { label: string; className: string }> = {
  critical: { label: "紧急", className: "bg-rose-50 text-rose-700 ring-rose-600/20" },
  high: { label: "重要", className: "bg-amber-50 text-amber-700 ring-amber-600/20" },
  info: { label: "提示", className: "bg-blue-50 text-blue-700 ring-blue-600/20" },
};

export function splitKeywords(value: string) {
  return [...new Set(value.split(/[,，\n]/).map((item) => item.trim()).filter(Boolean))];
}

/** 按固定业务时区输出 datetime-local 需要的 YYYY-MM-DDTHH:mm，不依赖浏览器本地时区。 */
export function toLocalInput(value?: number) {
  if (value === undefined || !Number.isFinite(value)) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? "";
  const year = part("year");
  const month = part("month");
  const day = part("day");
  const hour = part("hour");
  const minute = part("minute");
  if (!year || !month || !day || !hour || !minute) return "";
  return `${year}-${month}-${day}T${hour}:${minute}`;
}

/** 反解业务时区的墙上时间。夏令时重复的分钟取第一次出现，跳过的分钟无对应时间戳。 */
export function fromLocalInput(value: string): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return undefined;
  const wallTime = Date.parse(`${value}:00Z`);
  if (!Number.isFinite(wallTime)) return undefined;
  const day = 86_400_000;
  for (const sample of [wallTime - day, wallTime + day]) {
    const offset = Date.parse(`${toLocalInput(sample)}:00Z`) - sample;
    const candidate = wallTime - offset;
    if (toLocalInput(candidate) === value) return candidate;
  }
  return undefined;
}

export function readableKey(key: string) {
  const labels: Record<string, string> = {
    message: "触发说明", currentItems: "当前条目", baselineMedian: "基线中位数", mad: "绝对偏差中位数",
    robustSigma: "稳健标准差", threshold: "触发阈值", currentHeat: "当前热度", previousHeat: "此前热度",
    heatIncrease: "热度增量", sampleCount: "基线样本", negativeItems: "负面条目", totalItems: "条目总数",
    negativeRatio: "负面占比", sourceCount: "来源数量", heatScore: "热度", evidenceItems: "证据条目",
    thresholds: "规则阈值", minItems: "最少条目", minRatio: "最低占比", minSources: "最少来源",
    minHeat: "最低热度", minEvidence: "最少证据", similarity: "相似度", reason: "聚类原因",
    windowHours: "监测窗口（小时）",
  };
  // 未映射的键用中文兜底，避免直接把内部英文键暴露给用户。
  return labels[key] || `未知项（${key}）`;
}

export function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "是" : "否";
  if (typeof value === "number") return formatNumber(value, 2);
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(displayValue).join("、");
  return JSON.stringify(value);
}

const REGION_NAMES: Record<string, string> = {
  "110000": "北京市", "120000": "天津市", "130000": "河北省", "140000": "山西省", "150000": "内蒙古自治区",
  "210000": "辽宁省", "220000": "吉林省", "230000": "黑龙江省", "310000": "上海市", "320000": "江苏省",
  "330000": "浙江省", "340000": "安徽省", "350000": "福建省", "360000": "江西省", "370000": "山东省",
  "410000": "河南省", "420000": "湖北省", "430000": "湖南省", "440000": "广东省", "450000": "广西壮族自治区",
  "460000": "海南省", "500000": "重庆市", "510000": "四川省", "520000": "贵州省", "530000": "云南省",
  "540000": "西藏自治区", "610000": "陕西省", "620000": "甘肃省", "630000": "青海省", "640000": "宁夏回族自治区",
  "650000": "新疆维吾尔自治区", "710000": "台湾省", "810000": "香港特别行政区", "820000": "澳门特别行政区",
  "130100": "石家庄市", "140100": "太原市", "150100": "呼和浩特市", "210100": "沈阳市", "210200": "大连市",
  "220100": "长春市", "230100": "哈尔滨市", "320100": "南京市", "320200": "无锡市", "320500": "苏州市",
  "330100": "杭州市", "330200": "宁波市", "330300": "温州市", "340100": "合肥市", "350100": "福州市",
  "350200": "厦门市", "360100": "南昌市", "370100": "济南市", "370200": "青岛市", "410100": "郑州市",
  "420100": "武汉市", "430100": "长沙市", "440100": "广州市", "440300": "深圳市", "440600": "佛山市",
  "441900": "东莞市", "450100": "南宁市", "460100": "海口市", "510100": "成都市", "520100": "贵阳市",
  "530100": "昆明市", "610100": "西安市", "620100": "兰州市", "630100": "西宁市", "640100": "银川市",
  "650100": "乌鲁木齐市", "900000": "国际/海外",
  CN: "全国", unknown: "未识别",
};

export function formatRegionName(code?: string | null): string {
  if (!code) return "未识别";
  return REGION_NAMES[code] || code;
}
