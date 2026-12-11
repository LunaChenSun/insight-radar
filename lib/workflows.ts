import fs from "node:fs";
import path from "node:path";
import { and, asc, desc, eq } from "drizzle-orm";
import { parse } from "yaml";
import { db } from "@/lib/db/client";
import { alertReviews, savedViews } from "@/lib/db/schema";
import {
  readSourceConfigs,
  normalizeSourceConfig,
  syncSourceConfigs,
  resolveBaseSourcesPath,
  resolveLocalSourcesPath,
} from "@/lib/collectors/config";
import { safeFetchText } from "@/lib/collectors/http";
import { stringifySourcesPreservingComments } from "@/lib/source-config-write";
import { isDemo } from "@/lib/env";
import { now, uid } from "@/lib/utils";
import type { AlertReview, AlertVerdict, SavedView, SavedViewInput } from "@/lib/client/workflow-types";
import type { SourceConfig } from "@/lib/collectors/types";

// 预警复核、保存视图、来源在线管理的服务端逻辑。
// 写操作（createSavedView / deleteSavedView / saveAlertReview / sourceConfigUpdate）
// 只由 API 层在通过 assertWriteAllowed 后调用；testSourceConnection 只读配置、不写库。

type SavedViewRow = typeof savedViews.$inferSelect;
type AlertReviewRow = typeof alertReviews.$inferSelect;

function toSavedView(row: SavedViewRow): SavedView {
  return {
    id: row.id, name: row.name, scope: row.scope, filtersJson: row.filtersJson,
    createdAt: row.createdAt, updatedAt: row.updatedAt,
  };
}

function toAlertReview(row: AlertReviewRow): AlertReview {
  return {
    id: row.id, alertId: row.alertId, verdict: row.verdict as AlertVerdict,
    conclusion: row.conclusion, reviewer: row.reviewer,
    createdAt: row.createdAt, updatedAt: row.updatedAt,
  };
}

// ---- 保存视图 ----

/** 查询保存的视图；传入 scope 时只返回该页面下的视图。 */
export function listSavedViews(scope?: string): SavedView[] {
  const rows = scope
    ? db.select().from(savedViews).where(eq(savedViews.scope, scope))
      .orderBy(desc(savedViews.updatedAt), asc(savedViews.id)).all()
    : db.select().from(savedViews)
      .orderBy(desc(savedViews.updatedAt), asc(savedViews.id)).all();
  return rows.map(toSavedView);
}

/** 新建 / 更新保存视图：scope + name 已存在时更新其筛选条件，避免唯一约束报错。 */
export function createSavedView(input: SavedViewInput): SavedView {
  const name = input.name.trim();
  const scope = input.scope.trim();
  if (!name) throw new Error("视图名称不能为空");
  if (!scope) throw new Error("视图 scope 不能为空");
  const timestamp = now();
  const existing = db.select().from(savedViews)
    .where(and(eq(savedViews.scope, scope), eq(savedViews.name, name))).get();
  if (existing) {
    db.update(savedViews).set({ filtersJson: input.filtersJson, updatedAt: timestamp })
      .where(eq(savedViews.id, existing.id)).run();
    const row = db.select().from(savedViews).where(eq(savedViews.id, existing.id)).get();
    if (!row) throw new Error("保存视图失败");
    return toSavedView(row);
  }
  const id = uid();
  db.insert(savedViews).values({
    id, name, scope, filtersJson: input.filtersJson, createdAt: timestamp, updatedAt: timestamp,
  }).run();
  const row = db.select().from(savedViews).where(eq(savedViews.id, id)).get();
  if (!row) throw new Error("保存视图失败");
  return toSavedView(row);
}

/** 删除保存视图；返回是否命中（供 API 层决定 404）。 */
export function deleteSavedView(id: string): boolean {
  const existing = db.select({ id: savedViews.id }).from(savedViews).where(eq(savedViews.id, id)).get();
  if (!existing) return false;
  db.delete(savedViews).where(eq(savedViews.id, id)).run();
  return true;
}

// ---- 预警复核 ----

/** 列出全部预警复核结论。 */
export function listAlertReviews(): AlertReview[] {
  return db.select().from(alertReviews)
    .orderBy(desc(alertReviews.updatedAt), asc(alertReviews.id)).all().map(toAlertReview);
}

export interface SaveAlertReviewInput {
  verdict: AlertVerdict;
  conclusion?: string;
  reviewer?: string;
}

const VALID_VERDICTS: ReadonlySet<string> = new Set(["confirmed", "false_positive", "need_followup"]);

/** 校验 verdict 后按 alertId upsert 一条复核结论。 */
export function saveAlertReview(alertId: string, input: SaveAlertReviewInput): AlertReview {
  if (!VALID_VERDICTS.has(input.verdict)) throw new Error("不支持的复核结论");
  const timestamp = now();
  const conclusion = typeof input.conclusion === "string" ? input.conclusion.slice(0, 2000) : "";
  const reviewer = input.reviewer?.trim() || "local";
  db.insert(alertReviews).values({
    id: uid(), alertId, verdict: input.verdict, conclusion, reviewer,
    createdAt: timestamp, updatedAt: timestamp,
  }).onConflictDoUpdate({
    target: alertReviews.alertId,
    set: { verdict: input.verdict, conclusion, reviewer, updatedAt: timestamp },
  }).run();
  const row = db.select().from(alertReviews).where(eq(alertReviews.alertId, alertId)).get();
  if (!row) throw new Error("预警复核保存失败");
  return toAlertReview(row);
}

// ---- 来源在线管理 ----

export interface SourceConfigPatch {
  enabled?: boolean;
  intervalMinutes?: number;
  publisherGroup?: string;
  category?: string;
  sourceWeight?: number;
}

/**
 * 修改指定来源的可管理字段并同步数据库。
 * - 若本地存在 config/sources.local.yaml（被 .gitignore 忽略），则优先写入本地覆盖文件，
 *   避免在线调整启停/权重污染受 Git 跟踪的 config/sources.yaml。
 * - 否则保持向后兼容，直接写回 config/sources.yaml 并保留原有注释。
 */
export function sourceConfigUpdate(sourceId: string, patch: SourceConfigPatch): SourceConfig {
  if (isDemo) throw new Error("演示模式使用固定来源，无法修改采集配置");
  const allConfigs = readSourceConfigs();
  const current = allConfigs.find((config) => config.id === sourceId);
  if (!current) throw new Error(`来源 ${sourceId} 未在 config/sources.yaml 或 config/sources.local.yaml 中登记`);
  const updated = normalizeSourceConfig({ ...current, ...patch });

  const localFile = resolveLocalSourcesPath();
  const baseFile = resolveBaseSourcesPath();
  const targetFile = fs.existsSync(localFile) ? localFile : baseFile;

  const original = fs.existsSync(targetFile) ? fs.readFileSync(targetFile, "utf8") : "# 本地数据源覆盖配置\nsources: []\n";
  const raw = (parse(original) ?? {}) as Record<string, unknown>;
  const targetList = Array.isArray(raw.sources) ? [...(raw.sources as SourceConfig[])] : [];
  const existingIndex = targetList.findIndex((item) => item?.id === sourceId);
  if (existingIndex >= 0) targetList[existingIndex] = updated;
  else targetList.push(updated);

  // 保留文件顶层其它键与分组注释，写回规范化后的配置（含 requiredEnv 等原字段）。
  fs.writeFileSync(targetFile, stringifySourcesPreservingComments(original, { ...raw, sources: targetList }), "utf8");
  syncSourceConfigs();
  return updated;
}

export interface SourceTestResult {
  ok: boolean;
  status: number | string;
  contentType: string;
  message: string;
  missingEnv?: string[];
}

/** 按内容特征识别返回类型（safeFetchText 不暴露响应头，只能据正文判断）。 */
function sniffContentType(text: string): string {
  const head = text.slice(0, 4096).toLowerCase();
  if (/<!doctype html|<html[\s>]|<head[\s>]|<body[\s>]/.test(head)) return "text/html";
  if (/<rss[\s>]/.test(head)) return "application/rss+xml";
  if (/<feed[\s>]/.test(head)) return "application/atom+xml";
  if (/<\?xml|<rdf:rdf|<channel[\s>]|<item[\s>]|<entry[\s>]/.test(head)) return "application/xml";
  return "unknown";
}

/**
 * 连接测试：只读配置、不写数据库、不伪造成功。
 * - rss / html：只做一次安全 GET（safeFetchText，带 SSRF 防护/超时/大小限制），
 *   同时校验 HTTP 200 与 XML/HTML 内容特征。
 * - official_api：只检查 requiredEnv 是否齐全；缺失返回 not_configured，不做网络请求。
 */
export async function testSourceConnection(sourceId: string): Promise<SourceTestResult> {
  const config = readSourceConfigs().find((item) => item.id === sourceId) ?? null;
  if (!config) {
    return { ok: false, status: "not_configured", contentType: "", message: "该来源未在 config/sources.yaml 中登记，无法进行连接测试" };
  }
  if (config.type === "official_api") {
    const required = config.requiredEnv ?? [];
    const missingEnv = required.filter((key) => !process.env[key]);
    if (missingEnv.length > 0) {
      return {
        ok: false, status: "not_configured", contentType: "",
        message: `官方接口缺少环境变量：${missingEnv.join("、")}；未进行连接测试`, missingEnv,
      };
    }
    // 凭据齐全但响应适配器尚未实现，同样不能伪造连接成功。
    return {
      ok: false, status: "not_configured", contentType: "",
      message: "官方接口授权参数已配置，但响应适配器尚未实现，无法完成真实连接测试", missingEnv: [],
    };
  }
  if (config.type !== "rss" && config.type !== "html") {
    return { ok: false, status: "unsupported", contentType: "", message: "该来源类型暂不支持连接测试" };
  }
  try {
    const response = await safeFetchText(config.url, {
      timeoutMs: config.requestTimeoutMs ?? 10_000,
      maxBytes: config.maxResponseBytes ?? 1_000_000,
    });
    const status = response.status;
    const contentType = response.notModified ? "unknown" : sniffContentType(response.text);
    const xmlLike = ["application/rss+xml", "application/atom+xml", "application/xml", "text/xml"].includes(contentType);
    const matched = config.type === "rss" ? xmlLike : contentType === "text/html";
    const ok = status === 200 && matched;
    let message: string;
    if (status !== 200) message = `连接测试完成但状态非 200：HTTP ${status}`;
    else if (matched) message = `连接成功：HTTP 200，识别到${config.type === "rss" ? " XML/RSS" : " HTML"}内容（${contentType}）`;
    else message = `HTTP 200，但内容特征不符合 ${config.type} 来源（识别为 ${contentType}），未判定为有效连接`;
    return { ok, status, contentType, message };
  } catch (error) {
    const detail = error instanceof Error ? error.message : "未知错误";
    return { ok: false, status: 0, contentType: "", message: `连接失败：${detail}` };
  }
}
