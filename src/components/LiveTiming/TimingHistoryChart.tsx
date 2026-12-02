import { TIMING_HISTORY_TREND } from "@/constants";
import { formatTimeSeconds } from "@/utils/time";

interface Props {
  label: "Gap" | "Interval" | "Lap time" | "S1" | "S2" | "S3";
  series: readonly (readonly { lap: number; seconds: number }[])[];
  firstLap: number;
  lastLap: number;
  bestLap?: number;
  fastestLaps?: ReadonlySet<number>;
  pitMarkers?: readonly { lap: number; xLap: number }[];
  safetyCarPeriods?: readonly { from: number; to: number; label: "SC" | "VSC" }[];
}

export function TimingHistoryChart({
  label, series, firstLap, lastLap, bestLap, fastestLaps, pitMarkers = [], safetyCarPeriods = [],
}: Props) {
  const points = series.flat();
  const lapTimes = label !== "Gap" && label !== "Interval";
  const timeKind = label === "Lap time" ? "lap" : "sector";
  if (points.length === 0) {
    return (
      <p className="px-3 pb-2 font-sans text-small text-muted">
        {lapTimes ? `No valid ${timeKind} times to chart.` : "No numeric values to chart."}
      </p>
    );
  }
  const {
    width, height, right, top, bottom, pointRadius, bestPointRadius,
    axisLabelGap, axisTickLength, maxLapTicks, timeTickCount, minRangeSeconds, rangePaddingFraction,
  } = TIMING_HISTORY_TREND;
  const left = lapTimes ? TIMING_HISTORY_TREND.lapTimeLeft : TIMING_HISTORY_TREND.left;
  const smallest = Math.min(...points.map((point) => point.seconds));
  const largest = Math.max(...points.map((point) => point.seconds));
  const centre = (smallest + largest) / 2;
  const halfRange = Math.max(minRangeSeconds, largest - smallest) * (1 / 2 + rangePaddingFraction);
  const min = lapTimes ? Math.max(0, centre - halfRange) : Math.min(0, smallest);
  const max = lapTimes ? centre + halfRange : Math.max(minRangeSeconds, largest);
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const x = (lap: number) => left + (firstLap === lastLap
    ? plotWidth / 2 : (lap - firstLap) / (lastLap - firstLap) * plotWidth);
  const y = (seconds: number) => top + (seconds - min) / (max - min) * plotHeight;
  const lapTickCount = Math.min(maxLapTicks, lastLap - firstLap + 1);
  const lapTicks = firstLap === lastLap ? [firstLap] : Array.from(
    { length: lapTickCount },
    (_, index) => firstLap + Math.round(index * (lastLap - firstLap) / (lapTickCount - 1)),
  );
  const timeTicks = Array.from(
    { length: timeTickCount },
    (_, index) => min + index * (max - min) / (timeTickCount - 1),
  );
  return (
    <figure className="mx-3 mb-2 rounded-sm border border-panel bg-sunken p-2 font-mono font-normal">
      <figcaption className="flex flex-wrap items-center gap-x-3 gap-y-1 whitespace-nowrap text-tiny text-muted">
        <span className="font-bold uppercase tracking-caps text-fg">{label} trend</span>
        <span>{lapTimes ? "Faster is higher" : "Seconds · smaller is higher"}</span>
        <span className="text-green-fg">{lapTimes ? "Faster" : "Closing"}</span>
        <span className="text-red-fg">{lapTimes ? "Slower" : "Growing"}</span>
        {bestLap !== undefined && <span className="font-bold text-green-fg">PB</span>}
        {fastestLaps && fastestLaps.size > 0 && <span className="font-bold text-purple-fg">Session fastest</span>}
        {pitMarkers.length > 0 && (
          <span className="inline-flex items-center gap-1 text-blue-fg">
            <span className="h-2 border-l border-dashed border-current" aria-hidden="true" />Pit stop
          </span>
        )}
        {safetyCarPeriods.some((period) => period.label === "SC") && (
          <span className="inline-flex items-center gap-1 text-orange-fg">
            <span className="h-2 w-2 bg-orange/30" aria-hidden="true" />SC
          </span>
        )}
        {safetyCarPeriods.some((period) => period.label === "VSC") && (
          <span className="inline-flex items-center gap-1 text-yellow-fg">
            <span className="h-2 w-2 bg-yellow/30" aria-hidden="true" />VSC
          </span>
        )}
      </figcaption>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${label} trend by lap`} className="block w-full">
        <desc>
          {lapTimes
            ? `Completed valid ${timeKind} times. Green segments mean faster, red means slower, and neutral means unchanged. Purple points mark ${timeKind}s that set the session fastest at the time; the larger point marks the session PB. Deleted, out-lap and untimed entries break the line.`
            : "Completed-lap values in seconds. Green segments mean a closing gap, red means a growing gap, and neutral means unchanged. Lines break at missing values or changed reference cars. Pit markers show reported pit-lane exits."}
          {" "}The horizontal axis shows laps; the vertical axis shows {lapTimes ? "time" : "seconds"}, with smaller values higher. The table below has exact values.
        </desc>
        {safetyCarPeriods.map((period, index) => (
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
        {timeTicks.map((value) => (
          <g key={value} className="text-muted">
            <line x1={left} x2={width - right} y1={y(value)} y2={y(value)} stroke="currentColor" className="opacity-20" />
          </g>
        ))}
        {pitMarkers.map((marker, index) => (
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
        {series.map((run, index) => (
          <g key={index}>
            {run.map((point, pointIndex) => {
              const previous = run[pointIndex - 1];
              const tone = !previous || point.seconds === previous.seconds
                ? "text-muted"
                : point.seconds < previous.seconds ? "text-green-fg" : "text-red-fg";
              const personalBest = point.lap === bestLap;
              const sessionFastest = fastestLaps?.has(point.lap);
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
                  <circle
                    cx={x(point.lap)}
                    cy={y(point.seconds)}
                    r={personalBest ? bestPointRadius : pointRadius}
                    fill="currentColor"
                    className={sessionFastest ? "text-purple-fg" : personalBest ? "text-green-fg" : tone}
                  >
                    <title>{`Lap ${point.lap}: ${lapTimes ? formatTimeSeconds(point.seconds) : `${point.seconds.toFixed(3)} seconds`}${personalBest ? " · PB" : ""}${sessionFastest ? " · Session fastest" : ""}`}</title>
                  </circle>
                </g>
              );
            })}
          </g>
        ))}
        <g role="group" aria-label="Time axis" className="text-caption text-muted" fill="currentColor">
          <line x1={left} x2={left} y1={top} y2={height - bottom} stroke="currentColor" />
          <text x={left} y={top - axisLabelGap} className="text-tiny font-bold">
            {lapTimes ? "Time" : `${label} (s)`}
          </text>
          {timeTicks.map((value) => (
            <g key={value}>
              <line x1={left - axisTickLength} x2={left} y1={y(value)} y2={y(value)} stroke="currentColor" />
              <text x={left - axisTickLength - axisLabelGap} y={y(value)} dominantBaseline="middle" textAnchor="end">
                {lapTimes ? formatTimeSeconds(value) : value.toFixed(1)}
              </text>
            </g>
          ))}
        </g>
        <g role="group" aria-label="Lap axis" className="text-caption text-muted" fill="currentColor">
          <line x1={left} x2={width - right} y1={height - bottom} y2={height - bottom} stroke="currentColor" />
          {lapTicks.map((lap) => (
            <g key={lap}>
              <line x1={x(lap)} x2={x(lap)} y1={height - bottom} y2={height - bottom + axisTickLength} stroke="currentColor" />
              <text
                x={x(lap)}
                y={height - bottom + axisTickLength + axisLabelGap}
                dominantBaseline="hanging"
                textAnchor={firstLap === lastLap ? "middle" : lap === firstLap ? "start" : lap === lastLap ? "end" : "middle"}
              >
                {lap === 0 ? "Start" : `Lap ${lap}`}
              </text>
            </g>
          ))}
          <text x={left + plotWidth / 2} y={height - axisLabelGap} textAnchor="middle" className="text-tiny font-bold">Lap</text>
        </g>
      </svg>
    </figure>
  );
}
