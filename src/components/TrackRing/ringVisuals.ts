import {
  RING_LABEL_MIN_GAP,
  RING_LABEL_RADIUS,
  RING_PIT_ENTRY_LOOKBACK_MS,
  RING_PIT_RADIUS,
  RING_RADIUS,
  RING_SVG_H,
  RING_SVG_W,
} from "@/constants";
import { isOffTrackPlaceholder } from "@/hooks/useTrackMap";
import { interpolateXY, type LocationIndex } from "@/timeline/interpolate";
import {
  alternativePitLosses,
  pitRejoinView,
  pitWindowRivals,
  type PitLossSeconds,
  type PitRejoinView,
} from "@/utils/pitRejoin";
import { projectToSvg, type TrackGeometry } from "../TrackMap/trackGeometry";
import type { ActiveTrackVehicles } from "../TrackMap/statusBadges";
import {
  lapTimeFraction,
  layoutRingCars,
  nearbyRingDrivers,
  placeCar,
  signedTimeDelta,
  toDisplay,
  type RingCar,
  type RingCarLayout,
  type RingModel,
  type RingScale,
} from "./ringModel";
import type { LapTimeProfile } from "./lapTimeProfile";
import {
  cachedPitEntry,
  inPitRejoin,
  type InPitRejoin,
  type PitEntryCache,
} from "./pitWindow";
import type { PitLossCondition } from "@/utils/pitRejoin";

const CX = RING_SVG_W / 2;
const CY = RING_SVG_H / 2;

export interface RingPitWindowVisual {
  carTf: number;
  behindTf: number;
  aheadTf: number | null;
  markers: readonly { tf: number; condition: PitLossCondition }[];
  position: number;
  lossS: number;
  inPit?: boolean;
}

export interface RingVisualFrame {
  carLayout: RingCarLayout[];
  timeFractions: Map<number, number>;
  pitWindow: RingPitWindowVisual | null;
  pitWindowRivals: { passedBy: number[]; dropBehind: number[] } | null;
  inPitRejoin: InPitRejoin | null;
  rejoin: PitRejoinView | null;
  highlightDrivers: Set<number>;
  measure: { fromTf: number; toTf: number; gapMs: number } | null;
}

export interface RingVisualInput {
  t: number;
  model: RingModel;
  trackGeometry: TrackGeometry;
  locationIndexes: ReadonlyMap<number, LocationIndex>;
  retiredDrivers?: ReadonlySet<number>;
  hints: Map<number, number>;
  pitEntryCache: PitEntryCache;
  scale: RingScale;
  profile: LapTimeProfile | null;
  focusDriver: number | null;
  hoverDriver: number | null;
  pitLoss: PitLossSeconds | null;
  rejoinGaps: ReadonlyMap<number, number> | null;
  activeTrackVehicles: ActiveTrackVehicles | null;
  showPitProjection: boolean;
}

/** Place every car, pit window and gap measure at playhead `t`. */
export function computeRingVisuals(input: RingVisualInput): RingVisualFrame {
  const {
    t,
    model,
    trackGeometry,
    locationIndexes,
    retiredDrivers,
    hints,
    pitEntryCache,
    scale,
    profile,
    focusDriver,
    hoverDriver,
    pitLoss,
    rejoinGaps,
    activeTrackVehicles,
    showPitProjection,
  } = input;

  const ringCars: RingCar[] = [];
  const timeFractions = new Map<number, number>();
  let focusInPit = false;
  for (const [num, idx] of locationIndexes) {
    if (retiredDrivers?.has(num)) continue;
    const pos = interpolateXY(idx, t);
    if (!pos || isOffTrackPlaceholder(pos)) continue;
    const { sx, sy } = projectToSvg(trackGeometry, pos.x, pos.y);
    const placed = placeCar(model, sx, sy, hints.get(num) ?? -1);
    if (!placed) continue;
    hints.set(num, placed.segment);
    ringCars.push({ num, fraction: toDisplay(scale, placed.fraction), inPit: placed.inPit });
    if (!placed.inPit) timeFractions.set(num, lapTimeFraction(scale, placed.fraction));
    else if (num === focusDriver) focusInPit = true;
  }
  if (!focusInPit) pitEntryCache.current = null;

  const focusTimeFraction = focusDriver === null ? null : (timeFractions.get(focusDriver) ?? null);
  const carLayout = layoutRingCars(ringCars, {
    cx: CX,
    cy: CY,
    ringR: RING_RADIUS,
    pitR: RING_PIT_RADIUS,
    labelR: RING_LABEL_RADIUS,
    minGap: RING_LABEL_MIN_GAP,
  });

  const rejoin =
    focusDriver !== null && focusTimeFraction !== null
      ? pitRejoinView({
          gaps: rejoinGaps,
          pitLoss,
          track: activeTrackVehicles,
          focusDriver,
          excluded: retiredDrivers,
          index: locationIndexes.get(focusDriver),
          t,
        })
      : null;

  let pitWindow: RingPitWindowVisual | null = null;
  let pitWindowRivalsResult: { passedBy: number[]; dropBehind: number[] } | null = null;
  const highlightDrivers = new Set<number>();
  if (rejoin && focusTimeFraction !== null && focusDriver !== null) {
    const lossTf = (s: number) => (profile ? (s * 1000) / profile.lapMs : null);
    let behindTf: number | null = null;
    const loss = lossTf(rejoin.lossS);
    if (loss !== null) {
      behindTf = focusTimeFraction - loss;
    } else if (rejoin.ghost) {
      const g = projectToSvg(trackGeometry, rejoin.ghost.x, rejoin.ghost.y);
      const placed = placeCar(model, g.sx, g.sy, -1);
      if (placed) behindTf = placed.fraction;
      if (behindTf !== null && behindTf > focusTimeFraction) behindTf -= 1;
    }
    if (behindTf !== null) {
      pitWindow = {
        carTf: focusTimeFraction,
        behindTf,
        aheadTf: loss === null ? null : focusTimeFraction + loss,
        markers:
          pitLoss && loss !== null
            ? alternativePitLosses(pitLoss, rejoin.condition).map(({ condition, seconds }) => ({
                condition,
                tf: focusTimeFraction - lossTf(seconds)!,
              }))
            : [],
        position: rejoin.projection.position,
        lossS: rejoin.lossS,
      };
      const rivals = rejoinGaps
        ? pitWindowRivals(rejoinGaps, focusDriver, rejoin.lossS, retiredDrivers)
        : null;
      pitWindowRivalsResult = rivals;
      if (showPitProjection) {
        for (const num of [...(rivals?.passedBy ?? []), ...(rivals?.dropBehind ?? [])]) {
          highlightDrivers.add(num);
        }
      }
    }
  }

  let inPitRejoinResult: InPitRejoin | null = null;
  const focusIndex = focusDriver === null ? undefined : locationIndexes.get(focusDriver);
  if (
    focusInPit &&
    focusDriver !== null &&
    focusIndex &&
    profile &&
    pitLoss &&
    rejoinGaps?.has(focusDriver)
  ) {
    const entry = cachedPitEntry(
      pitEntryCache,
      model,
      trackGeometry,
      focusDriver,
      focusIndex,
      t,
      RING_PIT_ENTRY_LOOKBACK_MS,
    );
    const rejoinInPit = entry
      ? inPitRejoin({
          driver: focusDriver,
          entry,
          entryTf: lapTimeFraction(scale, entry.fraction),
          t,
          lapMs: profile.lapMs,
          pitLoss,
          track: activeTrackVehicles,
          timeFractions,
          gaps: rejoinGaps,
          excluded: retiredDrivers,
        })
      : null;
    if (rejoinInPit) {
      const { projection } = rejoinInPit;
      inPitRejoinResult = rejoinInPit;
      pitWindow = {
        carTf: rejoinInPit.carTf,
        behindTf: rejoinInPit.behindTf,
        aheadTf: null,
        markers: [],
        position: projection.position,
        lossS: rejoinInPit.lossS,
        inPit: true,
      };
      if (showPitProjection) {
        for (const n of [projection.ahead, projection.behind]) {
          if (n) highlightDrivers.add(n.driverNumber);
        }
      }
    }
  }

  const inspectedDriver = hoverDriver ?? focusDriver;
  if (inspectedDriver !== null && timeFractions.has(inspectedDriver)) {
    highlightDrivers.add(inspectedDriver);
    for (const num of nearbyRingDrivers(timeFractions, inspectedDriver)) highlightDrivers.add(num);
  }

  let measure: RingVisualFrame["measure"] = null;
  const hoverTf = hoverDriver === null ? undefined : timeFractions.get(hoverDriver);
  if (profile && focusTimeFraction !== null && hoverTf !== undefined && hoverDriver !== focusDriver) {
    measure = {
      fromTf: focusTimeFraction,
      toTf: hoverTf,
      gapMs: Math.abs(signedTimeDelta(focusTimeFraction, hoverTf)) * profile.lapMs,
    };
    highlightDrivers.add(hoverDriver!);
  }

  return {
    carLayout,
    timeFractions,
    pitWindow,
    pitWindowRivals: pitWindowRivalsResult,
    inPitRejoin: inPitRejoinResult,
    rejoin,
    highlightDrivers,
    measure,
  };
}
