import { ok, fail } from "@/lib/api";
import { getEventDetail } from "@/lib/queries";
export const dynamic = "force-dynamic";
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  try { const detail = getEventDetail((await params).id); return detail ? ok({ trend: detail.trend }) : fail(new Error("热点事件不存在"), 404); } catch (error) { return fail(error); }
}
