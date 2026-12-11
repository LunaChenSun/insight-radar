import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db/client";
import { alertRules } from "@/lib/db/schema";
import { ok, fail, getAdminToken } from "@/lib/api";
import { assertWriteAllowed } from "@/lib/env";
import { now } from "@/lib/utils";
const patchSchema = z.object({ name: z.string().min(2).max(80).optional(), enabled: z.boolean().optional(), config: z.record(z.number()).optional(), cooldownMinutes: z.number().int().min(5).max(10080).optional(), webhookEnabled: z.boolean().optional() });
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertWriteAllowed(getAdminToken(request));
    const id = (await params).id;
    const input = patchSchema.parse(await request.json());
    if (!db.select({ id: alertRules.id }).from(alertRules).where(eq(alertRules.id, id)).get()) return fail(new Error("预警规则不存在"), 404);
    const values: Record<string, unknown> = { updatedAt: now() };
    if (input.name !== undefined) values.name = input.name;
    if (input.enabled !== undefined) values.enabled = input.enabled;
    if (input.cooldownMinutes !== undefined) values.cooldownMinutes = input.cooldownMinutes;
    if (input.webhookEnabled !== undefined) values.webhookEnabled = input.webhookEnabled;
    if (input.config !== undefined) values.configJson = JSON.stringify(input.config);
    db.update(alertRules).set(values).where(eq(alertRules.id, id)).run();
    return ok({ id, updated: true });
  } catch (error) { return fail(error); }
}
