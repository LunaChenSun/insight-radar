import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { sources } from "@/lib/db/schema";
import { ok, fail, getAdminToken } from "@/lib/api";
import { assertWriteAllowed } from "@/lib/env";
import { testSourceConnection } from "@/lib/workflows";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** 来源连接测试（写操作，需校验管理令牌）；来源不存在返回 404，不写数据库。 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertWriteAllowed(getAdminToken(request));
    const { id } = await params;
    if (!db.select({ id: sources.id }).from(sources).where(eq(sources.id, id)).get()) {
      return fail(new Error("来源不存在"), 404);
    }
    return ok(await testSourceConnection(id));
  } catch (error) { return fail(error); }
}
