import { ok, fail } from "@/lib/api";
import { listAlertReviews } from "@/lib/workflows";

export const dynamic = "force-dynamic";

export async function GET() {
  try { return ok(listAlertReviews()); } catch (error) { return fail(error); }
}
