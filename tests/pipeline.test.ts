import { describe, expect, it } from "vitest";
import {
  canonicalizeUrl,
  contentHash,
  detectRegion,
  matchRegion,
  normalizeText,
  sha256,
} from "../lib/pipeline/normalize";
import {
  buildTextFeatures,
  characterNgrams,
  extractKeywords,
  tokenize,
} from "../lib/pipeline/tokenize";
import { evaluateContentFilter, matchKeywords } from "../lib/pipeline/filter";
import {
  compareNearDuplicate,
  hammingDistance,
  simhash64,
  titleSimilarity,
} from "../lib/pipeline/dedupe";
import { analyzeSentiment, type SentimentDictionary } from "../lib/pipeline/sentiment";
import {
  buildIdf,
  clusterSimilarity,
  tfidfCosine,
  titleFeatureSimilarity,
} from "../lib/pipeline/cluster";
import { calculateHeat, detectHeatAnomaly, mad, median } from "../lib/pipeline/heat";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

describe("normalize", () => {
  it("标准化 Unicode、HTML、空白和标点", () => {
    expect(normalizeText("<p>Ａ&amp;Ｂ</p>\u00a0<p>“测试”...</p>")).toBe('A&B "测试"…');
    expect(normalizeText("济可舒#174;与&amp;#174;以及A#8209;B")).toBe("济可舒®与®以及A-B");
  });

  it("URL 去追踪参数和片段，同时保留并排序语义参数", () => {
    const result = canonicalizeUrl(
      "https://Example.COM:443/path?utm_source=feed&id=2&fbclid=abc&id=1&name=杭州#section",
    );
    const url = new URL(result);
    expect(url.origin).toBe("https://example.com");
    expect(url.hash).toBe("");
    expect(url.searchParams.getAll("id")).toEqual(["1", "2"]);
    expect(url.searchParams.get("name")).toBe("杭州");
    expect(url.searchParams.has("utm_source")).toBe(false);
    expect(url.searchParams.has("fbclid")).toBe(false);
  });

  it("sha256 与规范化内容哈希具有确定性", () => {
    expect(sha256("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(contentHash("Ａ", "<p>正文</p>")).toBe(contentHash("A", "正文"));
  });

  it("识别省市并优先返回更具体的城市，未知地域返回 unknown", () => {
    expect(matchRegion("广东省深圳市发布消息")).toMatchObject({ code: "440300", name: "深圳市", level: "city" });
    expect(detectRegion("江苏省常州市举办展会")).toBe("320100");
    expect(detectRegion("内蒙古自治区天气")).toBe("150000");
    expect(detectRegion("美国纽约举行联合发布会")).toBe("900000");
    expect(detectRegion("火星天气")).toBe("unknown");
  });
});

describe("tokenize", () => {
  it("中文分词、停用词和字符 n-gram 可用", () => {
    expect(tokenize("杭州发布了人工智能政策")).not.toContain("了");
    expect(characterNgrams("中 文，abc", 3)).toEqual(["中文a", "文ab", "abc"]);
    expect(characterNgrams("短", 3)).toEqual([]);
  });

  it("提取关键词并分别构建标题和正文特征", () => {
    const features = buildTextFeatures("人工智能政策", "人工智能产业创新发展，人工智能应用落地");
    expect(features.titleTokens).toContain("人工");
    expect(features.contentNgrams.length).toBeGreaterThan(0);
    expect(features.keywords[0]).toBe("人工");
    expect(features.contentTermFrequency["人工"]).toBe(2);
    expect(extractKeywords("杭州 杭州 产业 政策", 2)).toContain("杭州");
  });
});

describe("filter", () => {
  it("返回版本化的广告、导航和过短过滤原因", () => {
    expect(evaluateContentFilter({ title: "限时优惠，点击购买", contentText: "清仓促销活动内容" })).toMatchObject({
      filtered: true,
      reasonCode: "advertising",
      ruleVersion: "1.0.0",
    });
    expect(evaluateContentFilter({ title: "网站地图", contentText: "足够多的正文内容用于避免过短规则干扰判断" }).reasonCode).toBe("navigation");
    expect(evaluateContentFilter({ title: "短", contentText: "" }).reasonCode).toBe("too_short");
    expect(evaluateContentFilter({ title: "杭州发布产业政策", contentText: "政策支持人工智能企业创新发展并完善公共服务体系。" }).filtered).toBe(false);
  });

  it("关键词支持标题权重、包含词和优先排除词", () => {
    const input = { title: "人工智能产业政策", contentText: "芯片创新与应用" };
    expect(matchKeywords(input, { includeKeywords: ["人工智能", "芯片"] })).toMatchObject({
      matched: true,
      score: 3,
      matchedKeywords: ["人工智能", "芯片"],
    });
    const excluded = matchKeywords(input, { includeKeywords: ["人工智能"], excludeKeywords: ["芯片"] });
    expect(excluded.matched).toBe(false);
    expect(excluded.excludedKeywords).toEqual(["芯片"]);
    expect(excluded.explanation.reasons.join("")).toContain("排除词");
  });
});

describe("dedupe", () => {
  it("SimHash64 是确定性的 16 位十六进制字符串", () => {
    const hash = simhash64("杭州发布人工智能产业新政，支持企业创新发展");
    expect(hash).toMatch(/^[\da-f]{16}$/);
    expect(hash).toBe(simhash64("杭州发布人工智能产业新政，支持企业创新发展"));
    expect(simhash64("")).toBe("0000000000000000");
  });

  it("计算 64 位汉明距离和标题相似度", () => {
    expect(hammingDistance("0000000000000000", "ffffffffffffffff")).toBe(64);
    expect(hammingDistance("0000000000000000", "0000000000000001")).toBe(1);
    expect(titleSimilarity("人工智能产业政策", "人工智能产业政策")).toBe(1);
    expect(titleSimilarity("人工智能政策", "新能源汽车政策")).toBeLessThan(0.8);
  });

  it("近重复同时约束 SimHash 和标题相似度", () => {
    const near = compareNearDuplicate(
      { title: "杭州发布人工智能产业新政", simhash64: "0000000000000000" },
      { title: "杭州发布人工智能产业新政！", simhash64: "0000000000000001" },
    );
    expect(near.duplicate).toBe(true);
    const differentTitle = compareNearDuplicate(
      { title: "杭州发布人工智能产业新政", simhash64: "0000000000000000" },
      { title: "深圳新能源汽车充电设施投入使用", simhash64: "0000000000000001" },
    );
    expect(differentTitle.duplicate).toBe(false);
  });
});

describe("sentiment", () => {
  it("识别程度词并输出可解释证据", () => {
    const result = analyzeSentiment("非常成功");
    expect(result.label).toBe("positive");
    expect(result.rawScore).toBeCloseTo(2.25);
    expect(result.evidence[0]).toMatchObject({ term: "成功", degrees: ["非常"], negated: false });
    expect(result.score).toBeLessThanOrEqual(1);
  });

  it("否定词翻转情感，双重否定恢复极性", () => {
    const negated = analyzeSentiment("并不成功");
    expect(negated.label).toBe("negative");
    expect(negated.evidence[0].negations).toEqual(["不"]);
    expect(analyzeSentiment("并非没有成功").rawScore).toBeGreaterThan(0);
    expect(analyzeSentiment("非常不好").label).toBe("negative");
  });

  it("低证据和无证据文本可被明确识别", () => {
    const empty = analyzeSentiment("普通客观描述");
    expect(empty).toMatchObject({ label: "neutral", score: 0, confidence: 0, lowEvidence: true });
    expect(empty.evidence).toEqual([]);
    expect(analyzeSentiment("成功").lowEvidence).toBe(true);
  });

  it("接受调用方提供的完整词典", () => {
    const dictionary: SentimentDictionary = {
      positive: { 亮眼: 2 },
      negative: { 糟糕: -2 },
      negations: ["不"],
      degrees: { 很: 1.2 },
    };
    expect(analyzeSentiment("表现很亮眼", dictionary).label).toBe("positive");
    expect(analyzeSentiment("表现不糟糕", dictionary).label).toBe("positive");
  });
});

describe("cluster", () => {
  const now = Date.UTC(2026, 0, 1);

  it("TF-IDF 余弦和标题特征相似度符合边界", () => {
    const left = "人工智能 产业 政策 创新";
    const right = "人工智能 产业 政策 应用";
    const idf = buildIdf([left, right]);
    expect(tfidfCosine(left, left, idf)).toBeCloseTo(1);
    expect(tfidfCosine(left, "完全 不同 的 内容", idf)).toBe(0);
    expect(titleFeatureSimilarity("相同标题", "相同标题")).toBe(1);
  });

  it("综合 0.55/0.35/0.10 相似度并返回共同关键词解释", () => {
    const result = clusterSimilarity(
      {
        id: "a",
        title: "杭州发布人工智能产业新政",
        content: "杭州 人工智能 产业 新政 支持 创新",
        publishedAt: now,
        keywords: ["杭州", "人工智能", "产业新政"],
      },
      {
        id: "b",
        title: "杭州发布人工智能产业新政策",
        content: "杭州 人工智能 产业 新政 支持 创新 应用",
        publishedAt: now + HOUR,
        keywords: ["杭州", "人工智能", "产业新政"],
      },
    );
    expect(result.weights).toEqual({ title: 0.55, content: 0.35, time: 0.1 });
    expect(result.shouldMerge).toBe(true);
    expect(result.commonKeywords).toEqual(["人工智能", "杭州", "产业新政"].sort());
    expect(result.explanation.join("")).toContain("TF-IDF");
  });

  it("共同关键词约束防止高分标题被过度合并", () => {
    const base = { title: "完全相同的新闻标题", content: "完全相同的新闻正文", publishedAt: now };
    const result = clusterSimilarity(
      { ...base, id: "a", keywords: ["体育"] },
      { ...base, id: "b", keywords: ["财经"] },
    );
    expect(result.score).toBe(1);
    expect(result.shouldMerge).toBe(false);
    expect(result.commonKeywords).toEqual([]);
  });

  it("不同事件和时间衰减不会过度合并", () => {
    const result = clusterSimilarity(
      { id: "a", title: "杭州人工智能产业政策", content: "算法 算力 企业 创新", publishedAt: now },
      { id: "b", title: "深圳新能源汽车充电设施", content: "充电 电池 交通 建设", publishedAt: now + 24 * HOUR },
    );
    expect(result.shouldMerge).toBe(false);
    const timed = clusterSimilarity(
      { id: "a", title: "相同标题", content: "相同正文", publishedAt: now, keywords: ["相同"] },
      { id: "b", title: "相同标题", content: "相同正文", publishedAt: now + 24 * HOUR, keywords: ["相同"] },
    );
    expect(timed.timeScore).toBeCloseTo(0.5);
  });
});

describe("heat", () => {
  const now = Date.UTC(2026, 0, 2);

  it("按 60 分钟、6 小时、24 小时窗口计算分项和 0-100 总分", () => {
    const result = calculateHeat([
      { sourceId: "s1", platform: "web", publishedAt: now - 30 * MINUTE },
      { sourceId: "s2", platform: "app", publishedAt: now - 2 * HOUR },
      { sourceId: "s3", platform: "app", publishedAt: now - 12 * HOUR },
      { sourceId: "s4", platform: "video", publishedAt: now - 48 * HOUR },
    ], now);
    expect(result.itemCount60m).toBe(1);
    expect(result.sourceCount6h).toBe(2);
    expect(result.platformCount24h).toBe(2);
    expect(result.itemCount24h).toBe(3);
    expect(result.score).toBeGreaterThan(0);
    expect(result.score).toBeLessThanOrEqual(100);
    expect(calculateHeat([], now).score).toBe(0);
  });

  it("中位数和 MAD 覆盖偶数、奇数及零偏差", () => {
    expect(median([1, 3, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(mad([1, 2, 3, 100])).toBe(1);
    expect(mad([20, 20, 20, 20, 20])).toBe(0);
    expect(median([])).toBe(0);
  });

  it("基线不足时不误报", () => {
    const result = detectHeatAnomaly(100, [10, 20, 30, 40]);
    expect(result).toMatchObject({ status: "insufficient_baseline", anomalous: false, sampleCount: 4 });
  });

  it("异常同时要求 3 个稳健 sigma 和热度增量 15", () => {
    const baseline = [20, 20, 20, 20, 20];
    expect(detectHeatAnomaly(34, baseline)).toMatchObject({ status: "normal", heatIncrease: 14 });
    expect(detectHeatAnomaly(35, baseline)).toMatchObject({ status: "anomaly", anomalous: true, mad: 0 });
    const varied = [10, 20, 30, 40, 50];
    const atThreshold = detectHeatAnomaly(30 + 3 * 1.4826 * 10, varied);
    expect(atThreshold.anomalous).toBe(false);
    expect(atThreshold.currentHeat).toBeCloseTo(atThreshold.threshold, 10);
  });
});
