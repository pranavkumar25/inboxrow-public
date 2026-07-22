"use client";

import * as React from "react";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { CHART, ChartTooltip } from "@/components/ui";

/*
 * Machine output (sends) stays neutral; engagement earns blue, deeper =
 * deeper engagement (opens light → clicks deep). Gained/lost bars pair the
 * accent with the brand's exit red — the same encoding the Row meter uses.
 * All chrome comes from the shared CHART tokens.
 */

const EXIT_RED = "rgb(255, 72, 53)"; // --signal-500, mirrors tokens.css

function fmtDate(d: string | number) {
  const [, m, day] = String(d).split("-");
  return `${m}/${day}`;
}

/** Render nothing on the server; recharts needs a real width to lay out. */
function useMounted() {
  const [m, setM] = React.useState(false);
  React.useEffect(() => setM(true), []);
  return m;
}

export function EngagementChart({
  data,
}: {
  data: { date: string; sent: number; opens: number; clicks: number }[];
}) {
  const mounted = useMounted();
  if (!mounted) return <div className="h-[300px]" />;
  return (
    <div style={{ width: "100%", height: 300 }}>
      <ResponsiveContainer>
        <ComposedChart
          data={data}
          margin={{ top: 8, right: 12, bottom: 0, left: -6 }}
        >
          <CartesianGrid {...CHART.grid} />
          <XAxis
            dataKey="date"
            tickFormatter={fmtDate}
            tick={CHART.axis}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            allowDecimals={false}
            tick={CHART.axis}
            tickLine={false}
            axisLine={false}
            width={38}
          />
          <Tooltip
            cursor={CHART.cursor}
            content={<ChartTooltip formatLabel={fmtDate} />}
          />
          <Legend
            iconType="plainline"
            formatter={(v) => (
              <span style={{ color: "rgba(16,16,20,0.55)", fontSize: 12 }}>
                {v}
              </span>
            )}
          />
          <Area
            name="Sent"
            type="monotone"
            dataKey="sent"
            stroke={CHART.series.neutral}
            strokeWidth={2}
            fill={CHART.series.neutralFill}
            fillOpacity={0.6}
            dot={false}
            activeDot={{ r: 3.5, fill: CHART.series.neutral, strokeWidth: 0 }}
            animationDuration={400}
          />
          <Line
            name="Opens"
            type="monotone"
            dataKey="opens"
            stroke={CHART.series.accentSoft}
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 3.5, fill: CHART.series.accentSoft, strokeWidth: 0 }}
            animationDuration={400}
          />
          <Line
            name="Clicks"
            type="monotone"
            dataKey="clicks"
            stroke={CHART.series.accent}
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4, fill: CHART.series.accent, strokeWidth: 0 }}
            animationDuration={400}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function AudienceGrowthChart({
  data,
}: {
  data: { date: string; gained: number; lost: number }[];
}) {
  const mounted = useMounted();
  if (!mounted) return <div className="h-[260px]" />;
  return (
    <div style={{ width: "100%", height: 260 }}>
      <ResponsiveContainer>
        <BarChart
          data={data}
          margin={{ top: 8, right: 12, bottom: 0, left: -6 }}
          barGap={2}
        >
          <CartesianGrid {...CHART.grid} />
          <XAxis
            dataKey="date"
            tickFormatter={fmtDate}
            tick={CHART.axis}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            allowDecimals={false}
            tick={CHART.axis}
            tickLine={false}
            axisLine={false}
            width={38}
          />
          <Tooltip
            cursor={{ fill: "rgba(16, 16, 20, 0.03)" }}
            content={<ChartTooltip formatLabel={fmtDate} />}
          />
          <Bar
            name="Subscribed"
            dataKey="gained"
            fill={CHART.series.accent}
            radius={[4, 4, 0, 0]}
            maxBarSize={14}
            animationDuration={400}
          />
          <Bar
            name="Unsubscribed"
            dataKey="lost"
            fill={EXIT_RED}
            radius={[4, 4, 0, 0]}
            maxBarSize={14}
            animationDuration={400}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
