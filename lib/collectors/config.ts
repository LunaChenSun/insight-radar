import fs from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { alertRules, collectionRuns, sources, type Source } from "@/lib/db/schema";
import { now, uid } from "@/lib/utils";
import { isDemo } from "@/lib/env";
import type { SourceConfig } from "./types";

export const SOURCE_WEIGHT_MIN = 0.5;
export const SOURCE_WEIGHT_MAX = 1.5;
export const DEFAULT_SOURCE_WEIGHT = 1;
export const DEFAULT_SOURCE_CATEGORY = "综合新闻";

/**
 * 校验并补全来源的可选分类字段，写入 configJson 前统一规范化：
 * publisherGroup 缺省回退为来源 id（自成一组，等价于旧的按 sourceId 统计）；
 * category 缺省为「综合新闻」；sourceWeight 缺省/非法为 1.0，合法值 clamp 到 [0.5, 1.5]。
 */
export function normalizeSourceConfig(config: SourceConfig): SourceConfig {
  return {
    ...config,
    publisherGroup: typeof config.publisherGroup === "string" && config.publisherGroup.trim()
      ? config.publisherGroup.trim()
      : config.id,
    category: typeof config.category === "string" && config.category.trim()
      ? config.category.trim()
      : DEFAULT_SOURCE_CATEGORY,
    sourceWeight: typeof config.sourceWeight === "number" && Number.isFinite(config.sourceWeight)
      ? Math.min(SOURCE_WEIGHT_MAX, Math.max(SOURCE_WEIGHT_MIN, config.sourceWeight))
      : DEFAULT_SOURCE_WEIGHT,
  };
}

export function resolveBaseSourcesPath(cwd = process.cwd()): string {
  return path.resolve(cwd, "config/sources.yaml");
}

export function resolveLocalSourcesPath(cwd = process.cwd()): string {
  const override = process.env.SOURCES_LOCAL_PATH?.trim();
  return override ? path.resolve(cwd, override) : path.resolve(cwd, "config/sources.local.yaml");
}

function parseSourceYamlFile(file: string): Partial<SourceConfig>[] {
  if (!fs.existsSync(file)) return [];
  const parsed = parse(fs.readFileSync(file, "utf8")) as { sources?: Partial<SourceConfig>[] } | null;
  return Array.isArray(parsed?.sources) ? parsed.sources : [];
}

/**
 * 读取公开基础来源（config/sources.yaml）并合并可选的本地扩展/覆盖文件（config/sources.local.yaml）。
 * 本地文件默认被 .gitignore 忽略，便于持续增补私有或自定义信源且不污染 Git 仓库。
 */
export function readSourceConfigs(cwd = process.cwd()): SourceConfig[] {
  if (isDemo) return [];
  const baseEntries = parseSourceYamlFile(resolveBaseSourcesPath(cwd));
  const localEntries = parseSourceYamlFile(resolveLocalSourcesPath(cwd));

  const merged: SourceConfig[] = [];
  const indexById = new Map<string, number>();

  for (const entry of baseEntries) {
    if (!entry?.id) continue;
    indexById.set(entry.id, merged.length);
    merged.push(normalizeSourceConfig(entry as SourceConfig));
  }

  for (const entry of localEntries) {
    if (!entry?.id) continue;
    const existingIndex = indexById.get(entry.id);
    if (existingIndex !== undefined) {
      merged[existingIndex] = normalizeSourceConfig({ ...merged[existingIndex], ...entry });
    } else {
      indexById.set(entry.id, merged.length);
      merged.push(normalizeSourceConfig(entry as SourceConfig));
    }
  }

  return merged;
}

export function sourceConfig(source: Source): SourceConfig {
  return JSON.parse(source.configJson) as SourceConfig;
}

export function syncSourceConfigs() {
  if (isDemo) {
    ensureAlertRules();
    return;
  }
  const timestamp = now();
  const configs = readSourceConfigs();
  const configuredIds = new Set(configs.map((config) => config.id));
  for (const source of db.select().from(sources).all()) {
    if (!configuredIds.has(source.id) && source.type !== "demo" && (source.enabled || source.status !== "disabled")) {
      db.update(sources).set({ enabled: false, status: "disabled", updatedAt: timestamp }).where(eq(sources.id, source.id)).run();
    }
  }
  for (const config of configs) {
    const existing = db.select().from(sources).where(eq(sources.id, config.id)).get();
    const notConfigured = config.type === "official_api" && ((config.requiredEnv || []).some((key) => !process.env[key]) || !config.enabled);
    const values = {
      name: config.name,
      adapterKey: config.adapter,
      type: config.type,
      platform: config.platform,
      baseUrl: config.url,
      regionCode: config.region || "unknown",
      enabled: config.enabled,
      configJson: JSON.stringify(config),
      updatedAt: timestamp,
      ...(notConfigured ? { status: "not_configured" } : {}),
    };
    if (existing) db.update(sources).set(values).where(eq(sources.id, config.id)).run();
    else db.insert(sources).values({ id: config.id, ...values, status: notConfigured ? "not_configured" : "idle", createdAt: timestamp }).run();
  }
  ensureAlertRules();
}

export function recoverInterruptedCollections() {
  const timestamp = now();
  db.update(collectionRuns).set({ status: "failed", finishedAt: timestamp, errorCode: "PROCESS_RESTARTED", errorMessage: "服务重启，遗留任务已终止" }).where(eq(collectionRuns.status, "running")).run();
  db.update(sources).set({ status: "failed", lastErrorCode: "PROCESS_RESTARTED", lastErrorMessage: "服务重启，遗留采集已终止", updatedAt: timestamp }).where(eq(sources.status, "collecting")).run();
}

export function ensureAlertRules() {
  const timestamp = now();
  const defaults = [
    { id: "heat-spike-default", name: "热度异常上升", type: "heat_spike", configJson: JSON.stringify({ minItems: 5, minBaseline: 12, robustSigmaMultiplier: 3, minHeatIncrease: 15 }) },
    { id: "major-negative-default", name: "重大负面舆情", type: "major_negative", configJson: JSON.stringify({ minNegativeItems: 3, minNegativeRatio: 0.6, minSources: 2, minHeat: 40, minEvidenceItems: 2 }) },
  ];
  for (const rule of defaults) {
    const existing = db.select().from(alertRules).where(eq(alertRules.id, rule.id)).get();
    if (!existing) db.insert(alertRules).values({ ...rule, enabled: true, cooldownMinutes: 60, webhookEnabled: false, createdAt: timestamp, updatedAt: timestamp }).run();
  }
}
