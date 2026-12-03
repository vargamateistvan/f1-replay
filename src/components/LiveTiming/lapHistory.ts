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

function validDuration(seconds: number | null): seconds is number {
  return seconds !== null && Number.isFinite(seconds) && seconds > 0;
}

export function buildDriverLapHistory({
  driverNumber, laps, stints, deletedLaps, cutoffUtcMs, lapStartCutoffMs, sector,
}: {
  driverNumber: number;
  laps: DriverTimeIndex<Lap>;
  stints: readonly Stint[];
  deletedLaps: ReadonlySet<string>;
  cutoffUtcMs: number;
  lapStartCutoffMs: number;
  sector?: 1 | 2 | 3;
}) {
  const elapsed = [...laps.values()].flatMap((series) => {
    const completed = new Map(
      completedLapWindows(series, cutoffUtcMs).map((window) => [window.lap, window.end]),
    );
    return series.items.flatMap((lap, index) => {
      const duration = sector === undefined ? lap.lap_duration : lap[`duration_sector_${sector}`];
      const start = series.ms[index]!;
      if (lap.lap_number < 1 || start >= lapStartCutoffMs) return [];
      let end = completed.get(lap.lap_number);
      if (sector !== undefined) {
        const splits = [lap.duration_sector_1, lap.duration_sector_2, lap.duration_sector_3].slice(0, sector);
        if (splits.every(validDuration)) {
          end = start + splits.reduce((sum, seconds) => sum + seconds, 0) * 1000;
        }
      }
      if (end === undefined || !Number.isFinite(end) || end > cutoffUtcMs) return [];
      return [{
        source: lap,
        end,
        seconds: validDuration(duration) ? duration : null,
        deleted: deletedLaps.has(lapKey(lap)),
      }];
    });
  });
  const recordCandidates = elapsed
    .filter((row) => row.seconds !== null && !row.deleted && !row.source.is_pit_out_lap)
    .sort((a, b) => a.end - b.end);
  const fastestLaps = new Set<string>();
  const personalRecords: number[] = [];
  let sessionBest = Infinity;
  let personalBest = Infinity;
  for (const candidate of recordCandidates) {
    if (candidate.seconds === null) continue;
    if (candidate.seconds < sessionBest) {
      sessionBest = candidate.seconds;
      fastestLaps.add(lapKey(candidate.source));
    }
    if (candidate.source.driver_number === driverNumber && candidate.seconds < personalBest) {
      personalBest = candidate.seconds;
      personalRecords.push(candidate.source.lap_number);
    }
  }
  const currentPersonalLap = personalRecords.at(-1);
  const previousPersonalLaps = new Set(personalRecords.slice(0, -1));
  const rows = elapsed.flatMap(({ source: lap, seconds, deleted }) =>
    lap.driver_number !== driverNumber ? [] : [{
      lap: lap.lap_number,
      seconds,
      deleted,
      outLap: lap.is_pit_out_lap,
      sessionFastest: fastestLaps.has(lapKey(lap)),
      tyre: tyreForLap(stints, driverNumber, lap.lap_number),
    }],
  );
  const bestSeconds = rows.find((row) => row.lap === currentPersonalLap)?.seconds ?? null;
  return rows.map((row) => ({
    ...row,
    personalBest: row.lap === currentPersonalLap,
    previousPersonalBest: previousPersonalLaps.has(row.lap),
    delta: row.seconds !== null && !row.deleted && !row.outLap && bestSeconds !== null
      ? row.seconds - bestSeconds : null,
  })).reverse();
}
