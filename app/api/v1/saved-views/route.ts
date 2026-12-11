import { z } from "zod";
import { ok, fail, getAdminToken } from "@/lib/api";
import { assertWriteAllowed } from "@/lib/env";
import { createSavedView, listSavedViews } from "@/lib/workflows";

export const dynamic = "force-dynamic";

const scopeSchema = z.string().trim().max(100).optional();
const createSchema = z.object({
  name: z.string().trim().min(1, "视图名称不能为空").max(80),
  scope: z.string().trim().min(1, "视图 scope 不能为空").max(100),
  filtersJson: z.string().max(20000),
});

export async function GET(request: Request) {
  try {
    const scope = scopeSchema.parse(new URL(request.url).searchParams.get("scope") ?? undefined);
    return ok(listSavedViews(scope));
  } catch (error) { return fail(error); }
}

/** 保存视图（写操作，需校验管理令牌）。 */
export async function POST(request: Request) {
  try {
    assertWriteAllowed(getAdminToken(request));
    const input = createSchema.parse(await request.json());
    return ok(createSavedView(input));
  } catch (error) { return fail(error); }
}
