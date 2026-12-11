import path from "node:path";
import { db, runMigrations } from "../lib/db/client";
import { syncSourceConfigs } from "../lib/collectors/config";
import { alertReviews, alerts, annotationCases, annotationDecisions, collectionRuns, eventItems, eventMetricsHourly, events, items, notificationDeliveries, realtimeEvents, savedViews, sentimentResults, sources, storyClusterEvents, storyClusters, topicItems, topics } from "../lib/db/schema";
import { analyzeSentiment } from "../lib/pipeline/sentiment";
import { contentHash } from "../lib/pipeline/normalize";
import { simhash64 } from "../lib/pipeline/dedupe";
import { buildTextFeatures } from "../lib/pipeline/tokenize";
import { calculateHeat } from "../lib/pipeline/heat";
import { matchKeywords } from "../lib/pipeline/filter";
import { rebuildStoryClusters } from "../lib/stories";
import { generateLabelCases } from "../lib/labels";
import { databasePath, isDemo } from "../lib/env";

const normalizedPath = path.resolve(databasePath).replace(/\\/g, "/");
if (!isDemo || !normalizedPath.endsWith("/data/demo.db")) {
  console.error("[Insight Radar] 安全保护：演示种子仅允许 DEMO_MODE=true 且 DATABASE_URL=file:./data/demo.db。");
  process.exit(1);
}

const HOUR = 3_600_000;
const timestamp = Date.now();
const demoSources = [
  { id: "demo-news", name: "演示新闻网", platform: "新闻网站" },
  { id: "demo-social", name: "演示社交媒体", platform: "社交媒体" },
  { id: "demo-forum", name: "演示论坛", platform: "论坛" },
] as const;

type DemoItem = {
  sourceId: typeof demoSources[number]["id"];
  title: string;
  summary: string;
  content: string;
  minutesAgo: number;
  region: string;
};

type DemoEvent = {
  id: string;
  title: string;
  keywords: string[];
  items: DemoItem[];
};

const eventSpecs: DemoEvent[] = [
  {
    id: "demo-event-storm",
    title: "【演示】多地发布暴雨红色预警，救援力量持续增援",
    keywords: ["暴雨", "红色预警", "应急救援", "公共安全"],
    items: [
      { sourceId: "demo-news", title: "【演示】南方多地升级暴雨预警，重点区域启动应急响应", summary: "多地加强山洪、内涝和地质灾害风险排查，救援力量前置部署。", content: "暴雨导致部分路段积水严重，局部地区出现受灾和人员被困风险。应急部门发布严重警告，救援队伍正在转移群众并排查隐患。", minutesAgo: 210, region: "440000" },
      { sourceId: "demo-social", title: "【演示】网友关注暴雨救援进展，多地互助信息持续更新", summary: "社交平台集中讨论积水路段、临时安置点和救援电话。", content: "用户担忧持续降雨造成的事故和伤亡风险，部分不实信息引发争议。官方账号持续发布安全提示和经核实的救援信息。", minutesAgo: 125, region: "420000" },
      { sourceId: "demo-forum", title: "【演示】城市内涝应对讨论：交通管控与社区排查同步进行", summary: "论坛汇总各地交通管制、地下空间封闭和社区志愿排查情况。", content: "多个社区报告严重积水和出行困难，居民对老旧城区排水问题表示不满。志愿者协助救援并整理求助信息。", minutesAgo: 78, region: "330100" },
      { sourceId: "demo-news", title: "【演示】增援力量抵达受灾地区，转移安置工作有序开展", summary: "新增救援队伍携带排水和救生设备抵达，临时安置点启用。", content: "尽管灾情仍然严重，被困人员陆续获救，安置点提供食品、饮水和医疗服务。相关部门提醒公众避免前往危险区域。", minutesAgo: 42, region: "430000" },
      { sourceId: "demo-social", title: "【演示】暴雨预警话题热度快速上升，权威避险指南获转发", summary: "气象和应急账号发布避险清单，提醒减少不必要出行。", content: "暴雨和洪水风险引发广泛关注，网友担忧次生灾害。权威媒体发布救援进展和安全指南，帮助公众辨别信息。", minutesAgo: 18, region: "440300" },
    ],
  },
  {
    id: "demo-event-battery",
    title: "【演示】国产新能源汽车续航技术取得新突破",
    keywords: ["新能源汽车", "电池技术", "续航", "产业创新"],
    items: [
      { sourceId: "demo-news", title: "【演示】新一代动力电池发布，能量密度与快充性能同步提升", summary: "企业公布新一代电池测试结果，量产车型预计明年搭载。", content: "新技术实现续航提升和充电优化，在低温环境下表现更加稳定。业内人士认为此次突破有助于改善用户体验并推动产业创新。", minutesAgo: 1900, region: "310000" },
      { sourceId: "demo-social", title: "【演示】新能源汽车新电池引发讨论，用户关注实际续航表现", summary: "不少网友期待新技术落地，也有人建议关注第三方实测。", content: "多数用户对技术突破表示欢迎，认为续航改善和充电便利是积极进展，同时期待公开更多安全与可靠性数据。", minutesAgo: 1020, region: "110000" },
      { sourceId: "demo-forum", title: "【演示】从技术参数到量产成本：新电池商业化前景分析", summary: "行业讨论聚焦量产良率、供应链和整车适配。", content: "分析认为新技术具有领先优势和良好应用前景，但量产仍需解决成本问题。多家供应商正在推进合作与验证。", minutesAgo: 540, region: "320500" },
      { sourceId: "demo-news", title: "【演示】产业链协同加快，新电池中试线运行稳定", summary: "上下游企业推进材料、设备和整车联合测试。", content: "中试线运行稳定，关键指标达到预期，技术可靠性和生产良率持续提升。项目团队表示将稳步推进规模化应用。", minutesAgo: 170, region: "340100" },
    ],
  },
  {
    id: "demo-event-transit",
    title: "【演示】城市公共交通票价调整方案公开征求意见",
    keywords: ["公共交通", "票价调整", "征求意见", "城市治理"],
    items: [
      { sourceId: "demo-news", title: "【演示】公共交通票价调整方案公示，意见征集为期两周", summary: "方案涉及公交与地铁联程优惠，公众可通过多种渠道反馈。", content: "有关部门公布票价调整方案并说明成本变化，征求意见期间将收集乘客、专家和运营单位建议，后续公布采纳情况。", minutesAgo: 780, region: "510100" },
      { sourceId: "demo-social", title: "【演示】市民讨论公交票价调整，通勤优惠成为关注重点", summary: "讨论集中在联程优惠、低收入群体保障和高峰服务。", content: "部分市民担忧通勤成本增加，也有观点认为优化优惠有助于提升服务。大家普遍建议方案进一步公开成本依据。", minutesAgo: 390, region: "510100" },
      { sourceId: "demo-forum", title: "【演示】如何评价公共交通票价调整？网友整理方案要点", summary: "论坛帖子对比现行方案与公示方案，整理问答和反馈入口。", content: "帖子客观列出票价变化、优惠范围和实施时间，网友对调整存在不同意见，讨论重点包括服务质量和特殊群体保障。", minutesAgo: 150, region: "510100" },
    ],
  },
  {
    id: "demo-event-travel",
    title: "【演示】秋季文旅消费热度持续攀升",
    keywords: ["秋季旅游", "文旅消费", "乡村民宿", "消费增长"],
    items: [
      { sourceId: "demo-news", title: "【演示】赏秋线路预订增长，多地推出文旅融合活动", summary: "文化展演、非遗体验和乡村线路受到游客欢迎。", content: "秋季文旅市场持续升温，景区预订量和民宿入住率明显增长。多地通过文化活动和便利服务提升游客体验。", minutesAgo: 4300, region: "530000" },
      { sourceId: "demo-social", title: "【演示】年轻人分享小城赏秋攻略，县域旅游受到欢迎", summary: "短途、小众和高性价比目的地成为分享热点。", content: "不少网友推荐小城和乡村旅游，认为景色好、体验舒适。特色餐饮和非遗内容获得大量点赞，带动当地消费。", minutesAgo: 2900, region: "330300" },
      { sourceId: "demo-forum", title: "【演示】民宿主分享秋季经营变化：周末家庭客群增加", summary: "经营者关注服务质量、预约管理和淡季产品储备。", content: "多家民宿表示秋季订单增长，家庭游客明显增加。经营者通过优化服务和推出本地体验活动提高满意度。", minutesAgo: 1500, region: "350200" },
    ],
  },
];

runMigrations();
syncSourceConfigs();

db.transaction(() => {
  db.delete(notificationDeliveries).run();
  db.delete(annotationDecisions).run();
  db.delete(annotationCases).run();
  db.delete(alertReviews).run();
  db.delete(savedViews).run();
  db.delete(storyClusterEvents).run();
  db.delete(storyClusters).run();
  db.delete(alerts).run();
  db.delete(topicItems).run();
  db.delete(topics).run();
  db.delete(eventMetricsHourly).run();
  db.delete(eventItems).run();
  db.delete(events).run();
  db.delete(sentimentResults).run();
  db.delete(items).run();
  db.delete(collectionRuns).run();
  db.delete(realtimeEvents).run();
  db.delete(sources).run();

  for (const source of demoSources) {
    db.insert(sources).values({
      id: source.id, name: source.name, adapterKey: "demo", type: "demo", platform: source.platform,
      baseUrl: "https://example.com", regionCode: "unknown", enabled: true,
      configJson: JSON.stringify({ id: source.id, name: source.name, adapter: "demo", type: "demo", url: "https://example.com", platform: source.platform, enabled: false }),
      status: "healthy", lastStartedAt: timestamp - 10 * 60_000, lastSuccessAt: timestamp - 9 * 60_000,
      lastItemAt: timestamp - 18 * 60_000, consecutiveFailures: 0, createdAt: timestamp - 90 * 24 * HOUR, updatedAt: timestamp,
    }).run();
    db.insert(collectionRuns).values({
      id: `demo-run-${source.id}`, sourceId: source.id, triggerType: "demo", startedAt: timestamp - 10 * 60_000,
      finishedAt: timestamp - 9 * 60_000, status: "success", fetchedCount: source.id === "demo-news" ? 6 : 5,
      insertedCount: source.id === "demo-news" ? 6 : 5, duplicateCount: 0, filteredCount: 0, durationMs: 820,
    }).run();
  }

  const topicSpecs = [
    { id: "demo-topic-safety", name: "极端天气与公共安全", description: "监测暴雨、预警、救援与公共安全信息", include: ["暴雨", "预警", "救援"], exclude: ["广告"] },
    { id: "demo-topic-tech", name: "科技与产业创新", description: "跟踪新能源、电池技术与产业创新动态", include: ["新能源", "电池", "创新"], exclude: ["推广"] },
  ];
  for (const topic of topicSpecs) {
    db.insert(topics).values({
      id: topic.id, name: topic.name, description: topic.description,
      includeKeywordsJson: JSON.stringify(topic.include), excludeKeywordsJson: JSON.stringify(topic.exclude),
      platformsJson: "[]", regionsJson: "[]", enabled: true,
      createdAt: timestamp - 30 * 24 * HOUR, updatedAt: timestamp,
    }).run();
  }

  for (const [eventIndex, spec] of eventSpecs.entries()) {
    const sortedItems = [...spec.items].sort((a, b) => b.minutesAgo - a.minutesAgo);
    const insertedItems: Array<typeof items.$inferSelect> = [];
    for (const [itemIndex, raw] of sortedItems.entries()) {
      const publishedAt = timestamp - raw.minutesAgo * 60_000;
      const source = demoSources.find((candidate) => candidate.id === raw.sourceId)!;
      const id = `${spec.id}-item-${itemIndex + 1}`;
      const url = `https://example.com/demo/${spec.id}/${itemIndex + 1}`;
      const sentiment = analyzeSentiment(`${raw.title}\n${raw.summary}\n${raw.content}`);
      const row: typeof items.$inferSelect = {
        id, sourceId: raw.sourceId, externalId: id, url, canonicalUrl: url, title: raw.title,
        summary: raw.summary, contentText: raw.content, author: source.name, language: "zh-CN",
        publishedAt, fetchedAt: Math.min(timestamp, publishedAt + 4 * 60_000), updatedAt: Math.min(timestamp, publishedAt + 4 * 60_000),
        timeBasis: "published", platform: source.platform, regionCode: raw.region,
        contentHash: contentHash(raw.title, raw.content), simhash64: simhash64(`${raw.title}\n${raw.content}`),
        status: "active", filterReasonJson: null, duplicateOfId: null,
        sourceMetadataJson: JSON.stringify({ demo: true }), isDemo: true,
      };
      db.insert(items).values(row).run();
      db.insert(sentimentResults).values({
        itemId: id, label: sentiment.label, score: sentiment.score, confidence: sentiment.confidence,
        algorithmVersion: sentiment.algorithmVersion, evidenceJson: JSON.stringify(sentiment.evidence),
      }).run();
      insertedItems.push(row);

      for (const topic of topicSpecs) {
        const match = matchKeywords(row, { includeKeywords: topic.include, excludeKeywords: topic.exclude });
        if (match.matched) db.insert(topicItems).values({
          topicId: topic.id, itemId: id, matchScore: match.score,
          matchedKeywordsJson: JSON.stringify(match.matchedKeywords), matchExplanationJson: JSON.stringify(match.explanation), ruleVersion: "demo-1",
        }).run();
      }
    }

    const sentiments = insertedItems.map((item) => analyzeSentiment(`${item.title}\n${item.summary}\n${item.contentText}`));
    const counts = {
      positive: sentiments.filter((result) => result.label === "positive").length,
      neutral: sentiments.filter((result) => result.label === "neutral").length,
      negative: sentiments.filter((result) => result.label === "negative").length,
    };
    const sentimentScore = sentiments.reduce((sum, result) => sum + result.score, 0) / sentiments.length;
    const heat = calculateHeat(insertedItems.map((item) => ({ sourceId: item.sourceId, platform: item.platform, publishedAt: item.publishedAt, fetchedAt: item.fetchedAt })), timestamp);
    const times = insertedItems.map((item) => item.publishedAt!);
    const representative = insertedItems[0];
    db.insert(events).values({
      id: spec.id, representativeItemId: representative.id, title: spec.title, summary: representative.summary,
      keywordsJson: JSON.stringify(spec.keywords), firstSeenAt: Math.min(...times), lastSeenAt: Math.max(...times),
      itemCount: insertedItems.length, sourceCount: new Set(insertedItems.map((item) => item.sourceId)).size,
      platformCount: new Set(insertedItems.map((item) => item.platform)).size,
      heatScore: Math.min(96, heat.score + (eventIndex === 0 ? 24 : 8)), sentimentScore,
      sentimentLabel: sentimentScore > 0.1 ? "positive" : sentimentScore < -0.1 ? "negative" : "neutral",
      positiveCount: counts.positive, neutralCount: counts.neutral, negativeCount: counts.negative,
      heatExplanationJson: JSON.stringify(heat), clusterVersion: "demo-1", createdAt: Math.min(...times), updatedAt: timestamp,
    }).run();
    for (const [index, item] of insertedItems.entries()) db.insert(eventItems).values({
      eventId: spec.id, itemId: item.id, similarity: Math.max(0.72, 1 - index * 0.04), isRepresentative: index === 0,
      clusterExplanationJson: JSON.stringify({ reason: index === 0 ? "演示事件代表条目" : "共同关键词与正文语义相似", commonKeywords: spec.keywords.slice(0, 2), score: Math.max(0.72, 1 - index * 0.04) }),
    }).run();

    for (let offset = 47; offset >= 0; offset--) {
      const activity = Math.max(0, Math.round((insertedItems.length / 16) * (1 + Math.sin((47 - offset) / 4 + eventIndex)) + (offset < 3 && eventIndex === 0 ? 2 : 0)));
      db.insert(eventMetricsHourly).values({
        eventId: spec.id, bucketStart: Math.floor(timestamp / HOUR) * HOUR - offset * HOUR,
        itemCount: activity, sourceCount: Math.min(insertedItems.length, Math.max(1, activity)),
        positiveCount: Math.round(activity * counts.positive / insertedItems.length),
        neutralCount: Math.round(activity * counts.neutral / insertedItems.length),
        negativeCount: Math.round(activity * counts.negative / insertedItems.length),
        heatScore: Math.max(0, Math.min(100, heat.score + 12 - offset * 0.45 + Math.sin(offset / 3) * 4)),
        dataComplete: true,
      }).run();
    }
  }

  db.insert(alerts).values([
    { id: "demo-alert-negative", ruleId: "major-negative-default", eventId: "demo-event-storm", type: "major_negative", severity: "critical", title: "重大负面舆情｜【演示】多地发布暴雨红色预警", status: "new", triggeredAt: timestamp - 16 * 60_000, acknowledgedAt: null, dedupeKey: "demo-alert-negative", explanationJson: JSON.stringify({ message: "近 60 分钟负面信息集中出现，涉及多个独立来源，热度快速上升。", negativeItems: 3, totalItems: 4, negativeRatio: 0.75, sourceCount: 3, heatScore: 88, evidenceItems: 3, thresholds: { minItems: 3, minRatio: 0.6, minSources: 2, minHeat: 40 } }) },
    { id: "demo-alert-heat", ruleId: "heat-spike-default", eventId: "demo-event-battery", type: "heat_spike", severity: "high", title: "热度异常上升｜【演示】国产新能源汽车续航技术取得新突破", status: "acknowledged", triggeredAt: timestamp - 165 * 60_000, acknowledgedAt: timestamp - 150 * 60_000, dedupeKey: "demo-alert-heat", explanationJson: JSON.stringify({ message: "技术突破相关讨论热度高于近 24 小时稳健基线。", currentItems: 8, baselineMedian: 2, threshold: 5, currentHeat: 76, previousHeat: 51, heatIncrease: 25, sampleCount: 24 }) },
  ]).run();
  db.insert(realtimeEvents).values({ eventType: "demo.seeded", payloadJson: JSON.stringify({ message: "演示数据已就绪" }), createdAt: timestamp }).run();
});

const stories = rebuildStoryClusters();
const labels = generateLabelCases(30);
const summary = {
  sources: db.select().from(sources).all().length,
  items: db.select().from(items).all().length,
  events: db.select().from(events).all().length,
  alerts: db.select().from(alerts).all().length,
};
console.log(`[Insight Radar] 演示数据已就绪：${summary.sources} 个来源、${summary.items} 条信息、${summary.events} 个事件、${stories.clusterCount} 个议题、${labels.generated} 个待标注样本、${summary.alerts} 条预警。`);
console.log(`[Insight Radar] 数据库：${normalizedPath}（与真实数据完全隔离）`);
