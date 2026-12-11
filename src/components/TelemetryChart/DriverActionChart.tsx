import { memo, useEffect, useId, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import {
  DRIVER_ACTION_ROW_PX,
  TELEMETRY_PLOT_GUTTER_LEFT_PX,
  TELEMETRY_PLOT_GUTTER_RIGHT_PX,
} from "@/constants";
import { TOKEN_HEX } from "@/designTokens";
import {
  driverActionAt,
  driverActionSegments,
  type DriverActionSample,
  type DriverActionState,
} from "@/utils/driverAction";
import { telemetryPlotTheme, type ChartCornerMarker } from "./TelemetryChart";
import { X_SYNC_EVENT, X_SYNC_GROUP, focusTelemetryCharts } from "./sync";

interface DriverActionLane {
  label: string;
  /** Team colour for the driver's code. */
  color: string;
  samples: readonly DriverActionSample[];
}

interface Props {
  readonly lanes: readonly DriverActionLane[];
  /** Shared distance axis, metres, matching the other telemetry plots. */
  readonly xData: readonly number[];
  readonly cornerMarkers?: readonly ChartCornerMarker[];
  readonly onHoverX?: (x: number | null) => void;
  readonly activeX?: number | null;
  readonly distanceUnit?: string;
  readonly distanceScale?: number;
}

const STATE_META: Record<
  DriverActionState,
  { label: string; detail: string; color: string }
> = {
  fullThrottle: {
    label: "Full throttle",
    detail: "Throttle at least 98%, brake released, speed steady or rising",
    color: TOKEN_HEX.green,
  },
  clipping: {
    label: "Clipping",
    detail:
      "Full throttle with the brake released while speed falls more than 0.5 km/h, usually a depleted battery",
    color: TOKEN_HEX.orange,
  },
  liftCoast: {
    label: "Lift & coast",
    detail: "Off the throttle before the brakes",
    color: TOKEN_HEX.purple,
  },
  rolling: {
    label: "Rolling",
    detail: "Off the throttle immediately after braking, until the pedal returns",
    color: TOKEN_HEX.yellow,
  },
  brake: {
    label: "Brake",
    detail: "Brake pedal applied",
    color: TOKEN_HEX.red,
  },
  partialThrottle: {
    label: "Partial throttle",
    detail: "Throttle between off and full, brake released",
    color: TOKEN_HEX.teal,
  },
};

const LEGEND_ORDER: readonly DriverActionState[] = [
  "fullThrottle",
  "clipping",
  "liftCoast",
  "rolling",
  "brake",
  "partialThrottle",
];

const ZOOM_BUTTON =
  "h-6 w-6 rounded-sm border border-panel/80 bg-black/20 text-small text-fg/80 transition-colors hover:border-fg/60 hover:text-fg";

/** Matches uPlot legend value width; fits longest action label without reflow. */
const READOUT_DIST_CLASS =
  "inline-block w-[5.75rem] shrink-0 text-right font-mono text-small tabular-nums";
const READOUT_STATE_CLASS =
  "inline-block w-[7.25rem] shrink-0 text-right font-mono text-small tabular-nums";

interface Range {
  min: number;
  max: number;
}

let nextChartId = -1;

function formatDistance(metres: number, scale: number): string {
  const shown = metres * scale;
  if (!Number.isFinite(shown)) return "-";
  return Math.abs(shown) >= 100
    ? Math.round(shown).toLocaleString("en-US")
    : shown.toFixed(1);
}

function distanceTicks(min: number, max: number, scale: number): { metres: number; label: string }[] {
  const span = (max - min) * scale;
  if (!(span > 0)) return [];
  const raw = span / 5;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  if (!(magnitude > 0)) return [];
  const residual = raw / magnitude;
  const nice = residual >= 5 ? 5 : residual >= 2 ? 2 : 1;
  const step = nice * magnitude;
  const ticks: { metres: number; label: string }[] = [];
  const start = Math.ceil((min * scale) / step - 1e-9) * step;
  for (let value = start; value <= max * scale + step * 1e-6 && ticks.length < 8; value += step) {
    ticks.push({ metres: value / scale, label: formatDistance(value / scale, scale) });
  }
  return ticks;
}

function ratioInRange(distance: number, range: Range): number | null {
  const span = range.max - range.min;
  if (!(span > 0) || distance < range.min || distance > range.max) return null;
  return (distance - range.min) / span;
}

function DriverActionChartImpl({
  lanes,
  xData,
  cornerMarkers = [],
  onHoverX,
  activeX = null,
  distanceUnit = "m",
  distanceScale = 1,
}: Props) {
  const titleId = useId();
  const plotRef = useRef<HTMLDivElement>(null);
  const chartIdRef = useRef(nextChartId--);
  const onHoverXRef = useRef(onHoverX);
  onHoverXRef.current = onHoverX;
  const dragRef = useRef<{ startM: number; pointer: number } | null>(null);
  const [selection, setSelection] = useState<{ start: number; end: number } | null>(null);

  const full = useMemo<Range>(
    () => ({
      min: xData[0] ?? 0,
      max: xData[xData.length - 1] ?? 0,
    }),
    [xData],
  );
  const fullRef = useRef(full);
  fullRef.current = full;

  const [range, setRange] = useState<Range>(full);

  useEffect(() => {
    setRange((prev) => {
      const min = Math.max(full.min, Math.min(prev.min, full.max));
      const max = Math.min(full.max, Math.max(prev.max, full.min));
      if (max - min < 1) return full;
      if (min === prev.min && max === prev.max) return prev;
      return { min, max };
    });
  }, [full]);

  useEffect(() => {
    const onSync = (event: Event) => {
      const payload = (event as CustomEvent<{
        group: string;
        sourceId: number;
        min: number;
        max: number;
      }>).detail;
      if (!payload || payload.group !== X_SYNC_GROUP) return;
      if (payload.sourceId === chartIdRef.current) return;
      const bounds = fullRef.current;
      const min = Math.max(bounds.min, payload.min);
      const max = Math.min(bounds.max, payload.max);
      if (max - min < 1) return;
      setRange({ min, max });
    };
    window.addEventListener(X_SYNC_EVENT, onSync);
    return () => window.removeEventListener(X_SYNC_EVENT, onSync);
  }, []);

  const plotted = useMemo(
    () =>
      lanes.map((lane) => ({
        ...lane,
        segments: driverActionSegments(lane.samples),
      })),
    [lanes],
  );

  const ticks = useMemo(
    () => distanceTicks(range.min, range.max, distanceScale),
    [range.min, range.max, distanceScale],
  );

  if (lanes.length === 0 || xData.length < 2 || full.max <= full.min) return null;

  const span = range.max - range.min;

  const distanceAt = (clientX: number): number | null => {
    const plot = plotRef.current;
    if (!plot) return null;
    const bounds = plot.getBoundingClientRect();
    if (bounds.width <= 0) return null;
    const ratio = Math.min(1, Math.max(0, (clientX - bounds.left) / bounds.width));
    return range.min + ratio * (range.max - range.min);
  };

  const publishRange = (next: Range) => {
    setRange(next);
    window.dispatchEvent(
      new CustomEvent(X_SYNC_EVENT, {
        detail: {
          group: X_SYNC_GROUP,
          sourceId: chartIdRef.current,
          min: next.min,
          max: next.max,
        },
      }),
    );
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const dist = distanceAt(event.clientX);
    if (dist == null) return;
    dragRef.current = { startM: dist, pointer: event.clientX };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const dist = distanceAt(event.clientX);
    if (dist == null) return;
    const drag = dragRef.current;
    if (!drag) {
      onHoverXRef.current?.(dist);
      return;
    }
    if (Math.abs(event.clientX - drag.pointer) < 4) return;
    setSelection({
      start: Math.min(drag.startM, dist),
      end: Math.max(drag.startM, dist),
    });
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    setSelection(null);
    if (!drag) return;
    if (Math.abs(event.clientX - drag.pointer) < 6) return;
    const dist = distanceAt(event.clientX);
    if (dist == null) return;
    const min = Math.min(drag.startM, dist);
    const max = Math.max(drag.startM, dist);
    const minSpan = Math.max((full.max - full.min) / 400, 1);
    if (max - min < minSpan) return;
    publishRange({ min, max });
  };

  const onPointerLeave = () => {
    if (dragRef.current) return;
    onHoverXRef.current?.(null);
  };

  const cursorRatio = activeX == null ? null : ratioInRange(activeX, range);
  const selectionStart = selection ? ratioInRange(selection.start, range) : null;
  const selectionEnd = selection ? ratioInRange(selection.end, range) : null;
  const theme = telemetryPlotTheme("state");

  const zoomBy = (factor: number) => {
    const current = range.max - range.min;
    const center = (range.min + range.max) / 2;
    const half = (current * factor) / 2;
    const minSpan = Math.max((full.max - full.min) / 400, 1);
    let min = center - half;
    let max = center + half;
    if (max - min < minSpan) {
      min = center - minSpan / 2;
      max = center + minSpan / 2;
    }
    min = Math.max(full.min, min);
    max = Math.min(full.max, max);
    if (max - min < minSpan) return;
    publishRange({ min, max });
  };

  const panBy = (ratio: number) => {
    const current = range.max - range.min;
    const delta = current * ratio;
    let min = range.min + delta;
    let max = range.max + delta;
    if (min < full.min) {
      max += full.min - min;
      min = full.min;
    }
    if (max > full.max) {
      min -= max - full.max;
      max = full.max;
    }
    publishRange({
      min: Math.max(full.min, min),
      max: Math.min(full.max, max),
    });
  };

  return (
    <section
      aria-labelledby={titleId}
      className="overflow-hidden rounded-sm border border-panel bg-surface shadow-[0_14px_36px_rgba(0,0,0,0.26)] ring-1 ring-white/5"
      style={{
        boxShadow: `0 14px 36px rgba(0,0,0,0.26), inset 0 1px 0 rgba(255,255,255,0.04), 0 0 0 1px ${theme.glow}`,
      }}
    >
      <div
        className="flex items-center gap-1 border-b border-panel px-2 py-1.5"
        style={{
          background: `linear-gradient(90deg, rgba(18,20,31,0.95), rgba(14,16,24,0.9)), ${theme.bg}`,
        }}
      >
        <span className="text-tiny font-bold uppercase tracking-widest text-muted">
          Zoom
        </span>
        <button type="button" onClick={() => panBy(-0.2)} className={ZOOM_BUTTON} title="Pan left" aria-label="Pan left">
          ←
        </button>
        <button type="button" onClick={() => zoomBy(0.82)} className={ZOOM_BUTTON} title="Zoom in" aria-label="Zoom in">
          +
        </button>
        <button type="button" onClick={() => zoomBy(1.22)} className={ZOOM_BUTTON} title="Zoom out" aria-label="Zoom out">
          −
        </button>
        <button type="button" onClick={() => panBy(0.2)} className={ZOOM_BUTTON} title="Pan right" aria-label="Pan right">
          →
        </button>
        <button
          type="button"
          onClick={() => focusTelemetryCharts(full.min, full.max)}
          className="ml-1 h-6 rounded-sm border border-panel/80 bg-black/20 px-2 text-tiny font-bold uppercase tracking-widest text-fg/80 transition-colors hover:border-fg/60 hover:text-fg"
          title="Reset zoom"
          aria-label="Reset zoom"
        >
          Reset
        </button>
        <div className="ml-2 hidden items-center gap-1 lg:flex">
          {plotted.map((lane) => (
            <span
              key={lane.label}
              className="inline-flex items-center gap-1 rounded-sm border border-panel/90 bg-track/80 px-1.5 py-0.5 text-tiny font-bold uppercase tracking-widest text-fg/85"
              style={{ boxShadow: `inset 0 0 0 1px ${lane.color}33` }}
            >
              <span
                className="h-1.5 w-3 rounded-full"
                style={{ backgroundColor: lane.color, boxShadow: `0 0 8px ${lane.color}` }}
              />
              {lane.label}
            </span>
          ))}
        </div>
        <span className="ml-auto hidden text-tiny text-muted sm:inline">
          Drag to zoom window · double-click reset
        </span>
      </div>

      <div className="relative" style={{ background: theme.bg }}>
        <h2
          id={titleId}
          className="px-3 pb-1 pt-2.5 text-small font-black uppercase tracking-caps text-fg/90"
        >
          State
        </h2>
        <div className="mx-3 mb-2 flex flex-nowrap items-center gap-x-4 overflow-x-auto rounded-sm border border-panel/80 bg-black/20 px-2 py-1 text-small font-medium">
          <span className="inline-flex shrink-0 items-center">
            <span className="w-[4.75rem] shrink-0 pr-2 text-fg/85">
              Dist ({distanceUnit})
            </span>
            <span className={READOUT_DIST_CLASS}>
              {activeX == null
                ? "—"
                : `${formatDistance(activeX, distanceScale)} ${distanceUnit}`}
            </span>
          </span>
          {plotted.map((lane) => {
            const state = activeX == null ? null : driverActionAt(lane.segments, activeX);
            return (
              <span
                key={`readout-${lane.label}`}
                className="inline-flex shrink-0 items-center"
              >
                <span
                  className="mr-1.5 h-1.5 w-3 shrink-0 rounded-full"
                  style={{ backgroundColor: lane.color, boxShadow: `0 0 8px ${lane.color}` }}
                />
                <span className="w-9 shrink-0 pr-2 text-fg/85">{lane.label}</span>
                <span className={READOUT_STATE_CLASS}>
                  {state ? STATE_META[state].label : "—"}
                </span>
              </span>
            );
          })}
        </div>

        <div
          className="relative"
          style={{
            marginLeft: TELEMETRY_PLOT_GUTTER_LEFT_PX,
            marginRight: TELEMETRY_PLOT_GUTTER_RIGHT_PX,
          }}
        >
          <div
            className="pointer-events-none absolute inset-y-0 flex flex-col"
            style={{ left: -TELEMETRY_PLOT_GUTTER_LEFT_PX, width: TELEMETRY_PLOT_GUTTER_LEFT_PX }}
          >
            {plotted.map((lane) => (
              <span
                key={lane.label}
                className="flex items-center justify-end gap-1 pr-1.5 text-caption font-bold uppercase tracking-wider text-muted"
                style={{ height: DRIVER_ACTION_ROW_PX }}
              >
                <span className="h-3 w-0.5" style={{ background: lane.color }} />
                {lane.label}
              </span>
            ))}
          </div>

          <div
            ref={plotRef}
            className="relative cursor-crosshair touch-none"
            style={{ height: plotted.length * DRIVER_ACTION_ROW_PX }}
            title="Drag to zoom window · double-click reset"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onPointerLeave={onPointerLeave}
            onDoubleClick={() => focusTelemetryCharts(full.min, full.max)}
          >
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full"
              viewBox={`${range.min} 0 ${span} ${plotted.length}`}
              preserveAspectRatio="none"
            >
              {plotted.map((lane, index) =>
                lane.segments.map((segment) => (
                  <rect
                    key={`${index}-${segment.state}-${segment.startM}`}
                    data-state={segment.state}
                    x={segment.startM}
                    y={index + 0.14}
                    width={segment.endM - segment.startM}
                    height={0.72}
                    fill={STATE_META[segment.state].color}
                  />
                )),
              )}
            </svg>
            {selectionStart != null && selectionEnd != null && (
              <div
                className="pointer-events-none absolute inset-y-0 bg-fg/15"
                style={{
                  left: `${selectionStart * 100}%`,
                  width: `${(selectionEnd - selectionStart) * 100}%`,
                }}
              />
            )}
            {cursorRatio != null && (
              <div
                className="pointer-events-none absolute inset-y-0 w-px bg-fg/30"
                style={{ left: `${cursorRatio * 100}%` }}
              />
            )}
          </div>

          <div className="relative h-6">
            {ticks.map((tick) => {
              const ratio = ratioInRange(tick.metres, range);
              if (ratio == null) return null;
              return (
                <span
                  key={tick.metres}
                  className="pointer-events-none absolute top-0 -translate-x-1/2 text-caption leading-6 text-muted"
                  style={{ left: `${ratio * 100}%` }}
                >
                  {tick.label} {distanceUnit}
                </span>
              );
            })}
          </div>
        </div>
      </div>

      {cornerMarkers.length > 0 && (
        <div className="relative h-6 border-t border-panel/80 bg-black/30">
          <span className="pointer-events-none absolute left-2 top-0 text-micro font-bold uppercase leading-6 tracking-caps text-muted">
            Turns
          </span>
          <div
            className="relative h-full"
            style={{
              marginLeft: TELEMETRY_PLOT_GUTTER_LEFT_PX,
              marginRight: TELEMETRY_PLOT_GUTTER_RIGHT_PX,
            }}
          >
            {cornerMarkers.map((corner) => {
              const ratio = ratioInRange(corner.distance, range);
              if (ratio == null) return null;
              return (
                <span
                  key={`${corner.label}-${corner.distance}`}
                  className="pointer-events-none absolute top-0 -translate-x-1/2 text-tiny font-bold leading-6 text-fg/85"
                  style={{ left: `${ratio * 100}%` }}
                >
                  <span className="absolute left-1/2 top-1 h-1 w-1 -translate-x-1/2 rounded-full bg-white/70" />
                  {corner.label}
                </span>
              );
            })}
          </div>
        </div>
      )}

      <ul className="flex flex-wrap items-center gap-1 border-t border-panel/80 bg-black/15 px-2 py-1.5">
        {LEGEND_ORDER.map((state) => (
          <li
            key={state}
            className="inline-flex items-center gap-1 rounded-sm border border-panel/90 bg-track/80 px-1.5 py-0.5 text-tiny font-bold uppercase tracking-widest text-fg/85"
            style={{ boxShadow: `inset 0 0 0 1px ${STATE_META[state].color}33` }}
            title={STATE_META[state].detail}
          >
            <span
              className="h-1.5 w-3 rounded-full"
              style={{
                backgroundColor: STATE_META[state].color,
                boxShadow: `0 0 8px ${STATE_META[state].color}`,
              }}
            />
            {STATE_META[state].label}
          </li>
        ))}
      </ul>
    </section>
  );
}

export const DriverActionChart = memo(DriverActionChartImpl);
