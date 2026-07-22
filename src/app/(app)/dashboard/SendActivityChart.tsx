"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui";

export type SendPoint = { date: string; sent: number };

/**
 * recharts is heavy; defer it so it never blocks the dashboard's initial
 * render. A shimmer skeleton holds the exact chart height until it's ready.
 */
const Impl = dynamic(
  () => import("./SendActivityChartImpl").then((m) => m.SendActivityChartImpl),
  {
    ssr: false,
    loading: () => <Skeleton className="h-[208px] w-full rounded-lg" />,
  },
);

export function SendActivityChart({ data }: { data: SendPoint[] }) {
  return <Impl data={data} />;
}
