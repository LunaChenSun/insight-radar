import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { topics } from "@/lib/db/schema";
import { ok, fail, getAdminToken } from "@/lib/api";
import { reprocessTopic } from "@/lib/pipeline/run";
import { assertWriteAllowed } from "@/lib/env";
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertWriteAllowed(getAdminToken(request));
    const id = (await params).id;
    if (!db.select({ id: topics.id }).from(topics).where(eq(topics.id, id)).get()) return fail(new Error("话题不存在"), 404);
    return ok(reprocessTopic(id));
  } catch (error) { return fail(error); }
}
