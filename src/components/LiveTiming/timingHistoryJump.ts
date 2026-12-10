import type { Lap } from "@/api/types";
import { useTimeline } from "@/timeline/clock";
import type { DriverTimeIndex, DriverTimeSeries } from "@/utils/driverTimeIndex";

/** Seek the replay playhead to a session-relative timestamp. */
export function jumpToSessionTime(ms: number) {
  useTimeline.getState().setT(Math.max(0, ms));
}

export function lapStartSessionMsByLap(
  laps: DriverTimeSeries<Lap> | undefined,
  sessionStartMs: number,
): ReadonlyMap<number, number> {
  const map = new Map<number, number>();
  if (!laps) return map;
  for (let i = 0; i < laps.items.length; i++) {
    map.set(laps.items[i]!.lap_number, laps.ms[i]! - sessionStartMs);
  }
  return map;
}

export function lapStartSessionMsForDriver(
  laps: DriverTimeIndex<Lap> | undefined,
  driverNumber: number,
  sessionStartMs: number,
): ReadonlyMap<number, number> {
  return lapStartSessionMsByLap(laps?.get(driverNumber), sessionStartMs);
}