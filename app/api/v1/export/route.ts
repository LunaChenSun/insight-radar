import { z } from "zod";
import { fail } from "@/lib/api";
import { alertFiltersSchema, filtersFromUrl, getAlertList, getItemList } from "@/lib/queries";
import { filterStories } from "@/lib/story-filter";
import { getStoryClusterList } from "@/lib/stories";

export const dynamic = "force-dynamic";

const typeSchema = z.enum(["items", "alerts", "stories"], {
  errorMap: () => ({ message: "type 参数必须是 items、alerts 或 stories" }),
});

// 单次导出最多翻页次数，避免异常数据导致无界循环（每页 100~200 行）。
const MAX_EXPORT_PAGES = 1000;

function csvTime(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value) ? new Date(value).toISOString() : "";
}

/** CSV 单元格：转义逗号/引号/换行，并对以 = + - @ 开头的字段前置单引号防公式注入。 */
function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function buildCsv(header: string[], rows: unknown[][]): string {
  const lines = [header.join(","), ...rows.map((row) => row.map(csvCell).join(","))];
  return `${lines.join("\r\n")}\r\n`;
}

function csvResponse(csv: string, type: string) {
  // BOM 便于 Excel 正确识别 UTF-8 中文；成功响应为文件下载，错误统一走 fail()。
  return new Response(`\ufeff${csv}`, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${type}-${Date.now()}.csv"`,
      "cache-control": "no-store",
    },
  });
}

const ITEMS_HEADER = [
  "id", "title", "summary", "url", "canonicalUrl", "sourceId", "sourceName",
  "eventId", "eventTitle", "platform", "regionCode", "regionName",
  "publishedAt", "fetchedAt", "sentimentLabel", "sentimentScore",
];

function itemsCsv(url: string): string {
  // from/to/keyword/sentiment/itemSentiment/platform 等筛选参数由 filtersFromUrl 统一解析。
  const filters = filtersFromUrl(url);
  const rows: unknown[][] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_EXPORT_PAGES; page += 1) {
    const result = getItemList({ ...filters, limit: 100, cursor: cursor ?? undefined });
    for (const item of result.items) {
      rows.push([
        item.id, item.title, item.summary, item.url, item.canonicalUrl,
        item.sourceId, item.sourceName, item.eventId, item.eventTitle,
        item.platform, item.regionCode, item.regionName,
        csvTime(item.publishedAt), csvTime(item.fetchedAt),
        item.sentimentLabel, item.sentimentScore,
      ]);
    }
    if (!result.hasMore || !result.nextCursor) break;
    cursor = result.nextCursor;
  }
  return buildCsv(ITEMS_HEADER, rows);
}

const ALERTS_HEADER = [
  "id", "type", "severity", "title", "status", "triggeredAt", "acknowledgedAt",
  "eventId", "eventTitle", "ruleId", "ruleName",
];

function alertsCsv(url: string): string {
  const filters = alertFiltersSchema.parse(Object.fromEntries([...new URL(url).searchParams].filter(([, value]) => value !== "")));
  const rows: unknown[][] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_EXPORT_PAGES; page += 1) {
    const result = getAlertList({ ...filters, limit: 200, cursor: cursor ?? undefined });
    for (const alert of result.items) {
      rows.push([
        alert.id, alert.type, alert.severity, alert.title, alert.status,
        csvTime(alert.triggeredAt), csvTime(alert.acknowledgedAt),
        alert.eventId ?? "", alert.eventTitle ?? "", alert.ruleId ?? "", alert.ruleName ?? "",
      ]);
    }
    if (!result.hasMore || !result.nextCursor) break;
    cursor = result.nextCursor;
  }
  return buildCsv(ALERTS_HEADER, rows);
}

const STORIES_HEADER = [
  "id", "title", "summary", "keywords", "eventCount", "itemCount", "sourceCount",
  "heatScore", "firstSeenAt", "lastSeenAt", "algorithmVersion",
];

function storiesCsv(url: string): string {
  const params = new URL(url).searchParams;
  const stories = filterStories(getStoryClusterList().items, params.get("multiOnly") === "true", params.get("keyword") ?? "");
  const rows = stories.map((story) => [
    story.id, story.title, story.summary, story.keywords.join(" "),
    story.eventCount, story.itemCount, story.sourceCount, story.heatScore,
    csvTime(story.firstSeenAt), csvTime(story.lastSeenAt), story.algorithmVersion,
  ]);
  return buildCsv(STORIES_HEADER, rows);
}

/** 导出白名单字段为带 UTF-8 BOM 的 CSV，支持当前筛选参数。 */
export async function GET(request: Request) {
  try {
    const type = typeSchema.parse(new URL(request.url).searchParams.get("type"));
    const csv = type === "items" ? itemsCsv(request.url)
      : type === "alerts" ? alertsCsv(request.url)
        : storiesCsv(request.url);
    return csvResponse(csv, type);
  } catch (error) { return fail(error); }
}
