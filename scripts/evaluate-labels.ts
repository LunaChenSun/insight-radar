import "../lib/load-env-auto";
import { runMigrations } from "../lib/db/client";
import { getLabelEvaluation } from "../lib/labels";

runMigrations();
const evaluation = getLabelEvaluation();
console.log(JSON.stringify(evaluation, null, 2));
if (!evaluation.enough) {
  // 标注数不足时给出明确提示，避免把不可靠的阈值评估结果当成结论。
  console.warn(`\n[标注数不足] ${evaluation.message}`);
  console.warn(`[标注数不足] 请先运行生成脚本并在 /labels 页面完成至少 ${evaluation.minRecommendedLabeled} 条事件对标注（同一事件、不同事件各至少 1 条），再重新评估。`);
} else {
  console.log(`\n推荐相似度阈值：${evaluation.recommendedThreshold?.toFixed(2)}（F1=${evaluation.recommendedF1.toFixed(4)}）`);
}
