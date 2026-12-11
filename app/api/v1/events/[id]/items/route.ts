import { ok, fail } from "@/lib/api";
import { getEventDetail } from "@/lib/queries";
import { z } from "zod";
export const dynamic = "force-dynamic";

const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z.string().regex(/^\d+$/).optional(),
});

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const detail = getEventDetail((await params).id);
    if (!detail) return fail(new Error("热点事件不存在"), 404);
    const raw = Object.fromEntries([...new URL(request.url).searchParams.entries()].filter(([, value]) => value !== ""));
    const { limit = 50, cursor } = querySchema.parse(raw);
    const offset = Math.max(0, Number(cursor ?? 0) || 0);
    const allItems = detail.items;
    const items = allItems.slice(offset, offset + limit);
    const total = allItems.length;
    return ok({ items, total, nextCursor: offset + limit < total ? String(offset + limit) : null });
  } catch (error) { return fail(error); }
}
