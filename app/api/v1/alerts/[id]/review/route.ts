import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db/client";
import { alerts } from "@/lib/db/schema";
import { ok, fail, getAdminToken } from "@/lib/api";
import { assertWriteAllowed } from "@/lib/env";
import { saveAlertReview } from "@/lib/workflows";

export const dynamic = "force-dynamic";

const reviewSchema = z.object({
  verdict: z.enum(["confirmed", "false_positive", "need_followup"]),
  conclusion: z.string().trim().max(2000).optional(),
  reviewer: z.string().trim().max(100).optional(),
});

/** 保存一条预警复核结论（写操作，需校验管理令牌）；预警不存在返回 404。 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertWriteAllowed(getAdminToken(request));
    const { id } = await params;
    if (!db.select({ id: alerts.id }).from(alerts).where(eq(alerts.id, id)).get()) {
      return fail(new Error("预警不存在"), 404);
    }
    const input = reviewSchema.parse(await request.json());
    return ok(saveAlertReview(id, input));
  } catch (error) { return fail(error); }
}
