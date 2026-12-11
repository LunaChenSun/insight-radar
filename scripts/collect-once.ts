import "../lib/load-env-auto";
import { isDemo } from "../lib/env";
import { collectAllEnabled, refreshAllHeat } from "../lib/pipeline/run";
import { scanAlerts } from "../lib/alerts/detect";
import { rebuildStoryClusters } from "../lib/stories";

if (isDemo) {
  console.error("[Insight Radar] 演示模式禁止真实采集。");
  process.exit(1);
}

const results = await collectAllEnabled("manual");
for (const result of results) {
  if ("error" in result && result.error) {
    console.error(`[失败] ${result.sourceId}: ${result.error}`);
    continue;
  }
  const value = "result" in result ? result.result : undefined;
  if (value) console.log(`[完成] ${result.sourceId}: ${value.fetchedCount} 拉取 / ${value.insertedCount} 入库 / ${value.duplicateCount} 重复 / ${value.filteredCount} 过滤`);
}
refreshAllHeat();
rebuildStoryClusters();
const alertIds = await scanAlerts();
console.log(`[Insight Radar] 单次采集结束，来源 ${results.length} 个，新预警 ${alertIds.length} 条。`);
