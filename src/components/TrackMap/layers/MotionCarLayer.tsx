import { memo, useEffect, useMemo, useRef } from "react";
import type { LocationIndex } from "@/timeline/interpolate";
import { getCurrentT, useTimeline } from "@/timeline/clock";
import { projectToSvg, type TrackGeometry } from "../trackGeometry";
import type { RingModel } from "@/components/TrackRing/ringModel";
import { buildTrackCarPositions } from "@/utils/trackCarPositions";
import { CarLayer, type CarLayerProps } from "./CarLayer";

type MotionCarLayerProps = Omit<CarLayerProps, "carPositions"> & {
  readonly motionEnabled: boolean;
  readonly seedTimeMs: number;
  readonly staticTimeMs?: number;
  readonly locationIndexes: ReadonlyMap<number, LocationIndex>;
  readonly retiredDrivers?: ReadonlySet<number>;
  readonly pitPlacementModel: RingModel | null;
};

function MotionCarLayerImpl({
  motionEnabled,
  seedTimeMs,
  staticTimeMs,
  locationIndexes,
  retiredDrivers,
  pitPlacementModel,
  geom,
  ...carProps
}: MotionCarLayerProps) {
  const pitHintsRef = useRef(new Map<number, number>());
  const rootRef = useRef<SVGGElement>(null);
  const motionRef = useRef({
    geom,
    locationIndexes,
    retiredDrivers,
    pitPlacementModel,
    motionEnabled,
    staticTimeMs,
    seedTimeMs,
  });
  motionRef.current = {
    geom,
    locationIndexes,
    retiredDrivers,
    pitPlacementModel,
    motionEnabled,
    staticTimeMs,
    seedTimeMs,
  };

  const initialPositions = useMemo(() => {
    const hints = new Map<number, number>();
    const t = staticTimeMs ?? seedTimeMs;
    return buildTrackCarPositions({
      locationIndexes,
      retiredDrivers,
      t,
      trackGeometry: geom,
      pitPlacementModel,
      pitSegmentHints: hints,
    });
  }, [
    geom,
    locationIndexes,
    retiredDrivers,
    pitPlacementModel,
    seedTimeMs,
    staticTimeMs,
  ]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || !motionEnabled || staticTimeMs !== undefined) return;

    let raf = 0;
    const hints = pitHintsRef.current;
    const sync = () => {
      if (useTimeline.getState().playing) {
        const state = motionRef.current;
        const positions = buildTrackCarPositions({
          locationIndexes: state.locationIndexes,
          retiredDrivers: state.retiredDrivers,
          t: getCurrentT(),
          trackGeometry: state.geom,
          pitPlacementModel: state.pitPlacementModel,
          pitSegmentHints: hints,
        });
        for (const pos of positions) {
          const marker = root.querySelector<SVGGElement>(
            `[data-driver-num="${pos.num}"]`,
          );
          if (!marker) continue;
          const { sx, sy } = projectToSvg(state.geom, pos.x, pos.y);
          marker.setAttribute(
            "transform",
            `translate(${sx.toFixed(1)},${sy.toFixed(1)})`,
          );
        }
      }
      raf = requestAnimationFrame(sync);
    };
    raf = requestAnimationFrame(sync);
    return () => cancelAnimationFrame(raf);
  }, [motionEnabled, staticTimeMs]);

  return (
    <g ref={rootRef}>
      <CarLayer
        geom={geom}
        carPositions={initialPositions}
        {...carProps}
      />
    </g>
  );
}

export const MotionCarLayer = memo(MotionCarLayerImpl);