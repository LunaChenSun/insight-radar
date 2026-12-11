import "../lib/load-env-auto";
import path from "node:path";
import { runMigrations } from "../lib/db/client";
import { rebuildAllEvents } from "../lib/pipeline/run";
import { rebuildStoryClusters } from "../lib/stories";
import { databasePath, isDemo } from "../lib/env";

if (isDemo) {
  console.error("[Insight Radar] 演示库使用固定种子，不支持重聚类；请对真实数据库执行。");
  process.exit(1);
}

console.warn(`[Insight Radar] 即将重建 ${path.resolve(databasePath)} 中的事件关联、历史指标和关联预警。`);
console.warn("[Insight Radar] 原始条目、话题和历史预警保留；预警会解除旧事件关联，事件 ID 将重建，请先备份数据库。");
runMigrations();
const result = rebuildAllEvents();
console.log(`[Insight Radar] 重聚类完成：处理 ${result.processedItems} 条信息，形成 ${result.eventCount} 个事件，耗时 ${result.durationMs} ms。`);
const stories = rebuildStoryClusters();
console.log(`[Insight Radar] 议题聚合已同步：${stories.clusterCount} 个议题簇，覆盖 ${stories.linkedEventCount} 个事件。`);
