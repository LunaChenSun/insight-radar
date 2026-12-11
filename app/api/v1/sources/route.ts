import { ok, fail } from "@/lib/api";
import { getSourceList } from "@/lib/queries";
export const dynamic = "force-dynamic";
export async function GET() { try { return ok(getSourceList()); } catch (error) { return fail(error); } }
