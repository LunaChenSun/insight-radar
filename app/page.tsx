"use client";

import { Suspense } from "react";
import { DashboardFallback, OverviewDashboard } from "@/components/dashboard/overview-dashboard";

export default function OverviewPage() {
  return <Suspense fallback={<DashboardFallback />}><OverviewDashboard /></Suspense>;
}
