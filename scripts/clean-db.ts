import "../lib/load-env-auto";
import { eq } from "drizzle-orm";
import { db, runMigrations } from "../lib/db/client";
import { alertRules, annotationCases, events, items, sources } from "../lib/db/schema";
import { detectRegion, normalizeText } from "../lib/pipeline/normalize";
import { extractKeywords } from "../lib/pipeline/tokenize";
import { collectSource } from "../lib/pipeline/run";
import { safeFetchText } from "../lib/collectors/http";
import { scanAlerts } from "../lib/alerts/detect";
import { rebuildStoryClusters } from "../lib/stories";
import { generateLabelCases } from "../lib/labels";
import { sourceConfigUpdate } from "../lib/workflows";
import { isDemo } from "../lib/env";

async function main() {
  if (isDemo) {
    console.error("[Insight Radar] clean:db 不支持在演示模式下运行。");
    process.exit(1);
  }

  runMigrations();

  let updatedItems = 0;
  let updatedRegions = 0;
  let updatedEvents = 0;
  let clearedPendingLabels = 0;

  db.transaction(() => {
    for (const item of db.select().from(items).all()) {
      const title = normalizeText(item.title);
      const summary = normalizeText(item.summary);
      const contentText = normalizeText(item.contentText);
      const regionCode = item.regionCode === "unknown"
        ? detectRegion(`${title}\n${summary}\n${contentText}`)
        : item.regionCode;
      if (regionCode !== item.regionCode) updatedRegions += 1;
      if (title !== item.title || summary !== item.summary || contentText !== item.contentText || regionCode !== item.regionCode) {
        db.update(items).set({ title, summary, contentText, regionCode }).where(eq(items.id, item.id)).run();
        updatedItems += 1;
      }
    }

    for (const event of db.select().from(events).all()) {
      const title = normalizeText(event.title);
      const summary = normalizeText(event.summary);
      const keywords = extractKeywords(`${title} ${title} ${summary}`, 8);
      const keywordsJson = JSON.stringify(keywords);
      if (title !== event.title || summary !== event.summary || keywordsJson !== event.keywordsJson) {
        db.update(events).set({ title, summary, keywordsJson }).where(eq(events.id, event.id)).run();
        updatedEvents += 1;
      }
    }

    // 适配真实公开 RSS 密度的重大负面规则参数（evidenceItems 为带情感证据的条目数，不能大于 minNegativeItems）
    const realNegativeConfig = JSON.stringify({
      windowHours: 24,
      minNegativeItems: 1,
      minNegativeRatio: 0.6,
      minSources: 1,
      minHeat: 22,
      minEvidenceItems: 1,
    });
    db.update(alertRules)
      .set({ configJson: realNegativeConfig, updatedAt: Date.now() })
      .where(eq(alertRules.id, "major-negative-default"))
      .run();

    clearedPendingLabels = Number(
      db.delete(annotationCases).where(eq(annotationCases.status, "pending")).run().changes ?? 0,
    );
  });

  const stories = rebuildStoryClusters();
  const labels = generateLabelCases(300);
  const generatedAlerts = await scanAlerts();

  let govStatus = "unchanged";
  const govSource = db.select().from(sources).where(eq(sources.id, "gov-pushinfo")).get();
  if (govSource && govSource.enabled) {
    try {
      const collectResult = await collectSource("gov-pushinfo", "manual");
      govStatus = collectResult.processingErrors > 0 ? "partial_disabled" : "healthy";
      if (collectResult.processingErrors > 0) {
        sourceConfigUpdate("gov-pushinfo", { enabled: false });
        db.update(sources)
          .set({ status: "idle", lastErrorCode: null, lastErrorMessage: null, consecutiveFailures: 0 })
          .where(eq(sources.id, "gov-pushinfo"))
          .run();
      }
    } catch (error) {
      let httpsReachable = false;
      try {
        const res = await safeFetchText("https://www.gov.cn/pushinfo/v150203/rss.xml", { timeoutMs: 8000 });
        httpsReachable = res.status === 200 && res.text.includes("<");
      } catch {
        httpsReachable = false;
      }
      sourceConfigUpdate("gov-pushinfo", { enabled: false });
      db.update(sources)
        .set({ status: "idle", lastErrorCode: null, lastErrorMessage: null, consecutiveFailures: 0 })
        .where(eq(sources.id, "gov-pushinfo"))
        .run();
      govStatus = `disabled (${httpsReachable ? "https_only" : error instanceof Error ? error.message : "unreachable"})`;
    }
  } else if (govSource && !govSource.enabled && govSource.status === "failed") {
    db.update(sources)
      .set({ status: "idle", lastErrorCode: null, lastErrorMessage: null, consecutiveFailures: 0 })
      .where(eq(sources.id, "gov-pushinfo"))
      .run();
    govStatus = "reset_idle";
  }

  console.log(JSON.stringify({
    updatedItems,
    updatedRegions,
    updatedEvents,
    clearedPendingLabels,
    stories,
    labels,
    generatedAlerts,
    govStatus,
  }, null, 2));
}

main().catch((error) => {
  console.error("[Insight Radar] clean:db 失败", error);
  process.exit(1);
});
