import "../lib/load-env-auto";
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { databasePath, isDemo } from "../lib/env";

function parseArgs(argv: string[]) {
  let keep = 14;
  let outDir = path.resolve(process.cwd(), "data/backups");
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--keep" && argv[i + 1]) {
      const parsed = Number(argv[i + 1]);
      if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 365) keep = parsed;
      i += 1;
    } else if (arg === "--out" && argv[i + 1]) {
      outDir = path.resolve(process.cwd(), argv[i + 1]);
      i += 1;
    }
  }
  return { keep, outDir };
}

function formatStamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

async function main() {
  if (isDemo) {
    console.error("[Insight Radar] 演示库为临时种子数据，无需备份；请对真实库运行 npm run backup:db。");
    process.exit(1);
  }
  const resolvedSource = path.resolve(databasePath);
  if (!fs.existsSync(resolvedSource)) {
    console.error(`[Insight Radar] 数据库文件不存在：${resolvedSource}`);
    process.exit(1);
  }

  const { keep, outDir } = parseArgs(process.argv.slice(2));
  fs.mkdirSync(outDir, { recursive: true });

  const baseName = path.basename(resolvedSource, path.extname(resolvedSource));
  const backupFile = path.join(outDir, `${baseName}-${formatStamp(new Date())}.db`);

  // 使用 SQLite 在线 backup API，WAL 模式下可在服务持续采集期间安全生成一致性快照。
  const sourceDb = new Database(resolvedSource, { readonly: true, fileMustExist: true });
  try {
    sourceDb.pragma("busy_timeout = 5000");
    await sourceDb.backup(backupFile);
  } finally {
    sourceDb.close();
  }

  const verifyDb = new Database(backupFile, { readonly: true, fileMustExist: true });
  try {
    const check = verifyDb.pragma("quick_check", { simple: true });
    if (check !== "ok") {
      fs.rmSync(backupFile, { force: true });
      throw new Error(`备份完整性校验失败：${String(check)}`);
    }
  } finally {
    verifyDb.close();
  }

  // 按时间倒序保留最近 keep 份快照，自动清理过期备份。
  const prefix = `${baseName}-`;
  const existing = fs
    .readdirSync(outDir)
    .filter((name) => name.startsWith(prefix) && name.endsWith(".db"))
    .sort()
    .reverse();

  let pruned = 0;
  for (const stale of existing.slice(keep)) {
    fs.rmSync(path.join(outDir, stale), { force: true });
    pruned += 1;
  }

  const sizeMb = (fs.statSync(backupFile).size / (1024 * 1024)).toFixed(2);
  console.log(`[Insight Radar] 在线备份成功：${backupFile}（${sizeMb} MB，integrity=ok，保留最近 ${keep} 份，已清理 ${pruned} 份旧备份）`);
}

main().catch((error) => {
  console.error("[Insight Radar] 数据库备份失败", error);
  process.exit(1);
});
