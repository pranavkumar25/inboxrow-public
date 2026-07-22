"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { CHART, ChartTooltip } from "@/components/ui";
import type { SendPoint } from "./SendActivityChart";

/*
 * The dashboard hero: sends per day over the last 14 days. Rounded accent
 * bars over a ghosted full-height track — the visual interest lives in the
 * ghost, not in gradients. Chrome comes from the shared CHART tokens.
 */

function fmtDay(d: string | number) {
  const date = new Date(String(d) + "T00:00:00");
  return date.toLocaleDateString("en-US", { weekday: "narrow" });
}

function fmtFull(d: string | number) {
  const date = new Date(String(d) + "T00:00:00");
  return date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export function SendActivityChartImpl({ data }: { data: SendPoint[] }) {
  // Ghost track: each bar stacks its remainder-to-max behind it at 10%
  // accent — the "how full could this day have been" reference.
  const max = Math.max(...data.map((d) => d.sent), 1);
  const rows = data.map((d) => ({ ...d, rest: max - d.sent }));

  return (
    <div style={{ width: "100%", height: 208 }}>
      <ResponsiveContainer>
        <BarChart data={rows} margin={{ top: 4, right: 0, bottom: 0, left: -4 }}>
          <CartesianGrid {...CHART.grid} />
          <XAxis
            dataKey="date"
            tickFormatter={fmtDay}
            tick={CHART.axis}
            tickLine={false}
            axisLine={false}
            interval={0}
          />
          <YAxis
            allowDecimals={false}
            tick={CHART.axis}
            tickLine={false}
            axisLine={false}
            width={36}
          />
          <Tooltip
            cursor={{ fill: "rgba(16, 16, 20, 0.03)" }}
            content={<ChartTooltip formatLabel={fmtFull} />}
          />
          <Bar
            name="Sent"
            dataKey="sent"
            stackId="day"
            fill={CHART.series.accent}
            radius={[0, 0, 4, 4]}
            barSize={20}
            animationDuration={400}
          />
          <Bar
            dataKey="rest"
            stackId="day"
            fill="rgba(29, 147, 232, 0.10)"
            radius={[4, 4, 0, 0]}
            barSize={20}
            legendType="none"
            tooltipType="none"
            animationDuration={400}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
