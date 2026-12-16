import type { LocationIndex } from "@/timeline/interpolate";
import { interpolateXY } from "@/timeline/interpolate";
import { isOffTrackPlaceholder } from "@/hooks/useTrackMap";
import {
  projectToSvg,
  type TrackGeometry,
} from "@/components/TrackMap/trackGeometry";
import { SPECIAL_TRACK_VEHICLES } from "@/components/TrackMap/layers/specialVehicles";
import type { CarPosition } from "@/components/TrackMap/layers/CarLayer";
import { placeCar, type RingModel } from "@/components/TrackRing/ringModel";

export function buildTrackCarPositions({
  locationIndexes,
  retiredDrivers,
  t,
  trackGeometry,
  pitPlacementModel,
  pitSegmentHints,
}: {
  locationIndexes: ReadonlyMap<number, LocationIndex>;
  retiredDrivers?: ReadonlySet<number>;
  t: number;
  trackGeometry: TrackGeometry;
  pitPlacementModel: RingModel | null;
  pitSegmentHints: Map<number, number>;
}): CarPosition[] {
  const carPositions: CarPosition[] = [];
  for (const [num, idx] of locationIndexes) {
    if (retiredDrivers?.has(num)) continue;
    const pos = interpolateXY(idx, t);
    if (!pos) continue;
    if (isOffTrackPlaceholder(pos)) continue;
    let inPit = false;
    if (pitPlacementModel?.pit && !SPECIAL_TRACK_VEHICLES[num]) {
      const { sx, sy } = projectToSvg(trackGeometry, pos.x, pos.y);
      const placement = placeCar(
        pitPlacementModel,
        sx,
        sy,
        pitSegmentHints.get(num) ?? -1,
      );
      if (placement) {
        pitSegmentHints.set(num, placement.segment);
        inPit = placement.inPit;
      }
    }
    carPositions.push({ num, ...pos, inPit });
  }
  return carPositions;
}