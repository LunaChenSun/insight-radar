import { Suspense } from "react";
import { AlertsPage } from "@/components/alerts/alerts-page";
import { LoadingBlock } from "@/components/ui";

export default function Page() {
  return <Suspense fallback={<LoadingBlock label="正在加载预警中心" />}><AlertsPage /></Suspense>;
}
