import { z } from "zod";
import { ok, fail, getAdminToken } from "@/lib/api";
import { assertWriteAllowed } from "@/lib/env";
import { saveLabelDecision } from "@/lib/labels";

export const dynamic = "force-dynamic";

const decisionSchema = z.object({
  label: z.enum(["same", "different", "skip"]),
  note: z.string().trim().max(2000).optional(),
  reviewer: z.string().trim().max(100).optional(),
});

/** 保存一条标注决策（写操作，需校验管理令牌），返回更新后的案例。 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertWriteAllowed(getAdminToken(request));
    const { id } = await params;
    const input = decisionSchema.parse(await request.json());
    const updated = saveLabelDecision(id, input);
    if (!updated) return fail(new Error("标注案例不存在"), 404);
    return ok(updated);
  } catch (error) { return fail(error); }
}
