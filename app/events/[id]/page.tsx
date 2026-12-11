"use client";

import { use } from "react";
import { EventDetailView } from "@/components/events/event-detail";

export default function EventDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <EventDetailView key={id} id={id} />;
}
