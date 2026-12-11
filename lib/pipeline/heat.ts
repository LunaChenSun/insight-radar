import { clamp } from "../utils";

export const HEAT_WEIGHTS = { items: 0.4, sources: 0.25, platforms: 0.2, time: 0.15 } as const;

export interface HeatItem {
  sourceId: string;
  platform: string;
  publishedAt?: number | null;
  fetchedAt?: number | null;
  /** 独立信源组（同一媒体集团归并）；缺省时回退到 sourceId，保证旧调用行为不变。 */
  publisherGroup?: string;
  /** 来源权重 0.5–1.5；缺省按 1 处理，仅用于温和加权。 */
  sourceWeight?: number;
}

export interface HeatOptions {
  itemSaturation?: number;
  sourceSaturation?: number;
  platformSaturation?: number;
  timeHalfLifeHours?: number;
}

export interface HeatResult {
  score: number;
  itemScore: number;
  sourceScore: number;
  platformScore: number;
  timeScore: number;
  itemCount60m: number;
  sourceCount6h: number;
  platformCount24h: number;
  itemCount24h: number;
  explanation: string[];
}

function timestampOf(item: HeatItem): number | undefined {
  const timestamp = item.publishedAt ?? item.fetchedAt ?? undefined;
  return timestamp !== undefined && Number.isFinite(timestamp) ? timestamp : undefined;
}

/**
 * 计算 60 分钟条目、6 小时独立信源、24 小时平台与六小时半衰期热度。
 *
 * 总分公式（各分项均为 0–100，故加权和天然落在 0–100，clamp 仅防御浮点尾差）：
 *   score = clamp(0.4*itemScore + 0.25*sourceScore + 0.2*platformScore + 0.15*timeScore, 0, 100)
 *   itemScore     = 100 * (1 - exp(-itemCount60m / itemSaturation))
 *   platformScore = 100 * (1 - exp(-platformCount24h / platformSaturation))
 *   timeScore     = 100 * mean(exp(-ln2 * ageMinutes / halfLifeMinutes))（24h 窗口）
 *
 * 来源广度 sourceScore（本次改造）：
 *   n = 6h 窗口内按 publisherGroup 去重的「独立信源组」数；未标注 publisherGroup 的条目
 *       回退到 sourceId（兼容旧数据与 detect.ts 等旧调用），因此同一媒体集团的多个频道只计一次。
 *   avgWeight = n 个独立信源组 sourceWeight 的均值（每组只取一次；缺省/非法按 1，clamp 到 [0.5,1.5]）。
 *   weightFactor = clamp(1 + (avgWeight - 1) * 0.2, 0.9, 1.1)  // 温和加权，最多 ±10%
 *   sourceScore = clamp(100 * (1 - exp(-n / sourceSaturation)) * weightFactor, 0, 100)
 *   权重缺省或全为 1 时 weightFactor = 1，sourceScore 与原公式完全一致（向后兼容）。
 */
export function calculateHeat(items: readonly HeatItem[], now: number, options: HeatOptions = {}): HeatResult {
  const validItems = items.flatMap((item) => {
    const timestamp = timestampOf(item);
    if (timestamp === undefined) return [];
    return [{ ...item, timestamp, ageMinutes: Math.max(0, now - timestamp) / 60_000 }];
  });
  const recent60m = validItems.filter(({ ageMinutes }) => ageMinutes <= 60);
  const recent6h = validItems.filter(({ ageMinutes }) => ageMinutes <= 360);
  const recent24h = validItems.filter(({ ageMinutes }) => ageMinutes <= 1_440);
  const itemCount60m = recent60m.length;
  // 按独立信源组去重统计来源广度，并按组只记录一次来源权重供温和加权使用。
  const independentGroups = new Map<string, number>();
  for (const item of recent6h) {
    const group = item.publisherGroup || item.sourceId;
    if (independentGroups.has(group)) continue;
    const weight = typeof item.sourceWeight === "number" && Number.isFinite(item.sourceWeight)
      ? clamp(item.sourceWeight, 0.5, 1.5)
      : 1;
    independentGroups.set(group, weight);
  }
  const sourceCount6h = independentGroups.size;
  const groupWeights = [...independentGroups.values()];
  const avgWeight = groupWeights.length
    ? groupWeights.reduce((sum, weight) => sum + weight, 0) / groupWeights.length
    : 1;
  const weightFactor = clamp(1 + (avgWeight - 1) * 0.2, 0.9, 1.1);
  const platformCount24h = new Set(recent24h.map(({ platform }) => platform)).size;
  const itemScore = 100 * (1 - Math.exp(-itemCount60m / (options.itemSaturation ?? 5)));
  const sourceScore = clamp(100 * (1 - Math.exp(-sourceCount6h / (options.sourceSaturation ?? 3))) * weightFactor, 0, 100);
  const platformScore = 100 * (1 - Math.exp(-platformCount24h / (options.platformSaturation ?? 3)));
  const halfLifeMinutes = (options.timeHalfLifeHours ?? 6) * 60;
  const timeScore = recent24h.length === 0
    ? 0
    : 100 * recent24h.reduce((sum, item) => sum + Math.exp(-Math.LN2 * item.ageMinutes / halfLifeMinutes), 0) / recent24h.length;
  const score = clamp(
    HEAT_WEIGHTS.items * itemScore
      + HEAT_WEIGHTS.sources * sourceScore
      + HEAT_WEIGHTS.platforms * platformScore
      + HEAT_WEIGHTS.time * timeScore,
    0,
    100,
  );
  return {
    score,
    itemScore,
    sourceScore,
    platformScore,
    timeScore,
    itemCount60m,
    sourceCount6h,
    platformCount24h,
    itemCount24h: recent24h.length,
    explanation: [
      `60 分钟条目 ${itemCount60m} 条，分项 ${itemScore.toFixed(2)}`,
      `6 小时独立信源 ${sourceCount6h} 组（按信源组去重），权重系数 ${weightFactor.toFixed(2)}，分项 ${sourceScore.toFixed(2)}`,
      `24 小时平台 ${platformCount24h} 个，分项 ${platformScore.toFixed(2)}`,
      `24 小时条目时间衰减分项 ${timeScore.toFixed(2)}`,
    ],
  };
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** 中位数绝对偏差（MAD）。 */
export function mad(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const center = median(values);
  return median(values.map((value) => Math.abs(value - center)));
}

export interface HeatAnomalyOptions {
  minBaseline?: number;
  robustSigmaMultiplier?: number;
  minHeatIncrease?: number;
}

export interface HeatAnomalyResult {
  status: "normal" | "anomaly" | "insufficient_baseline";
  anomalous: boolean;
  sampleCount: number;
  currentHeat: number;
  baselineMedian: number;
  mad: number;
  robustSigma: number;
  threshold: number;
  heatIncrease: number;
  reason: string;
}

/** 默认要求至少 5 条基线，同时超过 3 个稳健 sigma 且热度增量至少 15。 */
export function detectHeatAnomaly(
  currentHeat: number,
  baseline: readonly number[],
  options: HeatAnomalyOptions = {},
): HeatAnomalyResult {
  const samples = baseline.filter(Number.isFinite);
  const minBaseline = options.minBaseline ?? 5;
  const baselineMedian = median(samples);
  const deviation = mad(samples);
  const robustSigma = 1.4826 * deviation;
  const threshold = baselineMedian + (options.robustSigmaMultiplier ?? 3) * robustSigma;
  const heatIncrease = currentHeat - baselineMedian;
  if (samples.length < minBaseline) {
    return {
      status: "insufficient_baseline",
      anomalous: false,
      sampleCount: samples.length,
      currentHeat,
      baselineMedian,
      mad: deviation,
      robustSigma,
      threshold,
      heatIncrease,
      reason: `基线仅 ${samples.length} 条，至少需要 ${minBaseline} 条`,
    };
  }
  // 容忍等值阈值计算中的浮点尾差，避免恰好位于 3 sigma 时误报。
  const anomalous = currentHeat > threshold + 1e-9 && heatIncrease >= (options.minHeatIncrease ?? 15);
  return {
    status: anomalous ? "anomaly" : "normal",
    anomalous,
    sampleCount: samples.length,
    currentHeat,
    baselineMedian,
    mad: deviation,
    robustSigma,
    threshold,
    heatIncrease,
    reason: anomalous
      ? "热度同时超过稳健 sigma 阈值与最小增量"
      : "热度未同时满足稳健 sigma 阈值和最小增量",
  };
}
