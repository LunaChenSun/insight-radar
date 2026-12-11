import { desc } from "drizzle-orm";
import { topicInput } from "@/lib/topic-validation";
import { db } from "@/lib/db/client";
import { topics } from "@/lib/db/schema";
import { ok, fail, getAdminToken } from "@/lib/api";
import { serializeTopic } from "@/lib/queries";
import { assertWriteAllowed } from "@/lib/env";
import { now, uid } from "@/lib/utils";
export const dynamic = "force-dynamic";
export async function GET() { try { return ok(db.select().from(topics).orderBy(desc(topics.updatedAt)).all().map(serializeTopic)); } catch (error) { return fail(error); } }
export async function POST(request: Request) {
  try { assertWriteAllowed(getAdminToken(request)); const input = topicInput.parse(await request.json()); const id = uid(); const timestamp = now(); db.insert(topics).values({ id, name: input.name, description: input.description, includeKeywordsJson: JSON.stringify(input.includeKeywords), excludeKeywordsJson: JSON.stringify(input.excludeKeywords), platformsJson: JSON.stringify(input.platforms), regionsJson: JSON.stringify(input.regions), enabled: input.enabled, createdAt: timestamp, updatedAt: timestamp }).run(); return ok({ id }); } catch (error) { return fail(error); }
}
