import type { Lap, Stint } from "@/api/types";
import type { DriverTimeIndex, DriverTimeSeries } from "@/utils/driverTimeIndex";
import { lapKey } from "@/utils/lapDeletions";
import { tyreForLap } from "@/utils/lapContext";

export function buildTimingHistorySeries(
  rows: readonly { lap: number; seconds: number | null; reference?: number | null }[],
) {
  const series: { lap: number; seconds: number }[][] = [];
  let previous: (typeof rows)[number] | undefined;
  for (const row of [...rows].sort((a, b) => a.lap - b.lap)) {
    if (row.seconds !== null && Number.isFinite(row.seconds)) {
      if (!previous || previous.lap !== row.lap - 1 ||
        previous.reference !== row.reference || previous.seconds === null || !Number.isFinite(previous.seconds)) {
        series.push([]);
      }
      series[series.length - 1]!.push({ lap: row.lap, seconds: row.seconds });
    }
    previous = row;
  }
  return series;
}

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
  laps: DriverTimeIndex<Lap>;
  stints: readonly Stint[];
  deletedLaps: ReadonlySet<string>;
  cutoffUtcMs: number;
  lapStartCutoffMs: number;
}) {
  const recordCandidates = [...laps.values()].flatMap((series) =>
    series.items.flatMap((lap, index) => {
      const seconds = lap.lap_duration;
      const start = series.ms[index]!;
      if (lap.lap_number < 1 || seconds === null || !Number.isFinite(seconds) || seconds <= 0 ||
        lap.is_pit_out_lap || deletedLaps.has(lapKey(lap)) || start >= lapStartCutoffMs) return [];
      const end = start + seconds * 1000;
      return end <= cutoffUtcMs ? [{ lap, seconds, end }] : [];
    }),
  ).sort((a, b) => a.end - b.end);
  const fastestLaps = new Set<string>();
  let sessionBest = Infinity;
  for (const candidate of recordCandidates) {
    if (candidate.seconds < sessionBest) {
      sessionBest = candidate.seconds;
      fastestLaps.add(lapKey(candidate.lap));
    }
  }
  const driverLaps = laps.get(driverNumber);
  const completed = new Map(
    completedLapWindows(driverLaps, cutoffUtcMs)
      .filter((window) => window.start < lapStartCutoffMs)
      .map((window) => [window.lap, window]),
  );
  const rows = (driverLaps?.items ?? []).flatMap((lap) => {
    if (lap.driver_number !== driverNumber || !completed.has(lap.lap_number)) return [];
    const duration = lap.lap_duration;
    return [{
      lap: lap.lap_number,
      seconds: duration !== null && Number.isFinite(duration) && duration > 0 ? duration : null,
      deleted: deletedLaps.has(lapKey(lap)),
      outLap: lap.is_pit_out_lap,
      sessionFastest: fastestLaps.has(lapKey(lap)),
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
