import { describe, expect, it } from "vitest";
import type { Lap, Stint } from "@/api/types";
import { buildDriverTimeIndex } from "@/utils/driverTimeIndex";
import { buildDriverLapHistory, buildTimingHistorySeries } from "./lapHistory";

const start = Date.parse("2024-01-01T00:00:00Z");
function lap(number: number, seconds: number | null): Lap {
  return {
    driver_number: 16, lap_number: number,
    date_start: new Date(start + (number - 1) * 60_000).toISOString(),
    lap_duration: seconds, is_pit_out_lap: false, meeting_key: 1, session_key: 1,
    duration_sector_1: null, duration_sector_2: null, duration_sector_3: null,
    segments_sector_1: null, segments_sector_2: null, segments_sector_3: null,
    i1_speed: null, i2_speed: null, st_speed: null,
  };
}
const stints: Stint[] = [{
  driver_number: 16, compound: "SOFT", lap_start: 1, lap_end: 2,
  tyre_age_at_start: 2, stint_number: 1, meeting_key: 1, session_key: 1,
}, {
  driver_number: 16, compound: "MEDIUM", lap_start: 3, lap_end: 4,
  tyre_age_at_start: 0, stint_number: 2, meeting_key: 1, session_key: 1,
}];
function history(laps: Lap[], deletedLaps = new Set<string>(), cutoffUtcMs = start + 180_000, sector?: 1 | 2 | 3) {
  return buildDriverLapHistory({
    driverNumber: 16,
    laps: buildDriverTimeIndex(laps, (lap) => Date.parse(lap.date_start!)),
    stints, deletedLaps, cutoffUtcMs, lapStartCutoffMs: Infinity, sector,
  });
}

describe("buildDriverLapHistory", () => {
  it.each([[1, 79], [2, 98], [3, 117]] as const)(
    "adds S%s immediately at its split, including an otherwise unfinished lap",
    (sector, completionSeconds) => {
      const laps = [
        { ...lap(1, 60), duration_sector_1: 20, duration_sector_2: 20, duration_sector_3: 20 },
        { ...lap(2, null), duration_sector_1: 19, duration_sector_2: 19, duration_sector_3: 19 },
      ];
      expect(history(laps, new Set(), start + completionSeconds * 1000 - 1, sector))
        .toMatchObject([{ lap: 1, seconds: 20 }]);
      expect(history(laps, new Set(), start + completionSeconds * 1000, sector))
        .toMatchObject([
          { lap: 2, seconds: 19, personalBest: true, previousPersonalBest: false, sessionFastest: true, delta: 0 },
          { lap: 1, seconds: 20, personalBest: false, previousPersonalBest: true, sessionFastest: true, delta: 1 },
        ]);
    },
  );

  it("keeps earlier personal bests and historical session records in completion order", () => {
    const rows = history([
      { ...lap(1, 60), duration_sector_1: 20 },
      { ...lap(1, 70), driver_number: 1, date_start: new Date(start + 10_000).toISOString(), duration_sector_1: 19 },
      { ...lap(2, 50), duration_sector_1: 19.5 },
      { ...lap(3, null), duration_sector_1: 18 },
      { ...lap(4, null), duration_sector_1: 17 },
    ], new Set(), start + 180_000, 1);
    expect(rows).toMatchObject([
      { lap: 3, seconds: 18, personalBest: true, previousPersonalBest: false, sessionFastest: true },
      { lap: 2, seconds: 19.5, personalBest: false, previousPersonalBest: true, sessionFastest: false },
      { lap: 1, seconds: 20, personalBest: false, previousPersonalBest: true, sessionFastest: true },
    ]);
  });

  it("keeps missing/deleted/out-lap sectors out of bests and waits for lap completion when earlier splits are missing", () => {
    const laps = [
      { ...lap(1, 60), duration_sector_1: 20, duration_sector_2: 20 },
      { ...lap(2, 60), duration_sector_1: 19, duration_sector_2: 19 },
      { ...lap(3, 60), duration_sector_1: 18, duration_sector_2: 18, is_pit_out_lap: true },
      { ...lap(4, 60), duration_sector_2: 17 },
      { ...lap(5, 60), duration_sector_1: 20 },
    ];
    const rows = history(laps, new Set(["16:2"]), start + 240_000, 1);
    expect(rows).toMatchObject([
      { lap: 4, seconds: null, personalBest: false, sessionFastest: false },
      { lap: 3, outLap: true, personalBest: false, sessionFastest: false },
      { lap: 2, deleted: true, personalBest: false, sessionFastest: false },
      { lap: 1, personalBest: true, sessionFastest: true },
    ]);
    expect(history(laps, new Set(), start + 150_000, 1)[1])
      .toMatchObject({ lap: 2, personalBest: true, sessionFastest: true });
    expect(history(laps, new Set(), start + 239_999, 2).some((row) => row.lap === 4)).toBe(false);
    expect(history(laps, new Set(), start + 240_000, 2)[0])
      .toMatchObject({ lap: 4, seconds: 17, personalBest: true });
  });

  it("retains historical session records and earlier personal bests", () => {
    const rows = history([
      lap(3, 57), { ...lap(2, 56), driver_number: 1 },
      lap(2, 58), lap(1, 60), lap(4, 50),
    ]);
    expect(rows).toMatchObject([
      { lap: 3, personalBest: true, previousPersonalBest: false, sessionFastest: false },
      { lap: 2, personalBest: false, previousPersonalBest: true, sessionFastest: false },
      { lap: 1, personalBest: false, previousPersonalBest: true, sessionFastest: true },
    ]);
  });

  it("compares completion times, ignores ineligible rivals and does not mark tied records", () => {
    const rows = history([
      lap(1, 60), lap(2, 60), lap(3, 59),
      { ...lap(1, 58), driver_number: 1, date_start: new Date(start + 10_000).toISOString() },
      { ...lap(1, 40), driver_number: 2, is_pit_out_lap: true },
      { ...lap(1, 41), driver_number: 3 },
      { ...lap(1, null), driver_number: 4 },
    ], new Set(["3:1"]));
    expect(rows).toMatchObject([
      { lap: 3, personalBest: true, previousPersonalBest: false, sessionFastest: false },
      { lap: 2, personalBest: false, previousPersonalBest: false, sessionFastest: false },
      { lap: 1, personalBest: false, previousPersonalBest: true, sessionFastest: true },
    ]);
    expect(buildDriverLapHistory({
      driverNumber: 1,
      laps: buildDriverTimeIndex([
        lap(1, 60), lap(2, 60), lap(3, 59),
        { ...lap(1, 58), driver_number: 1, date_start: new Date(start + 10_000).toISOString() },
        { ...lap(1, 40), driver_number: 2, is_pit_out_lap: true },
        { ...lap(1, 41), driver_number: 3 },
        { ...lap(1, null), driver_number: 4 },
      ], (entry) => Date.parse(entry.date_start!)),
      stints, deletedLaps: new Set(["3:1"]), cutoffUtcMs: start + 180_000, lapStartCutoffMs: Infinity,
    })).toMatchObject([{ lap: 1, sessionFastest: true, personalBest: true }]);
  });

  it("charts only eligible lap times without bridging deletions, out-laps or untimed laps", () => {
    const rows = history([
      lap(1, 60), lap(2, 58), { ...lap(3, 55), is_pit_out_lap: true },
      lap(4, null), lap(5, 59), lap(6, 58),
    ], new Set(["16:2"]), start + 360_000);
    const series = buildTimingHistorySeries(rows.map((row) => ({
      lap: row.lap, seconds: row.deleted || row.outLap ? null : row.seconds,
    })));
    expect(series).toEqual([
      [{ lap: 1, seconds: 60 }],
      [{ lap: 5, seconds: 59 }, { lap: 6, seconds: 58 }],
    ]);
  });

  it("shows elapsed laps newest first with current PB, deltas and tyres at lap start", () => {
    const rows = history([lap(3, 59), lap(1, 60), lap(4, 55), lap(2, 58)]);
    expect(rows).toMatchObject([
      { lap: 3, seconds: 59, personalBest: false, delta: 1, tyre: { compound: "MEDIUM", age: 0 } },
      { lap: 2, seconds: 58, personalBest: true, delta: 0, tyre: { compound: "SOFT", age: 3 } },
      { lap: 1, seconds: 60, personalBest: false, delta: 2, tyre: { compound: "SOFT", age: 2 } },
    ]);
    expect(history([lap(1, 60)], new Set(), start + 59_999)).toEqual([]);
    expect(history([lap(1, 60)], new Set(), start + 60_000)).toHaveLength(1);
  });

  it("excludes deleted times from the PB and restores them when reinstated", () => {
    const laps = [lap(1, 60), lap(2, 58)];
    expect(history(laps, new Set(["16:2"]))).toMatchObject([
      { lap: 2, deleted: true, personalBest: false, delta: null },
      { lap: 1, personalBest: true },
    ]);
    expect(history(laps).find((row) => row.personalBest)).toMatchObject({ lap: 2, sessionFastest: true });
    expect(history(laps, new Set(["16:2"]))[0]).toMatchObject({ sessionFastest: false });
  });

  it("keeps untimed/out-laps visible without making them best laps and handles missing tyres", () => {
    const rows = history([
      { ...lap(1, 55), is_pit_out_lap: true }, lap(2, 60), lap(3, null), lap(4, null),
    ], new Set(), start + 240_000);
    expect(rows).toMatchObject([
      { lap: 3, seconds: null, personalBest: false, delta: null },
      { lap: 2, personalBest: true },
      { lap: 1, outLap: true, personalBest: false, delta: null },
    ]);
    expect(history([lap(5, 60)], new Set(), start + 300_000)[0]?.tyre).toBeNull();
  });

  it.each([undefined, 1, 2, 3] as const)("counts a lap in progress at the flag but excludes laps started after it (sector: %s)", (sector) => {
    const rows = buildDriverLapHistory({
      driverNumber: 16,
      laps: buildDriverTimeIndex([
        { ...lap(1, 60), duration_sector_1: 20, duration_sector_2: 20, duration_sector_3: 20 },
        { ...lap(2, 59), duration_sector_1: 19, duration_sector_2: 20, duration_sector_3: 20 },
        { ...lap(1, 1), driver_number: 1, date_start: new Date(start + 50_000).toISOString(),
          duration_sector_1: 0.2, duration_sector_2: 0.3, duration_sector_3: 0.5 },
      ], (lap) => Date.parse(lap.date_start!)),
      stints: [], deletedLaps: new Set(), cutoffUtcMs: start + 180_000,
      lapStartCutoffMs: start + 50_000, sector,
    });
    expect(rows).toMatchObject([{ lap: 1, personalBest: true, sessionFastest: true }]);
  });
});
