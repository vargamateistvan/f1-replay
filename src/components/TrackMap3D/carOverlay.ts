import {
  MAP3D_CAR_SHADOW_DROP,
  MAP3D_CAR_SHADOW_OPACITY,
  MAP3D_CAR_SHADOW_RADIUS,
} from "@/constants";
import {
  carIconExtent,
  drawCarIcon,
  pulseFrame,
  sirenFrame,
  type CarStyle,
} from "./carLayers";
import type { FeatureCollection, PointFeature } from "./mapFeatures";

const LABEL_X = 10;

export interface OverlayProjector {
  project(lngLat: [number, number]): { x: number; y: number };
  getZoom(): number;
}

/**
 * Overlay cars stay on at every zoom. Mapbox GeoJSON cars (icons and 3D
 * models) land a worker round trip late, which reads as stepping next to 2D.
 */
export function overlayCarsVisible(): boolean {
  return true;
}

export function overlayCarOpacity(): number {
  return 1;
}

function carStyleOf(feature: PointFeature): CarStyle {
  return feature.properties as CarStyle;
}

/** Paint 2D-style car markers at the current map projection. */
export function drawCarOverlay(
  ctx: CanvasRenderingContext2D,
  map: OverlayProjector,
  cars: FeatureCollection<PointFeature>,
  scale: number,
  lightMode: boolean,
  nowMs: number,
): void {
  const opacity = overlayCarOpacity();
  const canvas = ctx.canvas;
  if (!canvas) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (opacity <= 0) return;

  const unit = scale;
  const ordered = cars.features
    .slice()
    .sort((a, b) => carStyleOf(a).order - carStyleOf(b).order);

  for (const feature of ordered) {
    const style = carStyleOf(feature);
    const point = map.project(feature.geometry.coordinates as [number, number]);
    const extent = carIconExtent(style) * unit;
    ctx.save();
    ctx.globalAlpha = opacity * style.opacity;
    ctx.translate(point.x - extent, point.y - extent);

    ctx.beginPath();
    ctx.arc(
      extent,
      extent + MAP3D_CAR_SHADOW_DROP * unit,
      style.radius * MAP3D_CAR_SHADOW_RADIUS * unit,
      0,
      Math.PI * 2,
    );
    ctx.fillStyle = `rgba(0,0,0,${MAP3D_CAR_SHADOW_OPACITY})`;
    ctx.fill();

    if (style.pulsing) {
      const pulse = pulseFrame(nowMs);
      ctx.beginPath();
      ctx.arc(extent, extent, pulse.radius * unit, 0, Math.PI * 2);
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.5 * unit;
      ctx.globalAlpha = opacity * style.opacity * pulse.opacity;
      ctx.stroke();
      ctx.globalAlpha = opacity * style.opacity;
    }
    if (style.siren) {
      const siren = sirenFrame(nowMs);
      ctx.beginPath();
      ctx.arc(extent, extent, (style.sirenBase + siren.grow) * unit, 0, Math.PI * 2);
      ctx.strokeStyle = style.sirenColor;
      ctx.lineWidth = 1.2 * unit;
      ctx.globalAlpha = opacity * style.opacity * siren.opacity;
      ctx.stroke();
      ctx.globalAlpha = opacity * style.opacity;
    }

    drawCarIcon(ctx, style, unit, lightMode);

    if (style.showLabel) {
      ctx.font = `900 ${style.labelSize * unit}px Inter, sans-serif`;
      ctx.textAlign = "left";
      ctx.textBaseline = "bottom";
      ctx.lineJoin = "round";
      ctx.lineWidth = 0.8 * unit;
      ctx.strokeStyle = "rgba(0,0,0,0.55)";
      const labelX = extent + LABEL_X * unit;
      const labelY = extent - (style.focused ? 9 : 7) * unit;
      ctx.strokeText(style.label, labelX, labelY);
      ctx.fillStyle = style.labelColor;
      ctx.fillText(style.label, labelX, labelY);
    }
    ctx.restore();
  }
}

/** Closest overlay car under a canvas point, or null. */
export function hitTestCarOverlay(
  map: OverlayProjector,
  cars: FeatureCollection<PointFeature>,
  scale: number,
  x: number,
  y: number,
): number | null {
  if (!overlayCarsVisible()) return null;
  let best: { num: number; dist: number } | null = null;
  for (const feature of cars.features) {
    const style = carStyleOf(feature);
    const point = map.project(feature.geometry.coordinates as [number, number]);
    const radius = Math.max(style.radius, 8) * scale;
    const dist = Math.hypot(point.x - x, point.y - y);
    if (dist <= radius && (!best || dist < best.dist)) {
      best = { num: style.num, dist };
    }
  }
  return best?.num ?? null;
}
