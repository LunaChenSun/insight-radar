import fs from "node:fs";
import path from "node:path";

/**
 * 供独立 CLI 脚本（bootstrap / collect:once / maintenance:once / backup:db 等）加载本地环境文件。
 * 优先级：已有进程环境变量（shell / cross-env）> .env.local > .env。
 * 不引入额外依赖，避免在定时任务（cron / Task Scheduler / systemd）中漏加载敏感配置或代理。
 */
export function parseEnvContent(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const normalized = line.startsWith("export ") ? line.slice(7).trim() : line;
    const separator = normalized.indexOf("=");
    if (separator <= 0) continue;
    const key = normalized.slice(0, separator).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = normalized.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      const quote = value[0];
      value = value.slice(1, -1);
      if (quote === '"') {
        value = value
          .replace(/\\n/g, "\n")
          .replace(/\\r/g, "\r")
          .replace(/\\t/g, "\t")
          .replace(/\\"/g, '"')
          .replace(/\\\\/g, "\\");
      }
    } else {
      const commentIndex = value.search(/\s+#/);
      if (commentIndex >= 0) value = value.slice(0, commentIndex).trim();
    }
    result[key] = value;
  }
  return result;
}

export function loadLocalEnv(cwd = process.cwd(), targetEnv: Record<string, string | undefined> = process.env): string[] {
  const loadedFiles: string[] = [];
  const candidates = [".env.local", ".env"];
  for (const name of candidates) {
    const file = path.resolve(cwd, name);
    if (!fs.existsSync(file)) continue;
    const parsed = parseEnvContent(fs.readFileSync(file, "utf8"));
    for (const [key, value] of Object.entries(parsed)) {
      if (targetEnv[key] === undefined) targetEnv[key] = value;
    }
    loadedFiles.push(file);
  }
  return loadedFiles;
}
