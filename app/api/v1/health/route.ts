import { sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { ok, fail } from "@/lib/api";
import { getDataStatus } from "@/lib/queries";
import { getSchedulerStatus } from "@/lib/jobs/scheduler";
export const dynamic = "force-dynamic";
export async function GET() {
  try { db.run(sql`select 1`); return ok({ status: "ok", database: "connected", dataStatus: getDataStatus(), scheduler: getSchedulerStatus(), timestamp: Date.now() }); }
  catch (error) { return fail(error); }
}
