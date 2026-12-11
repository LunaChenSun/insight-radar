import { ok, fail } from "@/lib/api";
import { getCollectionRuns } from "@/lib/queries";
export const dynamic = "force-dynamic";
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) { try { return ok(getCollectionRuns((await params).id)); } catch (error) { return fail(error); } }
