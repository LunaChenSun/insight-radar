import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { sources } from "@/lib/db/schema";
import { ok, fail, getAdminToken } from "@/lib/api";
import { collectSource } from "@/lib/pipeline/run";
import { assertWriteAllowed } from "@/lib/env";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertWriteAllowed(getAdminToken(request));
    const id = (await params).id;
    if (!db.select({ id: sources.id }).from(sources).where(eq(sources.id, id)).get()) return fail(new Error("数据源不存在"), 404);
    return ok(await collectSource(id, "manual"));
  } catch (error) { return fail(error); }
}
