import { memo, useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import {
  RING_RADIUS,
  RING_SVG_H,
  RING_SVG_W,
  TRACK_PIT_CAR_SCALE,
} from "@/constants";
import { getCurrentT, useTimeline } from "@/timeline/clock";
import { ringPoint, wrapFraction } from "@/utils/lapProgress";
import { SPECIAL_TRACK_VEHICLES } from "../TrackMap/layers/specialVehicles";
import {
  fromTimeFraction,
  signedTimeDelta,
  timeArc,
  type RingCarLayout,
  type RingScale,
} from "./ringModel";
import {
  RING_TRACK_WIDTH,
  RingCars,
  RingGapMeasure,
  RingPitWindow,
} from "./RingLayers";

function tangentRotation(d: number): number {
  const deg = d * 360;
  return d > 0.25 && d < 0.75 ? deg + 180 : deg;
}
import type { RingVisualFrame } from "./ringVisuals";

const CX = RING_SVG_W / 2;
const CY = RING_SVG_H / 2;

function applyCarLayout(
  root: SVGGElement,
  car: RingCarLayout,
  focusDriver: number | null,
  highlightDrivers: ReadonlySet<number>,
) {
  const marker = root.querySelector<SVGGElement>(`[data-ring-driver="${car.num}"]`);
  if (!marker) return;
  const focused = focusDriver === car.num;
  const highlighted = highlightDrivers.has(car.num);
  const hasInspection = focused || highlightDrivers.size > 0;
  const dimmed = hasInspection && !focused && !highlighted;
  marker.setAttribute("opacity", dimmed ? (highlightDrivers.size ? "0.3" : "0.4") : "1");

  const dot = marker.querySelector<SVGGElement>("[data-ring-dot]");
  dot?.setAttribute("transform", `translate(${car.x.toFixed(1)},${car.y.toFixed(1)})`);

  const leader = marker.querySelector<SVGLineElement>("[data-ring-leader]");
  if (leader) {
    leader.setAttribute("x1", String(car.leader.x1));
    leader.setAttribute("y1", String(car.leader.y1));
    leader.setAttribute("x2", String(car.leader.x2));
    leader.setAttribute("y2", String(car.leader.y2));
  }

  const label = marker.querySelector<SVGGElement>("[data-ring-label]");
  if (!label) return;
  const special = SPECIAL_TRACK_VEHICLES[car.num];
  const pitScaled = car.inPit && !special;
  if (pitScaled) {
    label.setAttribute("data-pit-scaled", "true");
    label.setAttribute(
      "transform",
      `translate(${car.labelX} ${car.labelY}) scale(${TRACK_PIT_CAR_SCALE}) translate(${-car.labelX} ${-car.labelY})`,
    );
  } else {
    label.removeAttribute("data-pit-scaled");
    label.removeAttribute("transform");
  }

  const box = label.querySelector<SVGRectElement>("[data-ring-label-box]");
  const name = label.querySelector<SVGTextElement>("[data-ring-label-name]");
  const gap = label.querySelector<SVGTextElement>("[data-ring-label-gap]");
  const boxW = Number(box?.getAttribute("width") ?? 34);
  const boxH = Number(box?.getAttribute("height") ?? 13);
  const boxX = car.labelX - boxW / 2;
  const boxY = car.labelY - boxH / 2;
  box?.setAttribute("x", String(boxX));
  box?.setAttribute("y", String(boxY));
  name?.setAttribute("x", String(car.labelX));
  name?.setAttribute("y", String(boxY + 7));
  gap?.setAttribute("x", String(car.labelX));
  gap?.setAttribute("y", String(boxY + 15.5));
}

function applyPitWindow(
  root: SVGGElement,
  scale: RingScale,
  window: RingVisualFrame["pitWindow"],
) {
  const group = root.querySelector<SVGGElement>('[data-testid="ring-pit-window"]');
  if (!group) return;
  if (!window) {
    group.setAttribute("display", "none");
    return;
  }
  group.removeAttribute("display");
  const bandW = RING_TRACK_WIDTH + 8;
  const behind = group.querySelector<SVGPathElement>('[data-part="behind"]');
  if (behind) behind.setAttribute("d", timeArc(scale, CX, CY, RING_RADIUS, window.behindTf, window.carTf));
  const ahead = group.querySelector<SVGPathElement>('[data-part="ahead"]');
  if (ahead && window.aheadTf !== null) {
    ahead.setAttribute("d", timeArc(scale, CX, CY, RING_RADIUS, window.carTf, window.aheadTf));
  }

  for (const marker of window.markers) {
    const g = group.querySelector<SVGGElement>(`[data-marker="${marker.condition}"]`);
    if (!g) continue;
    const d = fromTimeFraction(scale, wrapFraction(marker.tf));
    const a = ringPoint(CX, CY, RING_RADIUS - bandW / 2, d);
    const b = ringPoint(CX, CY, RING_RADIUS + bandW / 2, d);
    const t = ringPoint(CX, CY, RING_RADIUS + bandW / 2 + 6, d);
    const line = g.querySelector("line");
    line?.setAttribute("x1", String(a.x));
    line?.setAttribute("y1", String(a.y));
    line?.setAttribute("x2", String(b.x));
    line?.setAttribute("y2", String(b.y));
    const text = g.querySelector("text");
    if (text) {
      text.setAttribute("x", String(t.x));
      text.setAttribute("y", String(t.y));
      text.setAttribute(
        "transform",
        `rotate(${tangentRotation(d).toFixed(1)} ${t.x.toFixed(1)} ${t.y.toFixed(1)})`,
      );
    }
  }

  const ghostD = fromTimeFraction(scale, wrapFraction(window.behindTf));
  const ghost = ringPoint(CX, CY, RING_RADIUS, ghostD);
  const tag = ringPoint(CX, CY, RING_RADIUS - 30, ghostD);
  const tagHalfW = window.inPit ? 25 : 21;
  const ghostEl = group.querySelector<SVGCircleElement>('[data-part="ghost"]');
  ghostEl?.setAttribute("cx", String(ghost.x));
  ghostEl?.setAttribute("cy", String(ghost.y));
  const tagGroup = group.querySelector<SVGGElement>('[data-part="tag"]');
  const rect = tagGroup?.querySelector("rect");
  rect?.setAttribute("x", String(tag.x - tagHalfW));
  rect?.setAttribute("y", String(tag.y - 9));
  const title = tagGroup?.querySelector('[data-part="tag-title"]');
  title?.setAttribute("x", String(tag.x));
  title?.setAttribute("y", String(tag.y - 2.5));
  if (title) title.textContent = `${window.inPit ? "REJOIN" : "PIT →"} P${window.position}`;
  const loss = tagGroup?.querySelector('[data-part="tag-loss"]');
  loss?.setAttribute("x", String(tag.x));
  loss?.setAttribute("y", String(tag.y + 4.5));
  if (loss) loss.textContent = `−${window.lossS.toFixed(1)}s`;
}

function applyGapMeasure(
  root: SVGGElement,
  scale: RingScale,
  measure: RingVisualFrame["measure"],
) {
  const group = root.querySelector<SVGGElement>('[data-testid="ring-gap-measure"]');
  if (!group || !measure) return;
  const delta = signedTimeDelta(measure.fromTf, measure.toTf);
  const [a, b] = delta >= 0 ? [measure.fromTf, measure.fromTf + delta] : [measure.fromTf + delta, measure.fromTf];
  const arcR = RING_RADIUS - RING_TRACK_WIDTH / 2 - 5;
  const mid = fromTimeFraction(scale, wrapFraction(measure.fromTf + delta / 2));
  const bubble = ringPoint(CX, CY, RING_RADIUS - 34, mid);
  const text = (measure.gapMs / 1000).toFixed(3);
  const w = text.length * 5 + 10;
  group.querySelector('[data-part="arc"]')?.setAttribute("d", timeArc(scale, CX, CY, arcR, a, b));
  const rect = group.querySelector('[data-part="bubble"]');
  rect?.setAttribute("x", String(bubble.x - w / 2));
  rect?.setAttribute("y", String(bubble.y - 8));
  rect?.setAttribute("width", String(w));
  const label = group.querySelector('[data-part="label"]');
  label?.setAttribute("x", String(bubble.x));
  label?.setAttribute("y", String(bubble.y + 0.5));
  if (label) label.textContent = text;
}

function applyRingMotion(
  root: SVGGElement,
  frame: RingVisualFrame,
  scale: RingScale,
  focusDriver: number | null,
  showPitProjection: boolean,
) {
  for (const car of frame.carLayout) {
    applyCarLayout(root, car, focusDriver, frame.highlightDrivers);
  }
  if (showPitProjection) applyPitWindow(root, scale, frame.pitWindow);
  applyGapMeasure(root, scale, frame.measure);
}

interface MotionRingLayerProps {
  readonly motionEnabled: boolean;
  readonly seed: RingVisualFrame;
  readonly computeAt: (t: number) => RingVisualFrame;
  readonly scale: RingScale;
  readonly focusDriver: number | null;
  readonly showPitProjection: boolean;
  readonly lightMode: boolean;
  readonly cars: Parameters<typeof RingCars>[0];
  readonly children?: ReactNode;
}

function MotionRingLayerImpl({
  motionEnabled,
  seed,
  computeAt,
  scale,
  focusDriver,
  showPitProjection,
  lightMode,
  cars,
  children,
}: MotionRingLayerProps) {
  const rootRef = useRef<SVGGElement>(null);
  const motionRef = useRef({
    computeAt,
    scale,
    focusDriver,
    showPitProjection,
    motionEnabled,
  });
  motionRef.current = { computeAt, scale, focusDriver, showPitProjection, motionEnabled };

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || !motionEnabled || !useTimeline.getState().playing) return;
    applyRingMotion(root, computeAt(getCurrentT()), scale, focusDriver, showPitProjection);
  });

  useEffect(() => {
    const root = rootRef.current;
    if (!root || !motionEnabled) return;
    let raf = 0;
    const sync = () => {
      if (useTimeline.getState().playing) {
        const state = motionRef.current;
        applyRingMotion(
          root,
          state.computeAt(getCurrentT()),
          state.scale,
          state.focusDriver,
          state.showPitProjection,
        );
      }
      raf = requestAnimationFrame(sync);
    };
    raf = requestAnimationFrame(sync);
    return () => cancelAnimationFrame(raf);
  }, [motionEnabled]);

  return (
    <g ref={rootRef}>
      {showPitProjection && seed.pitWindow && (
        <RingPitWindow cx={CX} cy={CY} r={RING_RADIUS} scale={scale} {...seed.pitWindow} />
      )}
      {seed.measure && (
        <RingGapMeasure
          cx={CX}
          cy={CY}
          r={RING_RADIUS}
          scale={scale}
          lightMode={lightMode}
          {...seed.measure}
        />
      )}
      {children}
      <RingCars {...cars} cars={seed.carLayout} highlightDrivers={seed.highlightDrivers} />
    </g>
  );
}

export const MotionRingLayer = memo(MotionRingLayerImpl);
