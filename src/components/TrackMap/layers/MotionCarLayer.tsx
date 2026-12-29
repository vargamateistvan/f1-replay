import { memo, useEffect, useMemo, useRef } from "react";
import type { LocationIndex } from "@/timeline/interpolate";
import { getCurrentT, useTimeline } from "@/timeline/clock";
import { projectToSvg } from "../trackGeometry";
import type { RingModel } from "@/components/TrackRing/ringModel";
import { buildTrackCarPositions } from "@/utils/trackCarPositions";
import { PIT_WINDOW_COLOR } from "@/constants";
import type { PitWindowHookResult } from "../usePitWindow";
import { CarLayer, type CarLayerProps } from "./CarLayer";

type MotionCarLayerProps = Omit<CarLayerProps, "carPositions"> & {
  readonly motionEnabled: boolean;
  readonly seedTimeMs: number;
  readonly staticTimeMs?: number;
  readonly locationIndexes: ReadonlyMap<number, LocationIndex>;
  readonly retiredDrivers?: ReadonlySet<number>;
  readonly pitPlacementModel: RingModel | null;
  readonly computePitWindowAt?: PitWindowHookResult["computeVisualAt"];
};

function MotionCarLayerImpl({
  motionEnabled,
  seedTimeMs,
  staticTimeMs,
  locationIndexes,
  retiredDrivers,
  pitPlacementModel,
  computePitWindowAt,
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
    computePitWindowAt,
    focusDriver: carProps.focusDriver ?? null,
    battlingDrivers: carProps.battlingDrivers,
    pitWindowDrivers: carProps.pitWindowDrivers,
  });
  motionRef.current = {
    geom,
    locationIndexes,
    retiredDrivers,
    pitPlacementModel,
    motionEnabled,
    staticTimeMs,
    seedTimeMs,
    computePitWindowAt,
    focusDriver: carProps.focusDriver ?? null,
    battlingDrivers: carProps.battlingDrivers,
    pitWindowDrivers: carProps.pitWindowDrivers,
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
        const pitHighlight = state.computePitWindowAt?.(getCurrentT())?.highlight;
        const focusDriver = state.focusDriver;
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
          if (focusDriver !== null) {
            const focused = focusDriver === pos.num;
            const inPitWindow =
              !focused &&
              (pitHighlight?.has(pos.num) ?? state.pitWindowDrivers?.has(pos.num) ?? false);
            marker.setAttribute("opacity", !focused && !inPitWindow ? "0.3" : "1");
            let pitRing = marker.querySelector<SVGCircleElement>(
              '[data-testid="pit-window-ring"]',
            );
            if (inPitWindow) {
              const battling = state.battlingDrivers?.has(pos.num) ?? false;
              if (!pitRing) {
                pitRing = document.createElementNS("http://www.w3.org/2000/svg", "circle");
                pitRing.setAttribute("data-testid", "pit-window-ring");
                pitRing.setAttribute("fill", "none");
                pitRing.setAttribute("stroke", PIT_WINDOW_COLOR);
                pitRing.setAttribute("stroke-width", "1.5");
                pitRing.setAttribute("stroke-opacity", "0.9");
                pitRing.setAttribute("stroke-dasharray", "3 2");
                marker.insertBefore(pitRing, marker.firstChild);
              }
              pitRing.setAttribute("r", String(battling ? 10.5 : 8));
              pitRing.style.display = "";
            } else {
              pitRing?.remove();
            }
          }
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