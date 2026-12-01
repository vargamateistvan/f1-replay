import { describe, expect, it } from "vitest";
import type { Lap, Stint } from "@/api/types";
import { buildDriverTimeIndex } from "@/utils/driverTimeIndex";
import { buildDriverLapHistory } from "./lapHistory";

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
function history(laps: Lap[], deletedLaps = new Set<string>(), cutoffUtcMs = start + 180_000) {
  return buildDriverLapHistory({
    driverNumber: 16,
    laps: buildDriverTimeIndex(laps, (lap) => Date.parse(lap.date_start!)).get(16),
    stints, deletedLaps, cutoffUtcMs, lapStartCutoffMs: Infinity,
  });
}

describe("buildDriverLapHistory", () => {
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
    expect(history(laps).find((row) => row.personalBest)?.lap).toBe(2);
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

  it("counts a lap in progress at the flag but excludes laps started after it", () => {
    const rows = buildDriverLapHistory({
      driverNumber: 16,
      laps: buildDriverTimeIndex([lap(1, 60), lap(2, 59)], (lap) => Date.parse(lap.date_start!)).get(16),
      stints: [], deletedLaps: new Set(), cutoffUtcMs: start + 180_000,
      lapStartCutoffMs: start + 50_000,
    });
    expect(rows).toMatchObject([{ lap: 1, personalBest: true }]);
  });
});
