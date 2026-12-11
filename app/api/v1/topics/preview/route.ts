import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { items } from "@/lib/db/schema";
import { ok, fail } from "@/lib/api";
import { evaluateTopicPreviewItem } from "@/lib/pipeline/topic-preview";
import { topicInput } from "@/lib/topic-validation";
export async function POST(request: Request) {
  try {
    const input = topicInput.pick({ includeKeywords: true, excludeKeywords: true, platforms: true, regions: true }).parse(await request.json());
    const candidates = db.select().from(items).where(eq(items.status, "active")).orderBy(desc(items.fetchedAt)).limit(100).all();
    const results = candidates.map((item) => ({
      item: { id: item.id, title: item.title, summary: item.summary, platform: item.platform, publishedAt: item.publishedAt, fetchedAt: item.fetchedAt },
      result: evaluateTopicPreviewItem(item, input),
    }));
    return ok({ matches: results.filter(({ result }) => result.matched).slice(0, 30), excluded: results.filter(({ result }) => !result.matched).slice(0, 10), scanned: candidates.length });
  } catch (error) { return fail(error); }
}
