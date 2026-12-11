import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadLocalEnv, parseEnvContent } from "@/lib/load-env";

afterEach(() => { vi.resetModules(); vi.unstubAllEnvs(); });

describe("环境变量解析", () => {
  it.each(["false", "0"])("字符串 %s 不会被解析为 true", async (value) => {
    vi.stubEnv("DEMO_MODE", value);
    vi.stubEnv("COLLECT_ENABLED", value);
    vi.stubEnv("ALERT_SCAN_ENABLED", value);
    vi.stubEnv("LLM_ENABLED", value);
    const { env } = await import("@/lib/env");
    expect(env.DEMO_MODE).toBe(false);
    expect(env.COLLECT_ENABLED).toBe(false);
    expect(env.ALERT_SCAN_ENABLED).toBe(false);
    expect(env.LLM_ENABLED).toBe(false);
  });

  it("支持 true 并拒绝含混字符串", async () => {
    vi.stubEnv("DEMO_MODE", "true");
    expect((await import("@/lib/env")).env.DEMO_MODE).toBe(true);
    vi.resetModules();
    vi.stubEnv("DEMO_MODE", "yes");
    await expect(import("@/lib/env")).rejects.toThrow();
  });

  it("CLI 环境加载器遵循 已有进程变量 > .env.local > .env 优先级", () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "insight-radar-env-"));
    try {
      fs.writeFileSync(path.join(tempDir, ".env"), "A=from-env\nB=from-env\nC=\"quoted # value\"\n", "utf8");
      fs.writeFileSync(path.join(tempDir, ".env.local"), "B=from-local\nD=local-only # inline comment\n", "utf8");
      const target: Record<string, string | undefined> = { A: "from-shell" };
      loadLocalEnv(tempDir, target);
      expect(target.A).toBe("from-shell");
      expect(target.B).toBe("from-local");
      expect(target.C).toBe("quoted # value");
      expect(target.D).toBe("local-only");
      expect(parseEnvContent("export FOO='bar=baz'\n# ignored=1\n")).toEqual({ FOO: "bar=baz" });
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
