import { describe, expect, it } from "vitest";
import { filtersFromUrl } from "@/lib/queries";

describe("组合筛选参数", () => {
  it("解析合法参数并保留时间戳 0", () => {
    const result = filtersFromUrl("http://localhost/api?from=0&to=100&sentiment=negative&minHeat=0&maxHeat=80&sort=latest&limit=30");
    expect(result).toMatchObject({ from: 0, to: 100, sentiment: "negative", minHeat: 0, maxHeat: 80, sort: "latest", limit: 30 });
  });
  it.each([
    "from=100&to=0", "minHeat=90&maxHeat=10", "sort=unknown", "sentiment=bad", "limit=0", "limit=abc", "cursor=-1",
  ])("拒绝非法参数 %s", (query) => {
    expect(() => filtersFromUrl(`http://localhost/api?${query}`)).toThrow();
  });
});
