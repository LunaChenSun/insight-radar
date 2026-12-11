import { ok, fail } from "@/lib/api";
import { alertFiltersSchema, getAlertList } from "@/lib/queries";
import { z } from "zod";
export const dynamic = "force-dynamic";

const querySchema = alertFiltersSchema.extend({
  limit: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z.string().regex(/^\d+$/).optional(),
});

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const raw = Object.fromEntries([...params.entries()].filter(([, value]) => value !== ""));
    return ok(getAlertList(querySchema.parse(raw)));
  } catch (error) { return fail(error); }
}
