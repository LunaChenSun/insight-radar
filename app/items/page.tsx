import { Suspense } from "react";
import { ItemsPage } from "@/components/items/items-page";
import { LoadingBlock } from "@/components/ui";

export const metadata = { title: "信息明细 · 观潮" };

export default function Page() {
  return <Suspense fallback={<LoadingBlock label="正在加载信息明细" />}><ItemsPage /></Suspense>;
}
