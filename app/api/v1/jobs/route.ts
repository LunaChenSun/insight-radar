import { ok, fail } from "@/lib/api";
import { getCollectionRuns } from "@/lib/queries";
import { getSchedulerStatus } from "@/lib/jobs/scheduler";
export const dynamic = "force-dynamic";
export async function GET() { try { return ok({ scheduler: getSchedulerStatus(), runs: getCollectionRuns().slice(0, 30) }); } catch (error) { return fail(error); } }
