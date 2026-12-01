import type { Interval, Lap, Position } from "@/api/types";
import type { DriverTimeIndex, DriverTimeSeries } from "@/utils/driverTimeIndex";
import { latestPerDriverAt } from "@/utils/driverTimeIndex";
import { parseIntervalSeconds } from "@/utils/intervals";
import { upperBoundByValue } from "@/utils/sortedTime";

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
  for (let i = 0; i < laps.items.length; i++) {
    const lap = laps.items[i]!;
    const start = laps.ms[i]!;
    const next = laps.items[i + 1];
    const end = lap.lap_duration !== null && lap.lap_duration > 0
      ? start + lap.lap_duration * 1000
      : next?.lap_number === lap.lap_number + 1 ? laps.ms[i + 1] : undefined;
    if (lap.lap_number < 1 || end === undefined || end > cutoffUtcMs) continue;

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
    const comparable = previous?.lap === lap.lap_number - 1 &&
      reference !== null && reference === previous.reference;
    rows.push({
      lap: lap.lap_number,
      value,
      reference,
      change: comparable && seconds !== null && previousSeconds !== null
        ? seconds - previousSeconds : null,
    });
  }
  return rows.reverse();
}
