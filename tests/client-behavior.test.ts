import { describe, expect, it } from "vitest";
import { formatRegionName, fromLocalInput, toLocalInput } from "@/lib/client/format";
import { dashboardFiltersToSearch, parseDashboardFilters } from "@/components/filters/filter-bar";
import { evaluateTopicPreviewItem } from "@/lib/pipeline/topic-preview";

const item = {
  title: "暴雨预警与救援进展",
  summary: "多地发布暴雨预警并组织救援",
  contentText: "暴雨导致积水，救援力量已经抵达。",
  platform: "新闻网站",
  regionCode: "440000",
};

describe("客户端边界处理", () => {
  it("非法时间戳不会让日期输入抛 RangeError", () => {
    expect(toLocalInput(Number.MAX_SAFE_INTEGER)).toBe("");
    expect(() => toLocalInput(Number.MAX_SAFE_INTEGER)).not.toThrow();
  });

  it("时间输入使用固定的业务时区", () => {
    expect(toLocalInput(Date.UTC(2026, 0, 2, 3, 4))).toBe("2026-01-02T11:04");
    expect(fromLocalInput("2026-01-02T11:04")).toBe(Date.UTC(2026, 0, 2, 3, 4));
    expect(fromLocalInput("2026-02-30T12:00")).toBeUndefined();
  });

  it("相对时间范围会把绝对窗口写入 URL 并原样读回", () => {
    const anchor = 1794067200000;
    const filters = parseDashboardFilters("");
    const search = dashboardFiltersToSearch(filters, anchor);
    const params = new URLSearchParams(search);
    expect(params.get("from")).toBe(String(anchor - 24 * 3_600_000));
    expect(params.get("to")).toBe(String(anchor));
    const parsed = parseDashboardFilters(search);
    expect(parsed.from).toBe(anchor - 24 * 3_600_000);
    expect(parsed.to).toBe(anchor);
  });

  it("话题预览与正式匹配共用平台和地域约束", () => {
    const matched = evaluateTopicPreviewItem(item, {
      includeKeywords: ["暴雨"], excludeKeywords: [], platforms: ["新闻网站"], regions: ["440000"],
    });
    expect(matched.matched).toBe(true);

    const excludedPlatform = evaluateTopicPreviewItem(item, {
      includeKeywords: ["暴雨"], excludeKeywords: [], platforms: ["社交媒体"], regions: [],
    });
    expect(excludedPlatform.matched).toBe(false);
    expect(excludedPlatform.explanation.reasons.join(" ")).toContain("平台");

    const excludedRegion = evaluateTopicPreviewItem(item, {
      includeKeywords: ["暴雨"], excludeKeywords: [], platforms: [], regions: ["110000"],
    });
    expect(excludedRegion.matched).toBe(false);
    expect(excludedRegion.explanation.reasons.join(" ")).toContain("地域");
  });

  it("行政区划代码映射为可读中文省市名称", () => {
    expect(formatRegionName("110000")).toBe("北京市");
    expect(formatRegionName("650000")).toBe("新疆维吾尔自治区");
    expect(formatRegionName("440300")).toBe("深圳市");
    expect(formatRegionName("900000")).toBe("国际/海外");
    expect(formatRegionName("unknown")).toBe("未识别");
    expect(formatRegionName("")).toBe("未识别");
  });
});
