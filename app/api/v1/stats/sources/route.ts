import { ok, fail } from "@/lib/api";
import { filtersFromUrl, getStats } from "@/lib/queries";
export const dynamic = "force-dynamic";
export async function GET(request: Request) { try { const stats = getStats(filtersFromUrl(request.url)); return ok({ platforms: stats.platforms, sources: stats.sources }); } catch (error) { return fail(error); } }
