import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { topics } from "@/lib/db/schema";
import { ok, fail, getAdminToken } from "@/lib/api";
import { serializeTopic } from "@/lib/queries";
import { assertWriteAllowed } from "@/lib/env";
import { now } from "@/lib/utils";
import { topicInput } from "@/lib/topic-validation";
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try { assertWriteAllowed(getAdminToken(request)); const id = (await params).id; const input = topicInput.partial().parse(await request.json()); const values: Record<string, unknown> = { updatedAt: now() }; if (input.name !== undefined) values.name = input.name; if (input.description !== undefined) values.description = input.description; if (input.enabled !== undefined) values.enabled = input.enabled; if (input.includeKeywords !== undefined) values.includeKeywordsJson = JSON.stringify(input.includeKeywords); if (input.excludeKeywords !== undefined) values.excludeKeywordsJson = JSON.stringify(input.excludeKeywords); if (input.platforms !== undefined) values.platformsJson = JSON.stringify(input.platforms); if (input.regions !== undefined) values.regionsJson = JSON.stringify(input.regions); db.update(topics).set(values).where(eq(topics.id, id)).run(); const topic = db.select().from(topics).where(eq(topics.id, id)).get(); return topic ? ok(serializeTopic(topic)) : fail(new Error("话题不存在"), 404); } catch (error) { return fail(error); }
}
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try { assertWriteAllowed(getAdminToken(request)); const id = (await params).id; const changes = db.delete(topics).where(eq(topics.id, id)).run().changes; return changes ? ok({ id, deleted: true }) : fail(new Error("话题不存在"), 404); } catch (error) { return fail(error); }
}
