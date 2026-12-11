/**
 * 人工标注评估、预警复核、保存视图的前端类型。
 * 独立定义，不引用任何服务端（数据库 / lib/db 等）模块，便于客户端直接使用。
 * 字段与 lib/db/schema.ts 中四张表一一对应；以 Json 结尾的列按字符串透传，不在此解析。
 */

// ---- 取值域（列均为 text，以下为约定的字符串取值） ----

/** 标注案例类型。 */
export type AnnotationCaseKind = "event_pair" | "story_pair" | "sentiment" | "alert";

/** 标注决策标签。 */
export type AnnotationLabel =
  | "same" | "different" | "skip"
  | "positive" | "neutral" | "negative"
  | "true_positive" | "false_positive" | "need_followup";

/** 预警复核结论。 */
export type AlertVerdict = "confirmed" | "false_positive" | "need_followup";

// ---- 与数据表对应的接口 ----

/** 对应 annotation_cases。 */
export interface AnnotationCase {
  id: string;
  kind: AnnotationCaseKind;
  leftId: string;
  rightId: string | null;
  leftTitle: string;
  rightTitle: string | null;
  similarity: number | null;
  commonKeywordsJson: string | null;
  contextJson: string | null;
  /** 案例来源，如 real_items / story_clusters / alerts。 */
  source: string;
  status: string;
  createdAt: number;
}

/** 对应 annotation_decisions。 */
export interface AnnotationDecision {
  id: string;
  caseId: string;
  label: AnnotationLabel;
  reviewer: string | null;
  note: string | null;
  createdAt: number;
  updatedAt: number;
}

/** 对应 alert_reviews。 */
export interface AlertReview {
  id: string;
  alertId: string;
  verdict: AlertVerdict;
  conclusion: string;
  reviewer: string | null;
  createdAt: number;
  updatedAt: number;
}

/** 对应 saved_views。 */
export interface SavedView {
  id: string;
  name: string;
  /** 所属页面，如 / 、 /items 、 /alerts 、 /stories。 */
  scope: string;
  filtersJson: string;
  createdAt: number;
  updatedAt: number;
}

// ---- 轻量组合 / 输入类型 ----

/** 标注案例连同其决策；尚未决策时 decision 为 null。 */
export interface AnnotationCaseWithDecision extends AnnotationCase {
  decision: AnnotationDecision | null;
}

/** 提交一条标注决策；reviewer 缺省时由服务端填 local。 */
export interface AnnotationDecisionInput {
  caseId: string;
  label: AnnotationLabel;
  note?: string;
  reviewer?: string;
}

/** 提交一条预警复核；conclusion 缺省为空串，reviewer 缺省为 local。 */
export interface AlertReviewInput {
  alertId: string;
  verdict: AlertVerdict;
  conclusion?: string;
  reviewer?: string;
}

/** 新建一个保存视图（scope + name 唯一）。 */
export interface SavedViewInput {
  name: string;
  scope: string;
  filtersJson: string;
}
