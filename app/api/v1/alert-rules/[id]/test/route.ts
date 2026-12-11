import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { alertRules, alerts } from "@/lib/db/schema";
import { ok, fail, getAdminToken } from "@/lib/api";
import { deliverWebhook } from "@/lib/alerts/notify";
import { assertWriteAllowed } from "@/lib/env";
import { now, uid } from "@/lib/utils";
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try { assertWriteAllowed(getAdminToken(request)); const ruleId = (await params).id; if (!db.select({ id: alertRules.id }).from(alertRules).where(eq(alertRules.id, ruleId)).get()) return fail(new Error("预警规则不存在"), 404); const id = uid(); const timestamp = now(); db.insert(alerts).values({ id, ruleId, eventId: null, type: "test", severity: "info", title: "【测试】Insight Radar 预警通知", status: "acknowledged", triggeredAt: timestamp, acknowledgedAt: timestamp, dedupeKey: `test:${id}`, explanationJson: JSON.stringify({ message: "这是一条测试通知，不代表真实舆情预警" }) }).run(); await deliverWebhook(id, true); return ok({ delivered: true }); } catch (error) { return fail(error); }
}
