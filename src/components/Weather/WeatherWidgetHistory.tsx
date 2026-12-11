import { useMemo, type ReactNode } from "react";
import { TOKEN_HEX } from "@/designTokens";
import { WEATHER_WIDGET_SPARKLINE_HEIGHT } from "@/constants";
import type { WeatherChartRow } from "@/utils/weatherHistory";
import {
  temperatureUnitLabel,
  windSpeedUnitLabel,
  type UnitSystem,
} from "@/utils/units";

const VIEW_W = 200;

type SeriesKey = "track" | "air" | "wind" | "humidity" | "rain";

type SeriesSpec = {
  key: SeriesKey;
  color: string;
  label: string;
};

function polylinePath(
  rows: readonly WeatherChartRow[],
  key: SeriesKey,
  endMs: number,
  yMin: number,
  yMax: number,
  height: number,
): string {
  const x = (ms: number) => (ms / endMs) * VIEW_W;
  const y = (value: number) =>
    height - ((value - yMin) / (yMax - yMin)) * height;
  return rows
    .map((row, index) => {
      const prefix = index === 0 ? "M" : "L";
      return `${prefix}${x(row.ms).toFixed(2)},${y(row[key]).toFixed(2)}`;
    })
    .join(" ");
}

function rainBands(
  rows: readonly WeatherChartRow[],
  endMs: number,
): { x: number; w: number }[] {
  const bands: { x: number; w: number }[] = [];
  let wetStart: number | null = null;
  for (const row of rows) {
    const x = (row.ms / endMs) * VIEW_W;
    if (row.rain > 0 && wetStart === null) wetStart = x;
    if (row.rain === 0 && wetStart !== null) {
      bands.push({ x: wetStart, w: x - wetStart });
      wetStart = null;
    }
  }
  if (wetStart !== null) {
    bands.push({ x: wetStart, w: VIEW_W - wetStart });
  }
  return bands;
}

function yDomain(
  rows: readonly WeatherChartRow[],
  keys: readonly SeriesKey[],
  fixed?: readonly [number, number],
): readonly [number, number] {
  if (fixed) return fixed;
  const values = rows.flatMap((row) => keys.map((key) => row[key]));
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const span = Math.max(0.5, rawMax - rawMin);
  const pad = span * 0.12;
  const low = keys.includes("wind") ? 0 : rawMin - pad;
  return [low, rawMax + pad];
}

function MetricSparkline({
  rows,
  sessionTimeMs,
  height,
  series,
  bands = [],
  yFixed,
  ariaLabel,
}: {
  rows: readonly WeatherChartRow[];
  sessionTimeMs: number;
  height: number;
  series: readonly SeriesSpec[];
  bands?: readonly { x: number; w: number }[];
  yFixed?: readonly [number, number];
  ariaLabel: string;
}) {
  const model = useMemo(() => {
    if (rows.length === 0 || (series.length === 0 && bands.length === 0)) return null;
    const endMs = Math.max(1, rows.at(-1)?.ms ?? 1);
    const playheadMs = Math.max(0, Math.min(sessionTimeMs, endMs));
    const keys = series.map((item) => item.key);
    const [yMin, yMax] = series.length > 0
      ? yDomain(rows, keys, yFixed)
      : (yFixed ?? [0, 1]);
    return {
      playheadX: (playheadMs / endMs) * VIEW_W,
      paths: series.map((item) => ({
        ...item,
        d: polylinePath(rows, item.key, endMs, yMin, yMax, height),
      })),
      bands,
    };
  }, [rows, sessionTimeMs, height, series, bands, yFixed]);

  if (!model) return null;

  return (
    <svg
      viewBox={`0 0 ${VIEW_W} ${height}`}
      className="w-full"
      role="img"
      aria-label={ariaLabel}
      preserveAspectRatio="none"
    >
      {model.bands.map((band) => (
        <rect
          key={`${band.x}-${band.w}`}
          x={band.x}
          y={0}
          width={Math.max(0.5, band.w)}
          height={height}
          fill={TOKEN_HEX.blue}
          opacity={0.12}
        />
      ))}
      {model.paths.map((path) => (
        <path
          key={path.key}
          fill="none"
          stroke={path.color}
          strokeWidth={path.key === "track" ? 1.6 : 1.4}
          vectorEffect="non-scaling-stroke"
          opacity={path.key === "air" ? 0.85 : 1}
          d={path.d}
        />
      ))}
      <line
        x1={model.playheadX}
        x2={model.playheadX}
        y1={0}
        y2={height}
        stroke={TOKEN_HEX.f1red}
        strokeWidth={1.2}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function SparklineTile({
  title,
  legend,
  children,
}: {
  title: string;
  legend: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-center justify-between gap-1 text-micro uppercase tracking-wider text-muted">
        <span>{title}</span>
        <span className="truncate font-mono normal-case tracking-normal">{legend}</span>
      </div>
      {children}
    </div>
  );
}

type Props = Readonly<{
  rows: readonly WeatherChartRow[];
  sessionTimeMs: number;
  metricSystem: UnitSystem;
}>;

export function WeatherWidgetHistory({ rows, sessionTimeMs, metricSystem }: Props) {
  const tempUnit = temperatureUnitLabel(metricSystem);
  const windUnit = windSpeedUnitLabel(metricSystem);
  const endMs = Math.max(1, rows.at(-1)?.ms ?? 1);
  const wetBands = useMemo(() => rainBands(rows, endMs), [rows, endMs]);

  if (rows.length < 2) return null;

  const height = WEATHER_WIDGET_SPARKLINE_HEIGHT;

  return (
    <div className="grid grid-cols-2 gap-2">
      <SparklineTile
        title="Temperature"
        legend={
          <>
            <span className="text-orange-fg">Track</span>
            {" · "}
            <span className="text-teal-fg">Air</span>
          </>
        }
      >
        <MetricSparkline
          rows={rows}
          sessionTimeMs={sessionTimeMs}
          height={height}
          series={[
            { key: "air", color: TOKEN_HEX.teal, label: "Air" },
            { key: "track", color: TOKEN_HEX.orange, label: "Track" },
          ]}
          bands={wetBands}
          ariaLabel={`Temperature trend in degrees ${tempUnit}`}
        />
      </SparklineTile>
      <SparklineTile
        title="Wind"
        legend={<span className="text-purple-fg">{windUnit}</span>}
      >
        <MetricSparkline
          rows={rows}
          sessionTimeMs={sessionTimeMs}
          height={height}
          series={[{ key: "wind", color: TOKEN_HEX.purple, label: "Wind" }]}
          ariaLabel={`Wind speed trend in ${windUnit}`}
        />
      </SparklineTile>
      <SparklineTile
        title="Humidity"
        legend={<span className="text-teal-fg">%</span>}
      >
        <MetricSparkline
          rows={rows}
          sessionTimeMs={sessionTimeMs}
          height={height}
          series={[{ key: "humidity", color: TOKEN_HEX.teal, label: "Humidity" }]}
          yFixed={[0, 100]}
          ariaLabel="Humidity trend"
        />
      </SparklineTile>
      <SparklineTile
        title="Rain"
        legend={<span className="text-blue-fg">Wet</span>}
      >
        <MetricSparkline
          rows={rows}
          sessionTimeMs={sessionTimeMs}
          height={height}
          series={[
            { key: "rain", color: TOKEN_HEX.blue, label: "Wet" },
          ]}
          yFixed={[0, 1]}
          ariaLabel="Wet and dry periods"
        />
      </SparklineTile>
    </div>
  );
}