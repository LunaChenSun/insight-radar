import { ok, fail } from "@/lib/api";
import { getFilterMeta } from "@/lib/queries";
export const dynamic = "force-dynamic";
export async function GET() { try { return ok(getFilterMeta()); } catch (error) { return fail(error); } }
