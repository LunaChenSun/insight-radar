import { z } from "zod";
import { db } from "@/lib/db/client";
import { alertRules } from "@/lib/db/schema";
import { ok, fail, getAdminToken } from "@/lib/api";
import { getAlertRules } from "@/lib/queries";
import { assertWriteAllowed } from "@/lib/env";
import { now, uid } from "@/lib/utils";
const ruleSchema = z.object({ name: z.string().min(2).max(80), type: z.enum(["heat_spike", "major_negative"]), enabled: z.boolean().default(true), config: z.record(z.number()).default({}), cooldownMinutes: z.number().int().min(5).max(10080).default(60), webhookEnabled: z.boolean().default(false) });
export async function GET() { try { return ok(getAlertRules()); } catch (error) { return fail(error); } }
export async function POST(request: Request) { try { assertWriteAllowed(getAdminToken(request)); const input = ruleSchema.parse(await request.json()); const id = uid(); const timestamp = now(); db.insert(alertRules).values({ id, name: input.name, type: input.type, enabled: input.enabled, configJson: JSON.stringify(input.config), cooldownMinutes: input.cooldownMinutes, webhookEnabled: input.webhookEnabled, createdAt: timestamp, updatedAt: timestamp }).run(); return ok({ id }); } catch (error) { return fail(error); } }
