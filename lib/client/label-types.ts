/**
 * 人工标注评估工作台的前端类型。
 * 结构与服务端 lib/labels.ts 的返回一致；仅引用前端类型模块，不引用任何服务端（数据库 / lib/db 等）模块。
 */
import type { AnnotationCase, AnnotationCaseKind, AnnotationDecision, AnnotationLabel } from "@/lib/client/workflow-types";
import type { DataStatus } from "@/lib/types";

export type { AnnotationCaseKind, AnnotationLabel };

/** 解析后的标注上下文，键由服务端 contextJson 决定。 */
export interface LabelContext {
  [key: string]: unknown;
}

/** 单个标注案例：对应 annotation_cases，附带解析后的关键词 / 上下文及其决策。 */
export interface LabelCase extends AnnotationCase {
  decision: AnnotationDecision | null;
  commonKeywords: string[];
  context: LabelContext;
}

/** GET /api/v1/labels 的返回数据。 */
export interface LabelCasesData {
  items: LabelCase[];
  /** 当前筛选条件下的案例总数（用于分页）。 */
  total: number;
  nextCursor: string | null;
  hasMore: boolean;
  labeledCount: number;
  pendingCount: number;
  dataStatus: DataStatus;
}

/** 提交标注决策；caseId 来自 URL，这里只需标签与可选备注。 */
export interface LabelDecisionInput {
  label: "same" | "different" | "skip";
  note?: string;
  reviewer?: string;
}

/** POST /api/v1/labels { action:'generate' } 的返回数据。 */
export interface GenerateLabelCasesResult {
  generated: number;
  eventPairs: number;
  storyPairs: number;
  attempted: number;
}

/** 单个阈值下的 precision / recall / F1。 */
export interface ThresholdMetric {
  threshold: number;
  precision: number;
  recall: number;
  f1: number;
  truePositive: number;
  falsePositive: number;
  falseNegative: number;
}

/** story_pair 某个分桶的标签分布。 */
export interface StoryBucket {
  bucket: string;
  total: number;
  same: number;
  different: number;
  skip: number;
}

/** GET /api/v1/labels?view=evaluation 的返回数据。 */
export interface LabelEvaluation {
  enough: boolean;
  message: string;
  minRecommendedLabeled: number;
  labeledEventPairs: number;
  sameCount: number;
  differentCount: number;
  skipCount: number;
  labeledStoryPairs: number;
  /** 阈值 0.50–0.75，步长 0.01。 */
  thresholds: ThresholdMetric[];
  /** 阈值 0.50–0.75，步长 0.05。 */
  coarseThresholds: ThresholdMetric[];
  recommendedThreshold: number | null;
  recommendedF1: number;
  storyPairBuckets: {
    byCommonKeywordCount: StoryBucket[];
    byJaccard: StoryBucket[];
  };
}
