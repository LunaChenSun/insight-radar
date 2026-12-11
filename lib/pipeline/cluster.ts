import { clamp } from "../utils";
import { characterNgrams, extractKeywords, tokenize } from "./tokenize";

export const CLUSTER_WEIGHTS = { title: 0.55, content: 0.35, time: 0.1 } as const;

function jaccard(left: ReadonlySet<string>, right: ReadonlySet<string>): number {
  if (left.size === 0 || right.size === 0) return 0;
  let intersection = 0;
  for (const value of left) if (right.has(value)) intersection += 1;
  return intersection / (left.size + right.size - intersection);
}

function dice(left: readonly string[], right: readonly string[]): number {
  const leftSet = new Set(left);
  const rightSet = new Set(right);
  if (leftSet.size === 0 || rightSet.size === 0) return 0;
  let intersection = 0;
  for (const value of leftSet) if (rightSet.has(value)) intersection += 1;
  return (2 * intersection) / (leftSet.size + rightSet.size);
}

/** 标题词项 Jaccard 与字符 trigram Dice 的等权相似度。 */
export function titleFeatureSimilarity(left: string, right: string): number {
  if (!left.trim() || !right.trim()) return 0;
  if (left.normalize("NFKC") === right.normalize("NFKC")) return 1;
  return 0.5 * jaccard(new Set(tokenize(left)), new Set(tokenize(right)))
    + 0.5 * dice(characterNgrams(left, 3), characterNgrams(right, 3));
}

/** 为语料构建平滑 IDF：log((N + 1) / (df + 1)) + 1。 */
export function buildIdf(documents: readonly (string | readonly string[])[]): Record<string, number> {
  const documentFrequency = new Map<string, number>();
  for (const document of documents) {
    const tokens = typeof document === "string" ? tokenize(document) : document;
    for (const token of new Set(tokens)) documentFrequency.set(token, (documentFrequency.get(token) ?? 0) + 1);
  }
  const idf: Record<string, number> = {};
  for (const [token, frequency] of documentFrequency) {
    idf[token] = Math.log((documents.length + 1) / (frequency + 1)) + 1;
  }
  return idf;
}

function tfidfVector(document: string | readonly string[], idf: Readonly<Record<string, number>>): Map<string, number> {
  const tokens = typeof document === "string" ? tokenize(document) : document;
  const counts = new Map<string, number>();
  for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
  const vector = new Map<string, number>();
  for (const [token, count] of counts) {
    vector.set(token, (count / Math.max(1, tokens.length)) * (idf[token] ?? 1));
  }
  return vector;
}

export function tfidfCosine(
  left: string | readonly string[],
  right: string | readonly string[],
  idf: Readonly<Record<string, number>> = {},
): number {
  const leftVector = tfidfVector(left, idf);
  const rightVector = tfidfVector(right, idf);
  if (leftVector.size === 0 || rightVector.size === 0) return 0;
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (const weight of leftVector.values()) leftNorm += weight * weight;
  for (const weight of rightVector.values()) rightNorm += weight * weight;
  const [smaller, larger] = leftVector.size <= rightVector.size ? [leftVector, rightVector] : [rightVector, leftVector];
  for (const [token, weight] of smaller) dot += weight * (larger.get(token) ?? 0);
  return dot === 0 ? 0 : clamp(dot / Math.sqrt(leftNorm * rightNorm), 0, 1);
}

export interface ClusterDocument {
  id: string;
  title: string;
  content?: string;
  publishedAt?: number;
  keywords?: readonly string[];
}

export interface ClusterOptions {
  idf?: Readonly<Record<string, number>>;
  minScore?: number;
  minCommonKeywords?: number;
  timeHalfLifeHours?: number;
}

export interface ClusterSimilarity {
  score: number;
  titleScore: number;
  contentScore: number;
  timeScore: number;
  commonKeywords: string[];
  shouldMerge: boolean;
  weights: typeof CLUSTER_WEIGHTS;
  explanation: string[];
}

function documentKeywords(document: ClusterDocument): Set<string> {
  const keywords = document.keywords?.length
    ? document.keywords
    : extractKeywords(`${document.title}\n${document.content ?? ""}`, 8);
  return new Set(keywords.map((keyword) => keyword.normalize("NFKC").toLocaleLowerCase("zh-CN")));
}

/** 综合标题、正文和时间相似度，并以共同关键词约束防止过度合并。 */
export function clusterSimilarity(left: ClusterDocument, right: ClusterDocument, options: ClusterOptions = {}): ClusterSimilarity {
  const titleScore = titleFeatureSimilarity(left.title, right.title);
  const contentScore = tfidfCosine(left.content ?? "", right.content ?? "", options.idf);
  let timeScore = 0;
  if (left.publishedAt !== undefined && right.publishedAt !== undefined) {
    const hours = Math.abs(left.publishedAt - right.publishedAt) / 3_600_000;
    const halfLife = options.timeHalfLifeHours ?? 24;
    timeScore = Math.exp(-Math.LN2 * Math.max(0, hours) / halfLife);
  }
  const leftKeywords = documentKeywords(left);
  const rightKeywords = documentKeywords(right);
  const commonKeywords = [...leftKeywords].filter((keyword) => rightKeywords.has(keyword)).sort();
  const score = clamp(
    CLUSTER_WEIGHTS.title * titleScore + CLUSTER_WEIGHTS.content * contentScore + CLUSTER_WEIGHTS.time * timeScore,
    0,
    1,
  );
  const minScore = options.minScore ?? 0.6;
  const minCommonKeywords = options.minCommonKeywords ?? 1;
  const shouldMerge = commonKeywords.length >= minCommonKeywords && score >= minScore;
  return {
    score,
    titleScore,
    contentScore,
    timeScore,
    commonKeywords,
    shouldMerge,
    weights: CLUSTER_WEIGHTS,
    explanation: [
      `标题相似度 ${titleScore.toFixed(3)} × ${CLUSTER_WEIGHTS.title}`,
      `正文 TF-IDF 余弦 ${contentScore.toFixed(3)} × ${CLUSTER_WEIGHTS.content}`,
      `时间衰减 ${timeScore.toFixed(3)} × ${CLUSTER_WEIGHTS.time}`,
      `共同关键词 ${commonKeywords.length} 个（要求 ≥ ${minCommonKeywords}）`,
      `综合得分 ${score.toFixed(3)}（合并阈值 ≥ ${minScore}）`,
    ],
  };
}
