import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { stringifySourcesPreservingComments } from "@/lib/source-config-write";
import { readSourceConfigs } from "@/lib/collectors/config";

const original = `# 顶部说明：只允许已验证来源。
# 第二行说明：publisherGroup 用于独立信源去重。
sources:
  # ---- 中国新闻网（chinanews）----
  - id: chinanews-scroll
    name: 即时新闻
    enabled: true
    sourceWeight: 1.0
  - id: chinanews-society
    name: 社会
    enabled: true
  # ---- 少数派（sspai）----
  - id: sspai
    name: 少数派
    enabled: false
`;

describe("来源配置写回保留注释", () => {
  it("顶部说明与分组注释按来源 id 归位", () => {
    const value = parse(original);
    value.sources[2].enabled = true;
    const output = stringifySourcesPreservingComments(original, value);

    expect(output).toContain("# 顶部说明：只允许已验证来源。");
    expect(output).toContain("# 第二行说明：publisherGroup 用于独立信源去重。");
    expect(output).toMatch(/# ---- 中国新闻网（chinanews）----\r?\n\s*- id: chinanews-scroll/);
    expect(output).toMatch(/# ---- 少数派（sspai）----\r?\n\s*- id: sspai/);
  });

  it("写回后语义与传入值一致，且不会把注释重复插入", () => {
    const value = parse(original);
    const once = stringifySourcesPreservingComments(original, value);
    const twice = stringifySourcesPreservingComments(once, parse(once));

    expect(parse(once)).toEqual(value);
    expect(parse(twice)).toEqual(value);
    expect(twice.match(/# ---- 少数派（sspai）----/g)).toHaveLength(1);
  });

  it("没有注释的纯配置也能正常写回", () => {
    const plain = "sources:\n  - id: a\n    enabled: true\n";
    const output = stringifySourcesPreservingComments(plain, parse(plain));
    expect(parse(output)).toEqual(parse(plain));
    expect(output).toContain("- id: a");
  });

  it("支持通过 config/sources.local.yaml 合并覆盖基础来源并追加本地新来源", () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "insight-radar-sources-"));
    try {
      const configDir = path.join(tempDir, "config");
      fs.mkdirSync(configDir, { recursive: true });
      fs.writeFileSync(path.join(configDir, "sources.yaml"), `sources:
  - id: base-a
    name: 基础来源A
    adapter: rss
    type: rss
    url: https://example.com/a.xml
    platform: 新闻网站
    enabled: true
    intervalMinutes: 10
`, "utf8");
      fs.writeFileSync(path.join(configDir, "sources.local.yaml"), `sources:
  - id: base-a
    enabled: false
    intervalMinutes: 30
  - id: local-b
    name: 本地补充来源B
    adapter: rss
    type: rss
    url: https://example.com/b.xml
    platform: 行业媒体
    enabled: true
    intervalMinutes: 15
`, "utf8");

      const merged = readSourceConfigs(tempDir);
      expect(merged).toHaveLength(2);
      expect(merged[0]).toMatchObject({ id: "base-a", name: "基础来源A", enabled: false, intervalMinutes: 30 });
      expect(merged[1]).toMatchObject({ id: "local-b", name: "本地补充来源B", enabled: true, intervalMinutes: 15 });
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
