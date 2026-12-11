import "../lib/load-env-auto";
import { runMaintenance } from "../lib/jobs/scheduler";
import { rebuildStoryClusters } from "../lib/stories";

const maintenance = runMaintenance();
const stories = rebuildStoryClusters();
console.log("[Insight Radar] 单次维护完成：", JSON.stringify(maintenance));
console.log(`[Insight Radar] 议题聚合已同步：${stories.clusterCount} 个议题簇，覆盖 ${stories.linkedEventCount} 个事件。`);
