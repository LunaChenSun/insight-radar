import "../lib/load-env-auto";
import path from "node:path";
import { runMigrations } from "../lib/db/client";
import { syncSourceConfigs, readSourceConfigs } from "../lib/collectors/config";
import { databasePath, isDemo } from "../lib/env";

async function main() {
  runMigrations();
  syncSourceConfigs();
  console.log(`[Insight Radar] 数据库已就绪：${path.resolve(databasePath)}`);
  console.log(`[Insight Radar] 已同步 ${readSourceConfigs().length} 个来源${isDemo ? "（演示模式）" : ""}`);
}

main().catch((error) => {
  console.error("[Insight Radar] 初始化失败", error);
  process.exit(1);
});
