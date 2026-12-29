import { describe, expect, it } from "vitest";
import { buildTrackGeometry } from "../TrackMap/trackGeometry";
import { buildIndex } from "@/timeline/interpolate";
import { buildRingModel } from "./ringModel";
import { createPitEntryCache } from "./pitWindow";
import { computeRingVisuals } from "./ringVisuals";

function squareOutline() {
  const points: { x: number; y: number }[] = [];
  for (let i = 0; i < 20; i++) points.push({ x: i * 10, y: 0 });
  for (let i = 0; i < 20; i++) points.push({ x: 200, y: i * 10 });
  for (let i = 0; i < 20; i++) points.push({ x: 200 - i * 10, y: 200 });
  for (let i = 0; i < 20; i++) points.push({ x: 0, y: 200 - i * 10 });
  return {
    points,
    bounds: { minX: 0, maxX: 200, minY: 0, maxY: 200, width: 200, height: 200 },
    source: "gps" as const,
  };
}

const geom = buildTrackGeometry(squareOutline());
const model = buildRingModel({
  geom,
  circuitGeom: null,
  pitLane: null,
  totalMarshalPosts: 0,
  toScale: true,
});

describe("computeRingVisuals", () => {
  it("moves a car around the ring as the playhead advances", () => {
    const indexes = new Map([
      [
        1,
        buildIndex([
          { t: 0, x: 100, y: 0 },
          { t: 1000, x: 200, y: 0 },
        ]),
      ],
    ]);
    const hints = new Map<number, number>();
    const pitEntryCache = createPitEntryCache();
    const base = {
      model,
      trackGeometry: geom,
      locationIndexes: indexes,
      hints,
      pitEntryCache,
      scale: { profile: null, reverse: false },
      profile: null,
      focusDriver: null,
      hoverDriver: null,
      pitLoss: null,
      rejoinGaps: null,
      activeTrackVehicles: null,
      showPitProjection: true,
    };

    const start = computeRingVisuals({ ...base, t: 0 });
    const later = computeRingVisuals({ ...base, t: 1000 });
    expect(start.carLayout).toHaveLength(1);
    expect(later.carLayout).toHaveLength(1);
    expect(later.carLayout[0]!.fraction).not.toBeCloseTo(start.carLayout[0]!.fraction);
    expect(later.carLayout[0]!.x).not.toBeCloseTo(start.carLayout[0]!.x);
  });
});
