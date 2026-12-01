import type { Lap, Stint } from "@/api/types";
import type { DriverTimeSeries } from "@/utils/driverTimeIndex";
import { lapKey } from "@/utils/lapDeletions";
import { tyreForLap } from "@/utils/lapContext";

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

export function buildDriverLapHistory({
  driverNumber, laps, stints, deletedLaps, cutoffUtcMs, lapStartCutoffMs,
}: {
  driverNumber: number;
  laps: DriverTimeSeries<Lap> | undefined;
  stints: readonly Stint[];
  deletedLaps: ReadonlySet<string>;
  cutoffUtcMs: number;
  lapStartCutoffMs: number;
}) {
  const completed = new Map(
    completedLapWindows(laps, cutoffUtcMs)
      .filter((window) => window.start < lapStartCutoffMs)
      .map((window) => [window.lap, window]),
  );
  const rows = (laps?.items ?? []).flatMap((lap) => {
    if (lap.driver_number !== driverNumber || !completed.has(lap.lap_number)) return [];
    const duration = lap.lap_duration;
    return [{
      lap: lap.lap_number,
      seconds: duration !== null && Number.isFinite(duration) && duration > 0 ? duration : null,
      deleted: deletedLaps.has(lapKey(lap)),
      outLap: lap.is_pit_out_lap,
      tyre: tyreForLap(stints, driverNumber, lap.lap_number),
    }];
  });
  const best = rows.reduce<(typeof rows)[number] | undefined>((best, row) => {
    if (row.seconds === null || row.deleted || row.outLap) return best;
    return !best || best.seconds === null || row.seconds < best.seconds ? row : best;
  }, undefined);
  return rows.map((row) => ({
    ...row,
    personalBest: row === best,
    delta: row.seconds !== null && !row.deleted && !row.outLap && best && best.seconds !== null
      ? row.seconds - best.seconds : null,
  })).reverse();
}
