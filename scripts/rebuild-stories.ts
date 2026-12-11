import "../lib/load-env-auto";
import { runMigrations } from "../lib/db/client";
import { rebuildStoryClusters } from "../lib/stories";

runMigrations();
const result = rebuildStoryClusters();
console.log(`[Insight Radar] 议题聚合重建完成：处理 ${result.processedEvents} 个近 7 天事件，形成 ${result.clusterCount} 个议题簇（多事件簇 ${result.multiEventClusterCount} 个、单事件簇 ${result.singleEventClusterCount} 个），写入 ${result.linkedEventCount} 条事件关联，耗时 ${result.durationMs} ms。`);
