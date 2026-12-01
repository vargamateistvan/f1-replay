import type { Interval, Lap, Position } from "@/api/types";
import type { DriverTimeIndex, DriverTimeSeries } from "@/utils/driverTimeIndex";
import { latestPerDriverAt } from "@/utils/driverTimeIndex";
import { parseIntervalSeconds } from "@/utils/intervals";
import { upperBoundByValue } from "@/utils/sortedTime";
import { completedLapWindows } from "./lapHistory";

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
