import type { Interval, Lap, Pit, Position, RaceControl } from "@/api/types";
import type { DriverTimeIndex, DriverTimeSeries } from "@/utils/driverTimeIndex";
import { latestPerDriverAt } from "@/utils/driverTimeIndex";
import { parseIntervalSeconds } from "@/utils/intervals";
import { upperBoundByValue } from "@/utils/sortedTime";
import { completedLapWindows } from "./lapHistory";
import { buildTrackStatusSegments } from "@/timeline/raceControl";

export type GapHistoryMode = "gap" | "interval";

export interface GapHistoryRow {
  lap: number;
  value: number | string | null;
  reference: number | null;
  change: number | null;
}

export function buildGapHistory(
  driverNumber: number,
  mode: GapHistoryMode,
  laps: DriverTimeSeries<Lap> | undefined,
  intervals: DriverTimeSeries<Interval> | undefined,
  positions: DriverTimeIndex<Position>,
  cutoffUtcMs: number,
): GapHistoryRow[] {
  if (!laps || !intervals) return [];
  const rows: GapHistoryRow[] = [];
  for (const { lap, start, end } of completedLapWindows(laps, cutoffUtcMs)) {
    const index = upperBoundByValue(intervals.ms, end, (ms) => ms) - 1;
    const sampleMs = intervals.ms[index];
    const sample = intervals.items[index];
    const valid = sampleMs !== undefined && sampleMs >= start && sample !== undefined;
    const value = valid ? (mode === "gap" ? sample.gap_to_leader : sample.interval) : null;
    const order = valid ? latestPerDriverAt(positions, sampleMs) : new Map<number, Position>();
    const position = order.get(driverNumber)?.position;
    const reference = [...order.values()].find((row) =>
      row.position === (mode === "gap" ? 1 : (position ?? 0) - 1),
    )?.driver_number ?? null;
    const previous = rows.at(-1);
    const seconds = parseIntervalSeconds(value);
    const previousSeconds = parseIntervalSeconds(previous?.value ?? null);
    const comparable = previous?.lap === lap - 1 &&
      reference !== null && reference === previous.reference;
    rows.push({
      lap,
      value,
      reference,
      change: comparable && seconds !== null && previousSeconds !== null
        ? seconds - previousSeconds : null,
    });
  }
  return rows.reverse();
}

export function buildGapHistoryChart({
  rows, laps, pits, raceControl, driverNumber, sessionStartMs, cutoffUtcMs,
}: {
  rows: readonly GapHistoryRow[];
  laps: DriverTimeSeries<Lap> | undefined;
  pits: readonly Pit[];
  raceControl: readonly RaceControl[];
  driverNumber: number;
  sessionStartMs: number;
  cutoffUtcMs: number;
}) {
  const series: { lap: number; seconds: number }[][] = [];
  let previous: GapHistoryRow | undefined;
  for (const row of [...rows].sort((a, b) => a.lap - b.lap)) {
    const seconds = parseIntervalSeconds(row.value);
    if (seconds !== null) {
      if (!previous || previous.lap !== row.lap - 1 ||
        previous.reference !== row.reference || parseIntervalSeconds(previous.value) === null) {
        series.push([]);
      }
      series[series.length - 1]!.push({ lap: row.lap, seconds });
    }
    previous = row;
  }

  const windows = completedLapWindows(laps, cutoffUtcMs)
    .filter((window) => rows.some((row) => row.lap === window.lap));
  const lastEnd = windows.at(-1)?.end;
  const pitMarkers: { lap: number; xLap: number }[] = [];
  const safetyCarPeriods: { from: number; to: number; label: "SC" | "VSC" }[] = [];
  const lapAt = (ms: number, window: (typeof windows)[number]) =>
    window.lap - 1 + (ms - window.start) / (window.end - window.start);
  if (lastEnd !== undefined) {
    for (const pit of pits) {
      if (pit.driver_number !== driverNumber) continue;
      const ms = Date.parse(pit.date);
      const window = windows.find((entry) => ms > entry.start && ms <= entry.end);
      if (window) pitMarkers.push({ lap: window.lap, xLap: lapAt(ms, window) });
    }
    for (const segment of buildTrackStatusSegments(raceControl, sessionStartMs, lastEnd - sessionStartMs)) {
      if (segment.status !== "SAFETY_CAR" && segment.status !== "VIRTUAL_SC") continue;
      const label = segment.status === "SAFETY_CAR" ? "SC" : "VSC";
      for (const window of windows) {
        const from = Math.max(window.start, sessionStartMs + segment.startMs);
        const to = Math.min(window.end, sessionStartMs + segment.endMs);
        if (to <= from) continue;
        const fromLap = lapAt(from, window);
        const toLap = lapAt(to, window);
        const previousPeriod = safetyCarPeriods.at(-1);
        if (previousPeriod?.label === label && previousPeriod.to === fromLap) {
          previousPeriod.to = toLap;
        } else {
          safetyCarPeriods.push({ from: fromLap, to: toLap, label });
        }
      }
    }
  }
  return { series, pitMarkers, safetyCarPeriods };
}
