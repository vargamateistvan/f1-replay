import { memo, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { PIT_MARKER_COLOR, PIT_WINDOW_COLOR } from "@/constants";
import { getCurrentT, useTimeline } from "@/timeline/clock";
import { PIT_CONDITION_LABEL } from "@/utils/pitRejoin";
import type { MapPitWindow, PitWindowHookResult } from "../usePitWindow";
import { PIT_MARKER_LABEL_PROPS, PIT_TICK_HALF, pitMarkerLabelAt } from "../pitMarkerLabel";
import { projectToSvg, type TrackGeometry } from "../trackGeometry";

const BAND_WIDTH = 14;

function bandPath(geom: TrackGeometry, points: MapPitWindow["behind"]): string {
  if (points.length < 2) return "";
  return points
    .map((p, i) => {
      const { sx, sy } = projectToSvg(geom, p.x, p.y);
      return `${i === 0 ? "M" : "L"}${sx.toFixed(1)},${sy.toFixed(1)}`;
    })
    .join("");
}

function syncPitWindowSvg(
  root: SVGGElement,
  geom: TrackGeometry,
  window: MapPitWindow,
  rotationDeg: number,
) {
  const behind = root.querySelector<SVGPathElement>('[data-part="behind"]');
  const ahead = root.querySelector<SVGPathElement>('[data-part="ahead"]');
  if (behind) {
    const d = bandPath(geom, window.behind);
    behind.setAttribute("d", d);
    if (d) behind.setAttribute("data-testid", "pit-window-behind");
    else behind.removeAttribute("data-testid");
  }
  if (ahead) {
    const d = bandPath(geom, window.ahead);
    ahead.setAttribute("d", d);
    if (d) ahead.setAttribute("data-testid", "pit-window-ahead");
    else ahead.removeAttribute("data-testid");
  }

  for (const marker of window.markers) {
    const g = root.querySelector<SVGGElement>(`[data-marker="${marker.condition}"]`);
    if (!g) continue;
    const c = projectToSvg(geom, marker.x, marker.y);
    const next = projectToSvg(geom, marker.x + marker.dx, marker.y + marker.dy);
    const len = Math.hypot(next.sx - c.sx, next.sy - c.sy) || 1;
    const nx = -(next.sy - c.sy) / len;
    const ny = (next.sx - c.sx) / len;
    const label = pitMarkerLabelAt(geom, marker.x, marker.y, window.labelTravel, rotationDeg);
    g.style.display = "";
    g.setAttribute("data-testid", `pit-window-marker-${marker.condition}`);
    const line = g.querySelector("line");
    line?.setAttribute("x1", String(c.sx - nx * PIT_TICK_HALF));
    line?.setAttribute("y1", String(c.sy - ny * PIT_TICK_HALF));
    line?.setAttribute("x2", String(c.sx + nx * PIT_TICK_HALF));
    line?.setAttribute("y2", String(c.sy + ny * PIT_TICK_HALF));
    const text = g.querySelector("text");
    if (text) {
      text.setAttribute("x", String(label.x));
      text.setAttribute("y", String(label.y));
      text.setAttribute("transform", label.transform);
    }
  }
  for (const el of root.querySelectorAll<SVGGElement>("[data-marker]")) {
    const key = el.getAttribute("data-marker");
    if (key && !window.markers.some((m) => m.condition === key)) {
      el.style.display = "none";
      el.removeAttribute("data-testid");
    }
  }

  const ghost = root.querySelector<SVGGElement>('[data-part="ghost"]');
  if (ghost) {
    const dots = ghost.querySelector<SVGGElement>('[data-part="ghost-dots"]');
    const labelEl = ghost.querySelector("text");
    if (window.ghost && dots && labelEl) {
      const { sx, sy } = projectToSvg(geom, window.ghost.x, window.ghost.y);
      const label = pitMarkerLabelAt(geom, window.ghost.x, window.ghost.y, window.labelTravel, rotationDeg);
      ghost.setAttribute("data-testid", "pit-rejoin-ghost");
      dots.setAttribute("transform", `translate(${sx.toFixed(1)},${sy.toFixed(1)})`);
      labelEl.setAttribute("x", String(label.x));
      labelEl.setAttribute("y", String(label.y));
      labelEl.setAttribute("transform", label.transform);
      labelEl.textContent = `${window.inPit ? "REJOIN" : "PIT"} P${window.projection.position}`;
      ghost.style.display = "";
    } else {
      ghost.removeAttribute("data-testid");
      ghost.style.display = "none";
    }
  }
}

type MotionPitWindowLayerProps = {
  motionEnabled: boolean;
  staticTimeMs: number | undefined;
  seedWindow: MapPitWindow;
  computeVisualAt: PitWindowHookResult["computeVisualAt"];
  geom: TrackGeometry;
  rotationDeg: number;
  focusColor: string;
};

function MotionPitWindowLayerImpl({
  motionEnabled,
  staticTimeMs,
  seedWindow,
  computeVisualAt,
  geom,
  rotationDeg,
  focusColor,
}: MotionPitWindowLayerProps) {
  const rootRef = useRef<SVGGElement>(null);
  const motionRef = useRef({
    geom,
    rotationDeg,
    focusColor,
    computeVisualAt,
    motionEnabled,
    staticTimeMs,
  });
  motionRef.current = {
    geom,
    rotationDeg,
    focusColor,
    computeVisualAt,
    motionEnabled,
    staticTimeMs,
  };

  const initial = useMemo(
    () => (staticTimeMs !== undefined ? computeVisualAt(staticTimeMs) ?? seedWindow : seedWindow),
    [staticTimeMs, computeVisualAt, seedWindow],
  );

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    syncPitWindowSvg(root, geom, initial, rotationDeg);
  }, [initial, geom, rotationDeg]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || !motionEnabled || staticTimeMs !== undefined) return;

    let raf = 0;
    const sync = () => {
      const state = motionRef.current;
      if (useTimeline.getState().playing) {
        const window = state.computeVisualAt(getCurrentT());
        if (window) {
          syncPitWindowSvg(root, state.geom, window, state.rotationDeg);
        }
      }
      raf = requestAnimationFrame(sync);
    };
    raf = requestAnimationFrame(sync);
    return () => cancelAnimationFrame(raf);
  }, [motionEnabled, staticTimeMs]);

  return (
    <g ref={rootRef} pointerEvents="none" data-testid="pit-window">
      <path
        data-part="ahead"
        fill="none"
        stroke={PIT_WINDOW_COLOR}
        strokeWidth={BAND_WIDTH}
        strokeOpacity={0.3}
        strokeLinejoin="round"
      />
      <path
        data-part="behind"
        fill="none"
        stroke={PIT_WINDOW_COLOR}
        strokeWidth={BAND_WIDTH}
        strokeOpacity={0.7}
        strokeLinejoin="round"
      />
      {(["normal", "vsc", "sc"] as const).map((condition) => (
        <g
          key={condition}
          data-marker={condition}
          style={{ display: "none" }}
        >
          <line
            stroke={PIT_MARKER_COLOR}
            strokeWidth={3}
            strokeDasharray="2 1.5"
          />
          <text
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize={6}
            fontWeight="900"
            fill={PIT_MARKER_COLOR}
            stroke="rgba(0,0,0,0.55)"
            strokeWidth={0.6}
            paintOrder="stroke"
            fontFamily="Inter, sans-serif"
          >
            {PIT_CONDITION_LABEL[condition]}
          </text>
        </g>
      ))}
      <g data-part="ghost" pointerEvents="none" style={{ display: "none" }}>
        <g data-part="ghost-dots">
          <circle r={9} fill={focusColor} opacity={0.12} />
          <circle
            r={6}
            fill="none"
            stroke={focusColor}
            strokeWidth={1.4}
            strokeDasharray="2.4 1.8"
            opacity={0.95}
          />
          <circle r={1.6} fill={focusColor} opacity={0.95} />
        </g>
        <text fill={focusColor} {...PIT_MARKER_LABEL_PROPS} />
      </g>
    </g>
  );
}

export const MotionPitWindowLayer = memo(MotionPitWindowLayerImpl);