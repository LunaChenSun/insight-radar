import "../lib/load-env-auto";
import { runMigrations } from "../lib/db/client";
import { generateLabelCases } from "../lib/labels";

runMigrations();
const result = generateLabelCases(300);
console.log(`[Insight Radar] 标注候选生成完成：新增 ${result.generated} 条（事件对 ${result.eventPairs} 条、议题对 ${result.storyPairs} 条），本次尝试写入 ${result.attempted} 条（已存在的候选按幂等规则跳过）。`);
