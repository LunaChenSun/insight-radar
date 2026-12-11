import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db/client";
import { sources } from "@/lib/db/schema";
import { ok, fail, getAdminToken } from "@/lib/api";
import { assertWriteAllowed, isDemo } from "@/lib/env";
import { sourceConfigUpdate } from "@/lib/workflows";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  enabled: z.boolean().optional(),
  intervalMinutes: z.number().int().min(1).max(10080).optional(),
  publisherGroup: z.string().trim().max(100).optional(),
  category: z.string().trim().max(100).optional(),
  sourceWeight: z.number().min(0.5).max(1.5).optional(),
}).refine((value) => Object.keys(value).length > 0, { message: "没有需要更新的字段" });

/** 更新来源的可管理配置（写操作，需校验管理令牌）；来源不存在返回 404。 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertWriteAllowed(getAdminToken(request));
    if (isDemo) return fail(new Error("演示模式使用固定来源，无法修改采集配置"), 409);
    const { id } = await params;
    if (!db.select({ id: sources.id }).from(sources).where(eq(sources.id, id)).get()) {
      return fail(new Error("来源不存在"), 404);
    }
    const input = patchSchema.parse(await request.json());
    return ok(sourceConfigUpdate(id, input));
  } catch (error) { return fail(error); }
}
