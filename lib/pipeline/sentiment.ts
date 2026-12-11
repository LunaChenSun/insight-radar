import builtInSentiment from "../../config/sentiment.zh.json" with { type: "json" };
import { clamp } from "../utils";
import { normalizeText } from "./normalize";

export const SENTIMENT_ALGORITHM_VERSION = "1.0.0";

export interface SentimentDictionary {
  positive: Record<string, number>;
  negative: Record<string, number>;
  negations: readonly string[];
  degrees: Record<string, number>;
}

export const DEFAULT_SENTIMENT_DICTIONARY: SentimentDictionary = builtInSentiment;

export interface SentimentOptions {
  negationWindow?: number;
  labelThreshold?: number;
  minEvidence?: number;
  lowEvidenceRawScore?: number;
}

export interface SentimentEvidence {
  term: string;
  index: number;
  polarity: "positive" | "negative";
  baseScore: number;
  negations: string[];
  degrees: string[];
  negated: boolean;
  degreeMultiplier: number;
  contribution: number;
}

export interface SentimentResult {
  label: "positive" | "neutral" | "negative";
  score: number;
  confidence: number;
  lowEvidence: boolean;
  rawScore: number;
  evidence: SentimentEvidence[];
  algorithmVersion: string;
}

interface TermCandidate {
  term: string;
  index: number;
  end: number;
  baseScore: number;
}

function findTerms(text: string, scores: Record<string, number>): TermCandidate[] {
  const candidates: TermCandidate[] = [];
  for (const [term, baseScore] of Object.entries(scores)) {
    const normalizedTerm = normalizeText(term);
    if (!normalizedTerm) continue;
    let fromIndex = 0;
    while (fromIndex <= text.length - normalizedTerm.length) {
      const index = text.indexOf(normalizedTerm, fromIndex);
      if (index < 0) break;
      candidates.push({ term: normalizedTerm, index, end: index + normalizedTerm.length, baseScore });
      fromIndex = index + normalizedTerm.length;
    }
  }
  return candidates;
}

function nonOverlapping<T extends { index: number; end: number }>(candidates: T[]): T[] {
  const sorted = [...candidates].sort((left, right) =>
    left.index - right.index || (right.end - right.index) - (left.end - left.index),
  );
  const accepted: T[] = [];
  let lastEnd = -1;
  for (const candidate of sorted) {
    if (candidate.index < lastEnd) continue;
    accepted.push(candidate);
    lastEnd = candidate.end;
  }
  return accepted;
}

function findModifiers(prefix: string, modifiers: readonly string[]): string[] {
  const candidates: { term: string; index: number; end: number }[] = [];
  for (const modifier of modifiers) {
    const term = normalizeText(modifier);
    if (!term) continue;
    let fromIndex = 0;
    while (fromIndex <= prefix.length - term.length) {
      const index = prefix.indexOf(term, fromIndex);
      if (index < 0) break;
      candidates.push({ term, index, end: index + term.length });
      fromIndex = index + term.length;
    }
  }
  return nonOverlapping(candidates).map(({ term }) => term);
}

/** 基于词典的轻量情感分析；否定词翻转极性，程度词乘法调整权重。 */
export function analyzeSentiment(
  input: string,
  dictionary: SentimentDictionary = DEFAULT_SENTIMENT_DICTIONARY,
  options: SentimentOptions = {},
): SentimentResult {
  const text = normalizeText(input);
  const candidates = nonOverlapping([
    ...findTerms(text, dictionary.positive),
    ...findTerms(text, dictionary.negative),
  ]);
  const evidence: SentimentEvidence[] = [];
  const negationWindow = options.negationWindow ?? 4;

  for (const candidate of candidates) {
    const rawPrefix = text.slice(Math.max(0, candidate.index - negationWindow), candidate.index);
    const prefix = rawPrefix.split(/[。！？!?；;\n]/).pop() ?? "";
    const negations = findModifiers(prefix, dictionary.negations);
    const degrees = findModifiers(prefix, Object.keys(dictionary.degrees));
    const rawDegreeMultiplier = degrees.reduce(
      (multiplier, degree) => multiplier * (dictionary.degrees[degree] ?? 1),
      1,
    );
    const degreeMultiplier = clamp(rawDegreeMultiplier, 0.25, 3);
    const negated = negations.length % 2 === 1;
    const contribution = candidate.baseScore * degreeMultiplier * (negated ? -1 : 1);
    evidence.push({
      term: candidate.term,
      index: candidate.index,
      polarity: candidate.baseScore >= 0 ? "positive" : "negative",
      baseScore: candidate.baseScore,
      negations,
      degrees,
      negated,
      degreeMultiplier,
      contribution,
    });
  }

  const rawScore = evidence.reduce((sum, item) => sum + item.contribution, 0);
  const score = clamp(Math.tanh(rawScore / 2), -1, 1);
  const threshold = options.labelThreshold ?? 0.1;
  const label = score > threshold ? "positive" : score < -threshold ? "negative" : "neutral";
  const confidence = evidence.length === 0
    ? 0
    : clamp((1 - Math.exp(-Math.abs(rawScore) / 2)) * 0.8 + Math.min(evidence.length, 3) * 0.05, 0, 0.95);
  const lowEvidence = evidence.length < (options.minEvidence ?? 2)
    || Math.abs(rawScore) < (options.lowEvidenceRawScore ?? 0.5);

  return {
    label,
    score,
    confidence,
    lowEvidence,
    rawScore,
    evidence,
    algorithmVersion: SENTIMENT_ALGORITHM_VERSION,
  };
}
