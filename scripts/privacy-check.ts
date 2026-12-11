import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

interface Finding {
  file: string;
  line?: number;
  rule: string;
  snippet: string;
}

const FORBIDDEN_FILE_PATTERNS: Array<{ pattern: RegExp; rule: string; allow?: RegExp }> = [
  { pattern: /(^|\/)\.env($|\.)/i, allow: /(^|\/)\.env\.example$/i, rule: "禁止提交环境变量文件（仅允许 .env.example）" },
  { pattern: /\.(db|db-wal|db-shm|sqlite|sqlite3)$/i, rule: "禁止提交 SQLite 数据库及 WAL/SHM 运行文件" },
  { pattern: /^config\/sources\.local\.yaml$/i, rule: "禁止提交本地私有信源配置 config/sources.local.yaml" },
  { pattern: /(^|\/)\.workbuddy(\/|$)/i, rule: "禁止提交个人助手目录 .workbuddy" },
  { pattern: /(^|\/)(HANDOFF\.md|DEVELOPMENT_REVIEW_.*\.md)$/i, rule: "禁止提交内部交接或本机复核记录文档" },
  { pattern: /\.(pem|key|p12|pfx|crt)$/i, rule: "禁止提交私钥或证书文件" },
  { pattern: /^data\/(?!\.gitkeep$)/i, rule: "禁止提交 data/ 运行时数据目录内容" },
];

const CONTENT_PATTERNS: Array<{
  pattern: RegExp;
  rule: string;
  skipTests?: boolean;
}> = [
  { pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/, rule: "疑似包含私钥内容" },
  { pattern: /\b(sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16})\b/, rule: "疑似包含硬编码 API Key / Token" },
  { pattern: /https?:\/\/[^/\s:@]+:[^/\s:@]+@[^/\s]+/i, rule: "疑似包含带明文账号密码的 URL", skipTests: true },
  { pattern: /https?:\/\/(hooks\.slack\.com|oapi\.dingtalk\.com|open\.feishu\.cn|qyapi\.weixin\.qq\.com)\/\S+/i, rule: "疑似包含真实 Webhook 地址", skipTests: true },
  { pattern: /(?<![A-Za-z])([A-Za-z]:[\\/](Users|workbuddy文件|Documents and Settings)[\\/]|\/Users\/[A-Za-z0-9._-]+\/)/i, rule: "疑似包含本机个人绝对路径" },
  { pattern: /WorkBuddy\s*内置/i, rule: "疑似包含本机环境私有备注" },
];

const TEXT_EXTENSIONS = new Set([
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".yaml", ".yml",
  ".md", ".txt", ".css", ".html", ".sql", ".sh", ".ps1", ".env", ".example",
]);

function collectCandidateFiles(cwd: string): string[] {
  const hasGit = fs.existsSync(path.join(cwd, ".git"));
  if (hasGit) {
    try {
      const tracked = execFileSync("git", ["ls-files", "-z"], { cwd, encoding: "utf8" });
      const untracked = execFileSync("git", ["ls-files", "--others", "--exclude-standard", "-z"], { cwd, encoding: "utf8" });
      const combined = `${tracked}\0${untracked}`
        .split("\0")
        .map((item) => item.trim().replace(/\\/g, "/"))
        .filter(Boolean);
      return [...new Set(combined)].sort();
    } catch {
      // 回退到目录遍历
    }
  }
  const files: string[] = [];
  const skipDirs = new Set(["node_modules", ".git", ".workbuddy", "data", "test-results", ".playwright-results", "playwright-report", "coverage"]);
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (skipDirs.has(entry.name) || entry.name === ".next" || entry.name.startsWith(".next-")) continue;
        walk(path.join(dir, entry.name));
      } else {
        files.push(path.relative(cwd, path.join(dir, entry.name)).replace(/\\/g, "/"));
      }
    }
  };
  walk(cwd);
  return files.sort();
}

function main() {
  const cwd = process.cwd();
  const candidates = collectCandidateFiles(cwd);
  const findings: Finding[] = [];

  for (const relPath of candidates) {
    for (const check of FORBIDDEN_FILE_PATTERNS) {
      if (check.pattern.test(relPath) && !(check.allow && check.allow.test(relPath))) {
        findings.push({ file: relPath, rule: check.rule, snippet: relPath });
      }
    }

    if (relPath === "package-lock.json" || relPath === "scripts/privacy-check.ts") continue;
    const ext = path.extname(relPath).toLowerCase();
    const baseName = path.basename(relPath).toLowerCase();
    if (!TEXT_EXTENSIONS.has(ext) && !baseName.startsWith(".env") && baseName !== "dockerfile") continue;

    const fullPath = path.join(cwd, relPath);
    if (!fs.existsSync(fullPath)) continue;
    const stat = fs.statSync(fullPath);
    if (stat.size > 1_000_000) continue;

    const isTestFile = relPath.startsWith("tests/");
    const lines = fs.readFileSync(fullPath, "utf8").split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      for (const check of CONTENT_PATTERNS) {
        if (check.skipTests && isTestFile) continue;
        if (check.pattern.test(line)) {
          findings.push({
            file: relPath,
            line: index + 1,
            rule: check.rule,
            snippet: line.trim().slice(0, 120),
          });
        }
      }
    }
  }

  if (findings.length > 0) {
    console.error(`[Privacy Check] 发现 ${findings.length} 项潜在隐私或数据安全风险，已阻止通过：`);
    for (const finding of findings) {
      const loc = finding.line ? `${finding.file}:${finding.line}` : finding.file;
      console.error(`  - [${finding.rule}] ${loc}`);
      console.error(`    ${finding.snippet}`);
    }
    process.exit(1);
  }

  console.log(`[Privacy Check] 通过：已扫描 ${candidates.length} 个待上传文件，未发现敏感信息、运行库或本机路径泄漏。`);
}

main();
