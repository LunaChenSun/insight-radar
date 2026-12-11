import { ok, fail } from "@/lib/api";
import { filtersFromUrl, getStats } from "@/lib/queries";
import type { StatsData } from "@/lib/types";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const stats = getStats(filtersFromUrl(request.url));
    // 一次调用聚齐全部统计，sources 沿用 /stats/sources 的 { platforms, sources } 形状，
    // 供前端一次请求替代 trend / sentiment / sources 三个独立请求。
    const data: StatsData = {
      trend: stats.trend,
      sentiment: stats.sentiment,
      sources: { platforms: stats.platforms, sources: stats.sources },
      overview: stats.overview,
      dataStatus: stats.dataStatus,
    };
    return ok(data);
  } catch (error) { return fail(error); }
}
