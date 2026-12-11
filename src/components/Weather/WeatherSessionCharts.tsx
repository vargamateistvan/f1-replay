import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatSessionElapsedTime } from "@/components/CommentaryPanels/commentaryList";
import { TRACKER_TOOLBAR_LABEL } from "@/components/RaceChart/trackerTable";
import { TOKEN_HEX } from "@/designTokens";
import {
  temperatureUnitLabel,
  windSpeedUnitLabel,
  type UnitSystem,
} from "@/utils/units";
import type { WeatherChartRow } from "@/utils/weatherHistory";

export type WeatherChartKey = "temperature" | "wind" | "humidity" | "rain";

type WeatherChart = {
  key: WeatherChartKey;
  title: string;
  unit: string;
  series: ReadonlyArray<{
    dataKey: Exclude<keyof WeatherChartRow, "ms">;
    label: string;
    color: string;
  }>;
  domain: [number | "auto", number | "auto"];
  isRain?: boolean;
};

function formatWeatherTime(ms: number): string {
  const elapsed = formatSessionElapsedTime(ms);
  return elapsed.split(":").length === 2
    ? `00:${elapsed}`
    : elapsed.padStart(8, "0");
}

function chartDefinitions(metricSystem: UnitSystem): WeatherChart[] {
  return [
    {
      key: "temperature",
      title: "Temperature",
      unit: `°${temperatureUnitLabel(metricSystem)}`,
      series: [
        { dataKey: "track", label: "Track", color: TOKEN_HEX.orange },
        { dataKey: "air", label: "Air", color: TOKEN_HEX.blue },
      ],
      domain: ["auto", "auto"],
    },
    {
      key: "wind",
      title: "Wind speed",
      unit: windSpeedUnitLabel(metricSystem),
      series: [{ dataKey: "wind", label: "Wind", color: TOKEN_HEX.purple }],
      domain: [0, "auto"],
    },
    {
      key: "humidity",
      title: "Humidity",
      unit: "%",
      series: [{ dataKey: "humidity", label: "Humidity", color: TOKEN_HEX.teal }],
      domain: [0, 100],
    },
    {
      key: "rain",
      title: "Rain",
      unit: "Wet / Dry",
      series: [{ dataKey: "rain", label: "Conditions", color: TOKEN_HEX.blue }],
      domain: [0, 1],
      isRain: true,
    },
  ];
}

type Props = Readonly<{
  rows: readonly WeatherChartRow[];
  sessionTimeMs: number;
  metricSystem: UnitSystem;
  chartHeight: number;
  charts?: readonly WeatherChartKey[];
  columnsClassName?: string;
  syncId?: string;
  compact?: boolean;
}>;

export function WeatherSessionCharts({
  rows,
  sessionTimeMs,
  metricSystem,
  chartHeight,
  charts,
  columnsClassName = "grid grid-cols-1 gap-3 lg:grid-cols-2",
  syncId = "weather-history",
  compact = false,
}: Props) {
  const endMs = Math.max(1, rows.at(-1)?.ms ?? 0);
  const selected = chartDefinitions(metricSystem).filter(
    (chart) => !charts || charts.includes(chart.key),
  );

  if (rows.length === 0 || selected.length === 0) return null;

  return (
    <div className={columnsClassName}>
      {selected.map((chart) => (
        <section
          key={chart.key}
          aria-label={`${chart.title} history`}
          className={`min-w-0 border border-panel bg-track ${compact ? "p-1.5" : "p-3"}`}
        >
          <div className={`flex flex-wrap items-center justify-between gap-1 ${compact ? "mb-1" : "mb-2"}`}>
            <h3 className={`${TRACKER_TOOLBAR_LABEL} ${compact ? "text-micro" : ""}`}>
              {chart.title}{" "}
              <span className="text-muted">({chart.unit})</span>
            </h3>
            <div className={`flex gap-2 ${compact ? "text-micro" : "text-caption"}`}>
              {chart.series.map((series) => (
                <span key={series.dataKey} style={{ color: series.color }}>
                  {series.label}
                </span>
              ))}
            </div>
          </div>
          <ResponsiveContainer width="100%" height={chartHeight}>
            <LineChart
              data={rows as WeatherChartRow[]}
              syncId={syncId}
              margin={compact
                ? { top: 4, right: 4, left: 0, bottom: 0 }
                : { top: 8, right: 12, left: 0, bottom: 4 }}
            >
              <CartesianGrid stroke="rgb(var(--color-panel))" />
              <XAxis
                dataKey="ms"
                type="number"
                domain={[0, endMs]}
                tickFormatter={formatWeatherTime}
                tick={{ fill: "rgb(var(--color-muted))", fontSize: 10 }}
                tickLine={false}
                axisLine={{ stroke: "rgb(var(--color-panel))" }}
              />
              <YAxis
                width={compact ? 36 : 48}
                domain={chart.domain}
                ticks={chart.isRain ? [0, 1] : undefined}
                tickFormatter={(value: number) =>
                  chart.isRain ? (value > 0 ? "Wet" : "Dry") : `${value}`
                }
                tick={{ fill: "rgb(var(--color-muted))", fontSize: 10 }}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                labelFormatter={(value) =>
                  `Session time: ${formatWeatherTime(Number(value))}`
                }
                formatter={(value) =>
                  chart.isRain
                    ? Number(value) > 0
                      ? "Wet"
                      : "Dry"
                    : `${Number(value).toFixed(1)} ${chart.unit}`
                }
                contentStyle={{
                  backgroundColor: "rgb(var(--color-surface))",
                  borderColor: "rgb(var(--color-panel))",
                  color: "rgb(var(--color-muted))",
                  fontSize: 12,
                }}
              />
              <ReferenceLine x={sessionTimeMs} stroke={TOKEN_HEX.f1red} />
              {chart.series.map((series) => (
                <Line
                  key={series.dataKey}
                  dataKey={series.dataKey}
                  name={series.label}
                  stroke={series.color}
                  type={chart.isRain ? "stepAfter" : "linear"}
                  dot={rows.length === 1}
                  isAnimationActive={false}
                  strokeWidth={2}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </section>
      ))}
    </div>
  );
}