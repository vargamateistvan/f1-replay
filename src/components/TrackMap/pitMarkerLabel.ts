import { projectToSvg, type TrackGeometry } from "./trackGeometry";

/** Half-length of a condition tick across the track, in SVG space (matches layers). */
export const PIT_TICK_HALF = 8;
const LABEL_PAD = 6;
/** Distance from the track point to the label, along the shared outward normal. */
export const PIT_LABEL_OUTSET = PIT_TICK_HALF + LABEL_PAD;

export const PIT_MARKER_LABEL_PROPS = {
  fontSize: 6,
  fontWeight: "900" as const,
  stroke: "rgba(0,0,0,0.55)",
  strokeWidth: 0.6,
  paintOrder: "stroke" as const,
  fontFamily: "Inter, sans-serif",
  textAnchor: "middle" as const,
  dominantBaseline: "middle" as const,
};

/** Travel direction at the focused car; pit condition labels share this outward normal. */
export interface PitLabelTravel {
  dx: number;
  dy: number;
}

export function pitMarkerLabelAt(
  geom: TrackGeometry,
  x: number,
  y: number,
  travel: PitLabelTravel,
  rotationDeg: number,
): { x: number; y: number; transform: string } {
  const c = projectToSvg(geom, x, y);
  const next = projectToSvg(geom, x + travel.dx, y + travel.dy);
  const len = Math.hypot(next.sx - c.sx, next.sy - c.sy) || 1;
  const nx = -(next.sy - c.sy) / len;
  const ny = (next.sx - c.sx) / len;
  const lx = c.sx + nx * PIT_LABEL_OUTSET;
  const ly = c.sy + ny * PIT_LABEL_OUTSET;
  return {
    x: lx,
    y: ly,
    transform: `rotate(${-rotationDeg.toFixed(1)} ${lx.toFixed(1)} ${ly.toFixed(1)})`,
  };
}