import { z } from "zod";
import { ok, fail, getAdminToken } from "@/lib/api";
import { assertWriteAllowed } from "@/lib/env";
import { exportLabelsCsv, generateLabelCases, getLabelCases, getLabelEvaluation } from "@/lib/labels";

export const dynamic = "force-dynamic";

const generateSchema = z.object({
  action: z.literal("generate"),
  limit: z.coerce.number().int().min(1).max(1000).optional(),
});

const listSchema = z.object({
  kind: z.string().trim().optional(),
  status: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  pagination: z.literal("keyset").optional(),
  cursor: z.string().regex(/^\d+(?::.+)?$/).optional(),
});

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    // CSV 导出：直接下载全部已标注案例及决策，带 BOM 便于 Excel 正确识别中文。
    if (params.get("format") === "csv") {
      return new Response(`\ufeff${exportLabelsCsv()}`, {
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="labels-${Date.now()}.csv"`,
          "cache-control": "no-store",
        },
      });
    }
    // 评估结果：独立视图，返回阈值评估与 story_pair 分桶统计。
    if (params.get("view") === "evaluation") return ok(getLabelEvaluation());

    const raw = Object.fromEntries([...params.entries()].filter(([, value]) => value !== ""));
    const query = listSchema.parse(raw);
    return ok(getLabelCases(query));
  } catch (error) { return fail(error); }
}

/** action=generate：生成待标注候选（写操作，需校验管理令牌）。 */
export async function POST(request: Request) {
  try {
    assertWriteAllowed(getAdminToken(request));
    const input = generateSchema.parse(await request.json());
    const result = generateLabelCases(input.limit ?? 300);
    return ok(result);
  } catch (error) { return fail(error); }
}
