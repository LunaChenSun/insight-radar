import { ok, fail } from "@/lib/api";
import { filtersFromUrl, getEventList } from "@/lib/queries";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try { return ok(getEventList(filtersFromUrl(request.url))); } catch (error) { return fail(error); }
}
