"use client";

import { cancellationTerms, useCancellationHours } from "@/lib/orders/useCancellationHours";

export default function CancellationTerms() {
  return <>{cancellationTerms(useCancellationHours())}</>;
}
