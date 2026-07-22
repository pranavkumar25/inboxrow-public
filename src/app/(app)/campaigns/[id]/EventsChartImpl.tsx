"use client";

import {
  Area,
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
import type { ChartPoint } from "./EventsChart";

/*
 * Sends vs. engagement. Machine output (Sent) is a neutral area — the
 * backdrop; only human engagement earns blue, deeper = deeper engagement.
 * Identity is carried by hue + mark form (area vs line) + legend, never
 * color alone. All chrome comes from the shared CHART tokens.
 */

function fmtDate(d: string | number) {
  const [, m, day] = String(d).split("-");
  return `${m}/${day}`;
}

export function EventsChartImpl({ data }: { data: ChartPoint[] }) {
  if (!data.length) {
    return (
      <div className="flex h-[260px] items-center justify-center text-body text-faint">
        No activity yet — events appear here once the campaign starts sending.
      </div>
    );
  }
  return (
    <div style={{ width: "100%", height: 260 }}>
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
            dataKey="SENT"
            stroke={CHART.series.neutral}
            strokeWidth={2}
            fill={CHART.series.neutralFill}
            fillOpacity={0.6}
            dot={false}
            activeDot={{ r: 3.5, fill: CHART.series.neutral, strokeWidth: 0 }}
            animationDuration={400}
          />
          <Line
            name="Opened"
            type="monotone"
            dataKey="OPEN"
            stroke={CHART.series.accentSoft}
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 3.5, fill: CHART.series.accentSoft, strokeWidth: 0 }}
            animationDuration={400}
          />
          <Line
            name="Replied"
            type="monotone"
            dataKey="REPLY"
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
