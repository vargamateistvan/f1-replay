import { useMemo } from "react";
import { TIMING_GAP_TREND } from "@/constants";
import { buildGapHistoryChart, type GapHistoryMode } from "./gapHistory";

type Props = Parameters<typeof buildGapHistoryChart>[0] & { mode: GapHistoryMode };

export function GapHistoryChart({ mode, ...props }: Props) {
  const { rows, laps, pits, raceControl, driverNumber, sessionStartMs, cutoffUtcMs } = props;
  const chart = useMemo(() => buildGapHistoryChart({
    rows, laps, pits, raceControl, driverNumber, sessionStartMs, cutoffUtcMs,
  }), [rows, laps, pits, raceControl, driverNumber, sessionStartMs, cutoffUtcMs]);
  const points = chart.series.flat();
  if (points.length === 0) {
    return <p className="px-3 pb-2 font-sans text-small text-muted">No numeric values to chart.</p>;
  }
  const { width, height, left, right, top, bottom, pointRadius, axisLabelGap, minRangeSeconds } = TIMING_GAP_TREND;
  const firstLap = Math.min(...rows.map((row) => row.lap)) - 1;
  const lastLap = Math.max(...rows.map((row) => row.lap));
  const min = Math.min(0, ...points.map((point) => point.seconds));
  const max = Math.max(minRangeSeconds, ...points.map((point) => point.seconds));
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const x = (lap: number) => left + (lap - firstLap) / (lastLap - firstLap) * plotWidth;
  const y = (seconds: number) => top + (seconds - min) / (max - min) * plotHeight;
  const label = mode === "gap" ? "Gap" : "Interval";
  return (
    <figure className="mx-3 mb-2 rounded-sm border border-panel bg-sunken p-2 font-mono font-normal">
      <figcaption className="flex flex-wrap items-center gap-x-3 gap-y-1 text-tiny text-muted">
        <span className="font-bold uppercase tracking-caps text-fg">{label} trend</span>
        <span>Seconds · smaller is higher</span>
        <span className="text-green-fg">Closing</span>
        <span className="text-red-fg">Growing</span>
        {chart.pitMarkers.length > 0 && (
          <span className="inline-flex items-center gap-1 text-blue-fg">
            <span className="h-2 border-l border-dashed border-current" aria-hidden="true" />Pit stop
          </span>
        )}
        {chart.safetyCarPeriods.some((period) => period.label === "SC") && (
          <span className="inline-flex items-center gap-1 text-orange-fg">
            <span className="h-2 w-2 bg-orange/30" aria-hidden="true" />SC
          </span>
        )}
        {chart.safetyCarPeriods.some((period) => period.label === "VSC") && (
          <span className="inline-flex items-center gap-1 text-yellow-fg">
            <span className="h-2 w-2 bg-yellow/30" aria-hidden="true" />VSC
          </span>
        )}
      </figcaption>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${label} trend by lap`} className="block w-full">
        <desc>Completed-lap values in seconds. Green segments mean a closing gap, red means a growing gap, and neutral means unchanged. Lines break at missing values or changed reference cars. Pit markers show reported pit-lane exits. The table below has exact values.</desc>
        {chart.safetyCarPeriods.map((period, index) => (
          <rect
            key={index}
            x={x(period.from)}
            y={top}
            width={x(period.to) - x(period.from)}
            height={plotHeight}
            className={period.label === "SC" ? "fill-orange/15" : "fill-yellow/15"}
          >
            <title>{`${period.label === "SC" ? "Safety car" : "Virtual safety car"} during laps ${Math.floor(period.from) + 1}–${Math.ceil(period.to)}`}</title>
          </rect>
        ))}
        {[min, max].map((value) => (
          <g key={value} className="text-muted">
            <line x1={left} x2={width - right} y1={y(value)} y2={y(value)} stroke="currentColor" className="opacity-20" />
            <text x={left - axisLabelGap} y={y(value)} dominantBaseline="middle" textAnchor="end" fill="currentColor" className="text-caption">
              {value.toFixed(1)}
            </text>
          </g>
        ))}
        {chart.pitMarkers.map((marker, index) => (
          <line
            key={index}
            x1={x(marker.xLap)}
            x2={x(marker.xLap)}
            y1={top}
            y2={height - bottom}
            stroke="currentColor"
            strokeDasharray="3 3"
            className="text-blue-fg"
          >
            <title>{`Pit stop · lap ${marker.lap}`}</title>
          </line>
        ))}
        {chart.series.map((series, index) => (
          <g key={index}>
            {series.map((point, pointIndex) => {
              const previous = series[pointIndex - 1];
              const tone = !previous || point.seconds === previous.seconds
                ? "text-muted"
                : point.seconds < previous.seconds ? "text-green-fg" : "text-red-fg";
              return (
                <g key={point.lap}>
                  {previous && (
                    <line
                      x1={x(previous.lap)}
                      y1={y(previous.seconds)}
                      x2={x(point.lap)}
                      y2={y(point.seconds)}
                      stroke="currentColor"
                      strokeWidth={pointRadius}
                      strokeLinecap="round"
                      className={tone}
                    />
                  )}
                  <circle cx={x(point.lap)} cy={y(point.seconds)} r={pointRadius} fill="currentColor" className={tone}>
                    <title>{`Lap ${point.lap}: ${point.seconds.toFixed(3)} seconds`}</title>
                  </circle>
                </g>
              );
            })}
          </g>
        ))}
        <g className="text-caption text-muted" fill="currentColor">
          <text x={left} y={height - right}>{firstLap === 0 ? "Start" : `Lap ${firstLap}`}</text>
          <text x={width - right} y={height - right} textAnchor="end">Lap {lastLap}</text>
        </g>
      </svg>
    </figure>
  );
}
