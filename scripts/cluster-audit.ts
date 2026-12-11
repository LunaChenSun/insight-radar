import "../lib/load-env-auto";
import { eq } from "drizzle-orm";
import { db } from "../lib/db/client";
import { items } from "../lib/db/schema";
import { buildIdf, clusterSimilarity } from "../lib/pipeline/cluster";
import { buildTextFeatures } from "../lib/pipeline/tokenize";

const HOUR = 3_600_000;
const rows = db.select().from(items).where(eq(items.status, "active")).orderBy(items.fetchedAt).all();
const documents = rows.map((item) => ({
  id: item.id,
  title: item.title,
  content: item.contentText,
  publishedAt: item.publishedAt ?? item.fetchedAt,
  keywords: buildTextFeatures(item.title, `${item.summary}\n${item.contentText}`).keywords,
}));
const idf = buildIdf(documents.map((document) => `${document.title}\n${document.content}`));
const thresholds = [0.5, 0.55, 0.6, 0.62, 0.65, 0.68];
const mergeCounts = Object.fromEntries(thresholds.map((threshold) => [threshold, 0]));
const pairs: Array<{ score: number; common: string[]; left: string; right: string }> = [];

for (let leftIndex = 0; leftIndex < documents.length; leftIndex++) {
  for (let rightIndex = leftIndex + 1; rightIndex < documents.length; rightIndex++) {
    const left = documents[leftIndex];
    const right = documents[rightIndex];
    if (Math.abs(left.publishedAt - right.publishedAt) > 72 * HOUR) continue;
    const similarity = clusterSimilarity(left, right, { idf, minScore: 0, minCommonKeywords: 0 });
    if (similarity.commonKeywords.length === 0) continue;
    for (const threshold of thresholds) if (similarity.score >= threshold) mergeCounts[threshold]++;
    if (similarity.score >= 0.42) pairs.push({ score: similarity.score, common: similarity.commonKeywords, left: left.title, right: right.title });
  }
}

pairs.sort((left, right) => right.score - left.score);
console.log(`active items: ${documents.length}`);
console.log("pairs satisfying score + at least 1 common keyword:");
for (const threshold of thresholds) console.log(`  >= ${threshold.toFixed(2)}: ${mergeCounts[threshold]}`);
console.log("\ntop candidate pairs:");
for (const pair of pairs.slice(0, 15)) {
  console.log(`  ${pair.score.toFixed(3)} [${pair.common.slice(0, 4).join(",")}]`);
  console.log(`    A: ${pair.left}`);
  console.log(`    B: ${pair.right}`);
}
