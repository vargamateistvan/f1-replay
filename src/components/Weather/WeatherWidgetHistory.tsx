import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { formatSessionElapsedTime } from "@/components/CommentaryPanels/commentaryList";
import { TooltipCard } from "@/components/TooltipCard/TooltipCard";
import { TOKEN_HEX } from "@/designTokens";
import { WEATHER_WIDGET_SPARKLINE_HEIGHT } from "@/constants";
import {
  nearestWeatherRow,
  type WeatherChartRow,
} from "@/utils/weatherHistory";
import {
  temperatureUnitLabel,
  windSpeedUnitLabel,
  type UnitSystem,
} from "@/utils/units";

const VIEW_W = 200;

type MetricId = "temperature" | "wind" | "humidity" | "rain";

type SeriesKey = "track" | "air" | "wind" | "humidity" | "rain";

type SeriesSpec = {
  key: SeriesKey;
  color: string;
  label: string;
};

function formatWeatherElapsed(ms: number): string {
  const elapsed = formatSessionElapsedTime(ms);
  return elapsed.split(":").length === 2
    ? `00:${elapsed}`
    : elapsed.padStart(8, "0");
}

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

function SparklineHoverTooltip({
  anchorRef,
  visible,
  title,
  text,
}: {
  anchorRef: RefObject<HTMLDivElement | null>;
  visible: boolean;
  title: string;
  text: string;
}) {
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);

  useLayoutEffect(() => {
    if (!visible) {
      setPosition(null);
      return;
    }
    const update = () => {
      const element = anchorRef.current;
      if (!element) {
        setPosition(null);
        return;
      }
      const bounds = element.getBoundingClientRect();
      setPosition({
        x: bounds.left + bounds.width / 2,
        y: bounds.top,
      });
    };
    update();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [anchorRef, visible, title, text]);

  if (!visible || !position || typeof document === "undefined") return null;

  return createPortal(
    <TooltipCard
      title={title}
      text={text}
      className="pointer-events-none fixed z-tooltip max-w-[12rem] -translate-x-1/2 -translate-y-[calc(100%+4px)]"
      style={{ left: position.x, top: position.y }}
    />,
    document.body,
  );
}

function MetricSparkline({
  rows,
  sessionTimeMs,
  height,
  series,
  bands = [],
  yFixed,
  ariaLabel,
  metricId,
  tempUnit,
  windUnit,
}: {
  rows: readonly WeatherChartRow[];
  sessionTimeMs: number;
  height: number;
  series: readonly SeriesSpec[];
  bands?: readonly { x: number; w: number }[];
  yFixed?: readonly [number, number];
  ariaLabel: string;
  metricId: MetricId;
  tempUnit: string;
  windUnit: string;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [hoverRow, setHoverRow] = useState<WeatherChartRow | null>(null);
  const model = useMemo(() => {
    if (rows.length === 0 || (series.length === 0 && bands.length === 0)) return null;
    const endMs = Math.max(1, rows.at(-1)?.ms ?? 1);
    const playheadMs = Math.max(0, Math.min(sessionTimeMs, endMs));
    const keys = series.map((item) => item.key);
    const [yMin, yMax] = series.length > 0
      ? yDomain(rows, keys, yFixed)
      : (yFixed ?? [0, 1]);
    return {
      endMs,
      playheadX: (playheadMs / endMs) * VIEW_W,
      paths: series.map((item) => ({
        ...item,
        d: polylinePath(rows, item.key, endMs, yMin, yMax, height),
      })),
      bands,
    };
  }, [rows, sessionTimeMs, height, series, bands, yFixed]);

  const tooltip = useMemo(() => {
    if (!hoverRow) return null;
    const title = formatWeatherElapsed(hoverRow.ms);
    const text = (() => {
      switch (metricId) {
        case "temperature":
          return `Track ${hoverRow.track.toFixed(1)}°${tempUnit} · Air ${hoverRow.air.toFixed(1)}°${tempUnit}`;
        case "wind":
          return `${hoverRow.wind.toFixed(1)} ${windUnit}`;
        case "humidity":
          return `${hoverRow.humidity}%`;
        case "rain":
          return hoverRow.rain > 0 ? "Wet" : "Dry";
      }
    })();
    return { title, text };
  }, [hoverRow, metricId, tempUnit, windUnit]);

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const element = wrapRef.current;
    if (!element || !model) return;
    const bounds = element.getBoundingClientRect();
    if (bounds.width <= 0) return;
    const fraction = Math.max(
      0,
      Math.min(1, (event.clientX - bounds.left) / bounds.width),
    );
    const row = nearestWeatherRow(rows, fraction * model.endMs);
    if (!row) return;
    setHoverRow((current) => (current?.ms === row.ms ? current : row));
  };

  if (!model) return null;

  const hoverX = hoverRow
    ? (hoverRow.ms / model.endMs) * VIEW_W
    : null;

  return (
    <div
      ref={wrapRef}
      data-testid="weather-sparkline"
      data-metric={metricId}
      className="relative touch-none"
      onPointerMove={onPointerMove}
      onPointerLeave={() => setHoverRow(null)}
      onPointerCancel={() => setHoverRow(null)}
    >
      <SparklineHoverTooltip
        anchorRef={wrapRef}
        visible={tooltip != null}
        title={tooltip?.title ?? ""}
        text={tooltip?.text ?? ""}
      />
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
        {hoverX !== null && (
          <line
            x1={hoverX}
            x2={hoverX}
            y1={0}
            y2={height}
            stroke="rgb(var(--color-muted))"
            strokeWidth={1}
            strokeDasharray="2 2"
            vectorEffect="non-scaling-stroke"
            opacity={0.9}
          />
        )}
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
    </div>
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
          metricId="temperature"
          tempUnit={tempUnit}
          windUnit={windUnit}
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
          metricId="wind"
          tempUnit={tempUnit}
          windUnit={windUnit}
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
          metricId="humidity"
          tempUnit={tempUnit}
          windUnit={windUnit}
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
          series={[{ key: "rain", color: TOKEN_HEX.blue, label: "Wet" }]}
          yFixed={[0, 1]}
          ariaLabel="Wet and dry periods"
          metricId="rain"
          tempUnit={tempUnit}
          windUnit={windUnit}
        />
      </SparklineTile>
    </div>
  );
}