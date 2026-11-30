import { describe, expect, it } from "vitest";
import type { CircuitGeometry } from "@/data/circuitGeometryTypes";
import { buildTrackGeometry, projectToSvg } from "../TrackMap/trackGeometry";
import {
  buildRingModel,
  displayArc,
  findPitEntry,
  formatFocusGap,
  formatLapTime,
  formatRingGap,
  gapAtTimeFraction,
  layoutRingCars,
  placeCar,
  nearbyRingDrivers,
  signedTimeDelta,
  timeArc,
  toDisplay,
  createRingReferenceState,
  updateReferenceProfile,
  type RingModel,
  type RingScale,
} from "./ringModel";
import { ringArcPath } from "@/utils/lapProgress";
import { buildIndex } from "@/timeline/interpolate";
import { buildLapTimeProfile, timeAtDistance, type LapTrace } from "./lapTimeProfile";

// 1 km square in the F1 frame (decimetres), sampled every 50 m, starting at
// the origin and heading up the x = 0 side first.
function squareOutline() {
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i < 20; i++) pts.push({ x: 0, y: i * 500 });
  for (let i = 0; i < 20; i++) pts.push({ x: i * 500, y: 10000 });
  for (let i = 0; i < 20; i++) pts.push({ x: 10000, y: 10000 - i * 500 });
  for (let i = 0; i < 20; i++) pts.push({ x: 10000 - i * 500, y: 0 });
  return {
    points: pts,
    bounds: { minX: 0, maxX: 10000, minY: 0, maxY: 10000, width: 10000, height: 10000 },
  };
}

const geom = buildTrackGeometry(squareOutline());

// Pit lane 30 m beside the first straight, leaving it at 100 m and rejoining at 400 m.
const pitLane = {
  x: [-50, -300, -300, -300, -50],
  y: [1000, 1500, 2500, 3500, 4000],
};

const circuitGeom = {
  corners: [{ number: 3, letter: "", angle: 0, length: 0, trackPosition: { x: 10000, y: 10000 } }],
  marshalSectors: [
    { number: 1, trackPosition: { x: 0, y: 2000 } },
    { number: 2, trackPosition: { x: 0, y: 8000 } },
    { number: 3, trackPosition: { x: 5000, y: 10000 } },
    { number: 4, trackPosition: { x: 10000, y: 8000 } },
    { number: 5, trackPosition: { x: 10000, y: 5000 } },
    { number: 6, trackPosition: { x: 5000, y: 0 } },
  ],
} as unknown as CircuitGeometry;

function place(model: RingModel, x: number, y: number) {
  const { sx, sy } = projectToSvg(geom, x, y);
  return placeCar(model, sx, sy, -1);
}

describe("buildRingModel", () => {
  const model = buildRingModel({ geom, circuitGeom, pitLane, totalMarshalPosts: 6, toScale: true });

  it("finds the pit entry and exit on the lap", () => {
    expect(model.pit!.entry).toBeCloseTo(0.025, 2);
    expect(model.pit!.exit).toBeCloseTo(0.1, 2);
  });

  it("starts sectors 2 and 3 at their first marshal post", () => {
    expect(model.sectorBoundaries[0]).toBeCloseTo(0.375, 2);
    expect(model.sectorBoundaries[1]).toBeCloseTo(0.625, 2);
  });

  it("falls back to thirds without marshal posts", () => {
    const bare = buildRingModel({ geom, circuitGeom: null, pitLane: null, totalMarshalPosts: 0, toScale: true });
    expect(bare.sectorBoundaries).toEqual([1 / 3, 2 / 3]);
    expect(bare.corners).toEqual([]);
  });

  it("places corners on the lap", () => {
    expect(model.corners).toHaveLength(1);
    expect(model.corners[0]!.label).toBe("3");
    expect(model.corners[0]!.fraction).toBeCloseTo(0.5, 2);
  });
});

describe("placeCar", () => {
  const withPit = buildRingModel({ geom, circuitGeom, pitLane, totalMarshalPosts: 6, toScale: true });
  const noPit = buildRingModel({ geom, circuitGeom, pitLane: null, totalMarshalPosts: 6, toScale: true });
  const layout = buildRingModel({ geom, circuitGeom, pitLane, totalMarshalPosts: 6, toScale: false });

  it("keeps a car just off the line on the ring", () => {
    const p = place(withPit, -20, 2500)!;
    expect(p.inPit).toBe(false);
    expect(p.fraction).toBeCloseTo(0.0625, 3);
  });

  describe("layoutRingCars", () => {
    it("keeps pit-car labels connected while placing them closer to the pit arc", () => {
      const [trackCar, pitCar] = layoutRingCars(
        [
          { num: 1, fraction: 0.25, inPit: true },
          { num: 16, fraction: 0.25, inPit: false },
        ],
        { cx: 0, cy: 0, ringR: 128, pitR: 92, labelR: 168, minGap: 0.036 },
      );

      expect(pitCar).toBeDefined();
      expect(trackCar).toBeDefined();
      expect(Math.hypot(pitCar!.labelX, pitCar!.labelY)).toBeCloseTo(80);
      expect(Math.hypot(trackCar!.labelX, trackCar!.labelY)).toBeCloseTo(168);
      const pitLeaderLength = Math.hypot(
        pitCar!.leader.x2 - pitCar!.leader.x1,
        pitCar!.leader.y2 - pitCar!.leader.y1,
      );
      const trackLeaderLength = Math.hypot(
        trackCar!.leader.x2 - trackCar!.leader.x1,
        trackCar!.leader.y2 - trackCar!.leader.y1,
      );
      expect(pitLeaderLength).toBeLessThan(trackLeaderLength);
      expect(
        Math.hypot(pitCar!.labelX - pitCar!.leader.x2, pitCar!.labelY - pitCar!.leader.y2),
      ).toBeCloseTo(7);
    });

    it("keeps a group of compact pit tags close to their dots", () => {
      const cars = layoutRingCars(
        [1, 16, 44, 81].map((num) => ({ num, fraction: 0.25, inPit: true })),
        { cx: 0, cy: 0, ringR: 128, pitR: 92, labelR: 168, minGap: 0.036 },
      );
      for (const car of cars) {
        expect(Math.hypot(car.labelX - car.x, car.labelY - car.y)).toBeLessThan(45);
        expect(Math.hypot(car.labelX - car.leader.x2, car.labelY - car.leader.y2))
          .toBeCloseTo(7);
      }
    });
  });

  it("moves a car in the pit lane onto the pit arc, along the lane", () => {
    const p = place(withPit, -300, 2500)!;
    expect(p.inPit).toBe(true);
    expect(p.fraction).toBeGreaterThan(withPit.pit!.entry);
    expect(p.fraction).toBeLessThan(withPit.pit!.exit);
  });

  it("without a baked pit lane, only cars far off the line count as in the pits", () => {
    expect(place(noPit, -200, 2500)!.inPit).toBe(false);
    const garage = place(noPit, -400, 2500)!;
    expect(garage.inPit).toBe(true);
    expect(garage.fraction).toBeCloseTo(0.0625, 3);
  });

  it("never puts cars in the pits on a layout outline that isn't to scale", () => {
    expect(place(layout, -300, 2500)!.inPit).toBe(false);
  });
});

describe("findPitEntry", () => {
  const model = buildRingModel({ geom, circuitGeom, pitLane, totalMarshalPosts: 6, toScale: true });
  const index = buildIndex([
    { t: 0, x: 0, y: 500 },
    { t: 1000, x: 0, y: 1000 },
    { t: 2000, x: -300, y: 1500 },
    { t: 3000, x: -300, y: 2500 },
  ]);

  it("finds the last on-track sample before the car went into the pits", () => {
    const entry = findPitEntry(model, geom, index, 3500, 60_000)!;
    expect(entry.t).toBe(1000);
    expect(entry.fraction).toBeCloseTo(0.025, 3);
  });

  it("gives up past the lookback or at OpenF1's (0, 0) placeholder", () => {
    expect(findPitEntry(model, geom, index, 3500, 2000)).toBeNull();
    const placeholder = buildIndex([
      { t: 0, x: 0, y: 0 },
      { t: 1000, x: -300, y: 2500 },
    ]);
    expect(findPitEntry(model, geom, placeholder, 1500, 60_000)).toBeNull();
  });
});

describe("gapAtTimeFraction", () => {
  const timeFractions = new Map([
    [16, 0.35],
    [44, 0.85],
    [20, 0.34],
  ]);
  const gaps = new Map([
    [16, 12],
    [44, 45],
  ]);

  it("reads the gap off the nearest car that has one", () => {
    // 1 s behind LEC (0.35 − 1/60); car 20 is closer but has no gap.
    expect(gapAtTimeFraction(0.35 - 1 / 60, timeFractions, gaps, 60_000)).toBeCloseTo(13, 6);
    // 3 s ahead of HAM.
    expect(gapAtTimeFraction(0.9, timeFractions, gaps, 60_000)).toBeCloseTo(42, 6);
  });

  it("returns null without a car to read from", () => {
    expect(gapAtTimeFraction(0.5, timeFractions, new Map(), 60_000)).toBeNull();
  });
});

describe("ring scale", () => {
  // First half of the distance takes 70 % of the lap.
  const profile = buildLapTimeProfile([
    { startMs: 0, durationMs: 100_000, points: [[0, 0], [0.5, 70_000], [1, 100_000]] },
  ])!;
  const time: RingScale = { profile, reverse: false };
  const distance: RingScale = { profile: null, reverse: false };

  it("draws by distance without a profile and by time with one", () => {
    expect(toDisplay(distance, 0.25)).toBe(0.25);
    expect(toDisplay(time, 0.25)).toBeCloseTo(0.35);
  });

  it("flips anticlockwise", () => {
    expect(toDisplay({ profile: null, reverse: true }, 0.25)).toBe(0.75);
    expect(toDisplay({ profile, reverse: true }, 0.25)).toBeCloseTo(0.65);
  });

  it("keeps arcs running the short way along the travel direction", () => {
    // Sector 1 (0 → 0.25) reversed covers the dial from 0.75 to the top.
    expect(displayArc({ profile: null, reverse: true }, 0, 0, 10, 0, 0.25)).toContain(" 0 0 1 ");
    expect(displayArc({ profile: null, reverse: false }, 0, 0, 10, 0.75, 1)).toContain(" 0 0 1 ");
  });
});

describe("formatRingGap", () => {
  it("labels the leader, gaps and lapped cars", () => {
    expect(formatRingGap({ interval: null, gap_to_leader: null }, "interval")).toBe("LEAD");
    expect(formatRingGap({ interval: 0.84, gap_to_leader: 12.31 }, "interval")).toBe("+0.840");
    expect(formatRingGap({ interval: 0.84, gap_to_leader: 12.31 }, "leader")).toBe("+12.310");
    expect(formatRingGap({ interval: "+1 LAP", gap_to_leader: "+2 LAPS" }, "leader")).toBe("+2L");
    expect(formatRingGap({ interval: "+1 LAP", gap_to_leader: "+1 LAP" }, "interval")).toBe("+1L");
    expect(formatRingGap(undefined, "interval")).toBeNull();
  });

  it("trusts the known leader over cars reading 0 s", () => {
    const stale = { interval: 4.2, gap_to_leader: 0 };
    expect(formatRingGap(stale, "interval", false)).toBe("+4.200");
    expect(formatRingGap(stale, "leader", false)).toBeNull();
    expect(formatRingGap({ interval: null, gap_to_leader: null }, "interval", true)).toBe("LEAD");
  });
});

describe("formatLapTime", () => {
  it("formats lap time with millisecond separators", () => {
    expect(formatLapTime(94_412)).toBe("1:34:412");
    expect(formatLapTime(65_005)).toBe("1:05:005");
  });
});

describe("signedTimeDelta", () => {
  it("measures the short way round, positive when B is ahead", () => {
    expect(signedTimeDelta(0.2, 0.3)).toBeCloseTo(0.1);
    expect(signedTimeDelta(0.3, 0.2)).toBeCloseTo(-0.1);
    expect(signedTimeDelta(0.95, 0.05)).toBeCloseTo(0.1);
    expect(signedTimeDelta(0.05, 0.95)).toBeCloseTo(-0.1);
  });
});

describe("nearbyRingDrivers", () => {
  it("returns the closest cars in each direction, including across the start line", () => {
    const fractions = new Map([
      [1, 0.98],
      [2, 0.03],
      [3, 0.88],
      [4, 0.2],
      [5, 0.75],
      [6, 0.92],
    ]);
    expect(nearbyRingDrivers(fractions, 1, 2)).toEqual(new Set([2, 4, 6, 3]));
  });

  it("returns no nearby cars when the inspected driver is not on track", () => {
    expect(nearbyRingDrivers(new Map([[1, 0.25]]), 2)).toEqual(new Set());
    expect(nearbyRingDrivers(new Map([[1, 0.25]]), null)).toEqual(new Set());
  });
});

describe("timeArc", () => {
  it("wraps unwrapped time fractions and follows the flip", () => {
    const fwd: RingScale = { profile: null, reverse: false };
    expect(timeArc(fwd, 0, 0, 10, -0.25, 0)).toBe(timeArc(fwd, 0, 0, 10, 0.75, 1));
    const rev: RingScale = { profile: null, reverse: true };
    // Reversed: the same stretch is drawn clockwise from 12 to 3 o'clock.
    expect(timeArc(rev, 0, 0, 10, -0.25, 0)).toBe(ringArcPath(0, 0, 10, 1, 0.25));
  });
});

describe("formatFocusGap", () => {
  const row = (gap: number | string | null) => ({ gap_to_leader: gap });

  it("signs the gap relative to the focused car", () => {
    expect(formatFocusGap(row(15.5), row(12.2))).toBe("+3.300");
    expect(formatFocusGap(row(7), row(12.2))).toBe("−5.200");
    expect(formatFocusGap(row(12.21), row(12.2))).toBe("+0.010");
    expect(formatFocusGap(row(12.2001), row(12.2))).toBe("0.000");
  });

  it("treats the leader as zero and handles lapped cars", () => {
    expect(formatFocusGap(row(null), row(4), { rowIsLeader: true, focusIsLeader: false })).toBe("−4.000");
    expect(formatFocusGap(row(0), row(4), { rowIsLeader: false, focusIsLeader: false })).toBeNull();
    expect(formatFocusGap({ ...row("+1 LAP"), interval: "+0.8" }, row(4))).toBe("+1L · +0.800");
    expect(formatFocusGap(row(4), row("+2 LAPS"))).toBe("−2L");
    expect(formatFocusGap(row("+1 LAP"), row("+1 LAP"))).toBeNull();
    expect(formatFocusGap(undefined, row(4))).toBeNull();
  });
});

describe("formatRingGap", () => {
  it("keeps the lap deficit and adds a numeric timing gap when available", () => {
    expect(formatRingGap({ interval: "+1 LAP", gap_to_leader: "+47.2" }, "interval", false)).toBe(
      "+1L · +47.200",
    );
    expect(formatRingGap({ interval: "+0.8", gap_to_leader: "+1 LAP" }, "leader", false)).toBe(
      "+1L · +0.800",
    );
  });

  it("does not invent a timing gap when only lap counts are available", () => {
    expect(formatRingGap({ interval: "+1 LAP", gap_to_leader: "+1 LAP" }, "interval", false)).toBe("+1L");
  });
});

describe("updateReferenceProfile", () => {
  // A lap whose first half (by distance) takes `share` of `ms`.
  const lap = (startMs: number, ms: number, share: number): LapTrace => ({
    startMs,
    durationMs: ms,
    points: [[0, 0], [0.5, ms * share], [1, ms]],
  });
  const greenLaps = (from: number) =>
    new Map([1, 2, 3, 4, 5].map((d) => [d, [lap(from + d * 1000, 90_000, 0.6)]]));

  it("keeps the dial's shape when recent laps are slow, but follows their pace", () => {
    const state = createRingReferenceState();
    updateReferenceProfile(state, greenLaps(0), 100_000);
    // Safety car deployed mid-lap: the first half fast, the second half slow, 12 % slower overall.
    const scLaps = new Map([1, 2, 3, 4, 5].map((d) => [d, [lap(100_000 + d * 1000, 100_800, 0.45)]]));
    const p = updateReferenceProfile(state, scLaps, 210_000)!;
    expect(timeAtDistance(p, 0.5)).toBeCloseTo(0.6, 3);
    expect(p.lapMs).toBeCloseTo(100_800, -1);
  });

  it("ignores a much slower pace nearby in time", () => {
    const state = createRingReferenceState();
    updateReferenceProfile(state, greenLaps(0), 100_000);
    const sc = new Map([[1, [lap(100_000, 140_000, 0.5)]]]);
    expect(updateReferenceProfile(state, sc, 250_000)!.lapMs).toBeCloseTo(90_000, -1);
  });

  it("doesn't use laps that finish after the playhead", () => {
    const state = createRingReferenceState();
    updateReferenceProfile(state, greenLaps(600_000), 800_000);
    expect(updateReferenceProfile(state, new Map(), 100_000)).toBeNull();
  });
});
