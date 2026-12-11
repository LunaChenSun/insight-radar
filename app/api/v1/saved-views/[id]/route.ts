import { ok, fail, getAdminToken } from "@/lib/api";
import { assertWriteAllowed } from "@/lib/env";
import { deleteSavedView } from "@/lib/workflows";

export const dynamic = "force-dynamic";

/** 删除保存视图（写操作，需校验管理令牌）。 */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertWriteAllowed(getAdminToken(request));
    const { id } = await params;
    if (!deleteSavedView(id)) return fail(new Error("保存视图不存在"), 404);
    return ok({ id, deleted: true });
  } catch (error) { return fail(error); }
}
