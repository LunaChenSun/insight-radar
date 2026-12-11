import { createHash } from "node:crypto";
import { normalizeText } from "./normalize";
import { characterNgrams, tokenize } from "./tokenize";

function featureHash64(feature: string): bigint {
  const digest = createHash("sha256").update(feature, "utf8").digest();
  return digest.readBigUInt64BE(0);
}

/** 计算 64 位 SimHash，返回固定 16 位小写十六进制字符串。 */
export function simhash64(input: string | readonly string[]): string {
  const features = typeof input === "string" ? [...tokenize(input), ...characterNgrams(input, 3)] : input;
  const frequencies = new Map<string, number>();
  for (const feature of features) {
    const normalized = normalizeText(feature).toLocaleLowerCase("zh-CN");
    if (normalized) frequencies.set(normalized, (frequencies.get(normalized) ?? 0) + 1);
  }
  if (frequencies.size === 0) return "0000000000000000";

  const weights = Array<number>(64).fill(0);
  for (const [feature, frequency] of frequencies) {
    const hash = featureHash64(feature);
    for (let bit = 0; bit < 64; bit += 1) {
      weights[bit] += (hash & (1n << BigInt(bit))) === 0n ? -frequency : frequency;
    }
  }
  let result = 0n;
  for (let bit = 0; bit < 64; bit += 1) {
    if (weights[bit] > 0) result |= 1n << BigInt(bit);
  }
  return result.toString(16).padStart(16, "0");
}

function parseHash64(hash: string): bigint {
  const normalized = hash.trim().replace(/^0x/i, "");
  if (!/^[\da-f]{1,16}$/i.test(normalized)) throw new TypeError("SimHash64 必须是 1 到 16 位十六进制字符串");
  return BigInt(`0x${normalized}`);
}

export function hammingDistance(left: string, right: string): number {
  let value = parseHash64(left) ^ parseHash64(right);
  let distance = 0;
  while (value > 0n) {
    value &= value - 1n;
    distance += 1;
  }
  return distance;
}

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

/** 标题相似度由词项 Jaccard 与字符 trigram Dice 等权组成。 */
export function titleSimilarity(left: string, right: string): number {
  const normalizedLeft = normalizeText(left);
  const normalizedRight = normalizeText(right);
  if (!normalizedLeft || !normalizedRight) return 0;
  if (normalizedLeft === normalizedRight) return 1;
  const tokenScore = jaccard(new Set(tokenize(normalizedLeft)), new Set(tokenize(normalizedRight)));
  const gramScore = dice(characterNgrams(normalizedLeft, 3), characterNgrams(normalizedRight, 3));
  return (tokenScore + gramScore) / 2;
}

export interface NearDuplicateInput {
  title: string;
  content?: string;
  simhash64?: string;
}

export interface NearDuplicateOptions {
  maxHammingDistance?: number;
  minTitleSimilarity?: number;
}

export interface NearDuplicateComparison {
  duplicate: boolean;
  hammingDistance: number;
  titleSimilarity: number;
  contentSimilarity: number;
  explanation: string[];
}

export function compareNearDuplicate(
  left: NearDuplicateInput,
  right: NearDuplicateInput,
  options: NearDuplicateOptions = {},
): NearDuplicateComparison {
  const leftHash = left.simhash64 ?? simhash64(`${left.title}\n${left.content ?? ""}`);
  const rightHash = right.simhash64 ?? simhash64(`${right.title}\n${right.content ?? ""}`);
  const distance = hammingDistance(leftHash, rightHash);
  const titleScore = titleSimilarity(left.title, right.title);
  const maxDistance = options.maxHammingDistance ?? 3;
  const minTitleScore = options.minTitleSimilarity ?? 0.65;
  const hasTitle = Boolean(normalizeText(left.title) && normalizeText(right.title));
  const duplicate = hasTitle && distance <= maxDistance && titleScore >= minTitleScore;
  return {
    duplicate,
    hammingDistance: distance,
    titleSimilarity: titleScore,
    contentSimilarity: 1 - distance / 64,
    explanation: [
      `SimHash 汉明距离 ${distance}（阈值 ≤ ${maxDistance}）`,
      `标题相似度 ${titleScore.toFixed(3)}（阈值 ≥ ${minTitleScore}）`,
    ],
  };
}

export function isNearDuplicate(
  left: NearDuplicateInput,
  right: NearDuplicateInput,
  options: NearDuplicateOptions = {},
): boolean {
  return compareNearDuplicate(left, right, options).duplicate;
}
