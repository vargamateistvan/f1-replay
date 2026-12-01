import type { Lap } from "@/api/types";
import type { DriverTimeSeries } from "@/utils/driverTimeIndex";

export function completedLapWindows(
  laps: DriverTimeSeries<Lap> | undefined,
  cutoffUtcMs: number,
) {
  const windows: { lap: number; start: number; end: number }[] = [];
  if (!laps) return windows;
  for (let i = 0; i < laps.items.length; i++) {
    const lap = laps.items[i]!;
    const start = laps.ms[i]!;
    const next = laps.items[i + 1];
    const end = lap.lap_duration !== null && lap.lap_duration > 0
      ? start + lap.lap_duration * 1000
      : next?.lap_number === lap.lap_number + 1 ? laps.ms[i + 1] : undefined;
    if (lap.lap_number < 1 || end === undefined || end > cutoffUtcMs) continue;
    windows.push({ lap: lap.lap_number, start, end });
  }
  return windows;
}
