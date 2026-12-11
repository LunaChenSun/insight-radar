import { stringify } from "yaml";

/**
 * yaml.stringify 会丢弃所有注释。在线编辑来源时把原文件的顶部说明和
 * 紧邻每个 `- id:` 之前的分组注释按来源 id 归集，写回时重新插入，
 * 避免一次开关操作就把手写说明全部抹掉。数值写法（1.0 → 1）由 YAML 规范化，
 * 语义不变。此函数是纯函数，不读写磁盘，便于单独测试。
 */
export function stringifySourcesPreservingComments(original: string, value: unknown): string {
  const header: string[] = [];
  const commentsBySource = new Map<string, string[]>();
  let pending: string[] = [];
  let inSources = false;
  for (const line of original.split(/\r?\n/)) {
    if (!inSources) {
      if (/^\s*#/.test(line)) header.push(line);
      else if (/^sources\s*:/.test(line)) inSources = true;
      continue;
    }
    const idMatch = line.match(/^\s*-\s*id:\s*["']?([^"'\s]+)/);
    if (idMatch) {
      if (pending.length) commentsBySource.set(idMatch[1], pending);
      pending = [];
    } else if (/^\s*#/.test(line)) {
      pending.push(line.trim());
    } else if (line.trim()) {
      pending = [];
    }
  }
  const output: string[] = [];
  for (const line of stringify(value, { lineWidth: 0 }).split(/\r?\n/)) {
    const idMatch = line.match(/^\s*-\s*id:\s*["']?([^"'\s]+)/);
    if (idMatch) {
      for (const comment of commentsBySource.get(idMatch[1]) ?? []) output.push(`  ${comment}`);
    }
    if (line.trim()) output.push(line);
  }
  return [...header, ...output].join("\n") + "\n";
}
