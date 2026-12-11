import { ok, fail } from "@/lib/api";
import { filtersFromUrl, getStats } from "@/lib/queries";
export const dynamic = "force-dynamic";
export async function GET(request: Request) { try { return ok(getStats(filtersFromUrl(request.url)).trend); } catch (error) { return fail(error); } }
