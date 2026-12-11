import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { alerts } from "@/lib/db/schema";
import { ok, fail, getAdminToken } from "@/lib/api";
import { assertWriteAllowed } from "@/lib/env";
import { now } from "@/lib/utils";
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertWriteAllowed(getAdminToken(request));
    const id = (await params).id;
    const existing = db.select().from(alerts).where(eq(alerts.id, id)).get();
    if (!existing) return fail(new Error("预警不存在"), 404);
    if (existing.status === "new") {
      db.update(alerts).set({ status: "acknowledged", acknowledgedAt: now() }).where(and(eq(alerts.id, id), eq(alerts.status, "new"))).run();
    }
    const updated = db.select().from(alerts).where(eq(alerts.id, id)).get();
    return ok({ id, status: updated?.status, acknowledgedAt: updated?.acknowledgedAt });
  } catch (error) { return fail(error); }
}
