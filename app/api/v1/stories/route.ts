import { ok, fail } from "@/lib/api";
import { getStoryClusterList } from "@/lib/stories";

export const dynamic = "force-dynamic";

export async function GET() {
  try { return ok(getStoryClusterList()); } catch (error) { return fail(error); }
}
