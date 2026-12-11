import { memo, useEffect, useRef, useState } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { ErrorMessage } from "@/components/ErrorMessage";
import {
  CORNER_ZONE_ACCENT_COLORS,
  CORNER_ZONE_COLORS,
  CORNER_ZONE_LABEL_MIN_PX,
} from "@/constants";
import {
  cornerSpeedLabel,
  type CornerSpeedClass,
  type CornerZone,
} from "@/utils/corners";
import { TOKEN_HEX } from "@/designTokens";
import { X_SYNC_EVENT, X_SYNC_GROUP } from "./sync";

let nextChartInstanceId = 1;

function readPlotBounds(plot: uPlot): { left: number; width: number } {
  const bbox = (plot as { bbox?: { left?: number; width?: number } }).bbox;
  return {
    left: Number.isFinite(bbox?.left) ? bbox!.left! / uPlot.pxRatio : 0,
    width: Number.isFinite(bbox?.width) ? bbox!.width! / uPlot.pxRatio : 0,
  };
}

export interface ChartSeries {
  label: string;
  color: string;
  data: number[];
  scale?: string;
  width?: number;
  fill?: string;
  points?: boolean;
}

export interface ChartCornerMarker {
  label: string;
  distance: number;
}

interface Placement {
  left: string;
  width?: string;
}

/**
 * Maps a distance range onto the plot area, clipped to the visible x window.
 * Returns null when the range is entirely outside the current zoom window.
 */
function placeRange(
  from: number,
  to: number,
  range: { min: number; max: number },
  bounds: { left: number; width: number },
): Placement | null {
  const span = range.max - range.min;
  if (span <= 0) return null;

  const clampedFrom = Math.max(from, range.min);
  const clampedTo = Math.min(to, range.max);
  if (clampedTo <= clampedFrom) return null;

  const startRatio = (clampedFrom - range.min) / span;
  const endRatio = (clampedTo - range.min) / span;

  if (bounds.width > 0) {
    return {
      left: `${bounds.left + startRatio * bounds.width}px`,
      width: `${(endRatio - startRatio) * bounds.width}px`,
    };
  }

  return {
    left: `${startRatio * 100}%`,
    width: `${(endRatio - startRatio) * 100}%`,
  };
}

function placePoint(
  distance: number,
  range: { min: number; max: number },
  bounds: { left: number; width: number },
): Placement | null {
  const span = range.max - range.min;
  if (span <= 0 || distance < range.min || distance > range.max) return null;

  const ratio = (distance - range.min) / span;
  return bounds.width > 0
    ? { left: `${bounds.left + ratio * bounds.width}px` }
    : { left: `${ratio * 100}%` };
}

interface Props {
  readonly title: string;
  readonly xData: number[]; // shared x axis (distance in metres)
  readonly series: ChartSeries[];
  readonly yMin?: number;
  readonly yMax?: number;
  readonly yLabel?: string;
  readonly legendUnit?: string;
  readonly legendDecimals?: number;
  readonly distanceUnit?: string;
  readonly distanceScale?: number;
  readonly cornerMarkers?: readonly ChartCornerMarker[];
  readonly cornerZones?: readonly CornerZone[];
  /** Renders the labelled "Turns" axis strip beneath the plot. */
  readonly showCornerAxis?: boolean;
  /** Renders the bracketed speed-class labels above the plot. */
  readonly showCornerZoneLabels?: boolean;
  /** Speed classes listed in the zone key (defaults to all classes). */
  readonly cornerSpeedClasses?: readonly CornerSpeedClass[];
  readonly height?: number;
  readonly interactiveControls?: boolean;
  readonly onHoverX?: (x: number | null) => void;
  /** Programmatic x cursor for lap replay. Does not emit onHoverX. */
  readonly activeX?: number | null;
  /** Enables delta shading: positive values favor each series, negative the reference. */
  readonly deltaReferenceColor?: string;
}

const CORNER_SPEED_CLASS_ORDER: CornerSpeedClass[] = ["low", "medium", "high"];

function cornerSpeedShortLabel(speedClass: CornerSpeedClass): string {
  if (speedClass === "medium") return "Med";
  return speedClass[0]!.toUpperCase() + speedClass.slice(1);
}

interface ChartTheme {
  accent: string;
  grid: string;
  glow: string;
  bg: string;
}

export function telemetryPlotTheme(title: string): ChartTheme {
  const t = title.toLowerCase();

  if (t.includes("speed")) {
    return {
      accent: "#5aa2ff",
      grid: "#2a3c66",
      glow: "rgba(78, 151, 255, 0.28)",
      bg: "radial-gradient(circle_at_top_right,rgba(76,132,255,0.2),transparent 40%),radial-gradient(circle_at_bottom_left,rgba(0,103,255,0.12),transparent 45%),linear-gradient(180deg,rgba(12,18,34,0.95),rgba(13,17,30,0.9))",
    };
  }

  if (t.includes("throttle")) {
    return {
      accent: "#41d97a",
      grid: "#274f3a",
      glow: "rgba(65, 217, 122, 0.22)",
      bg: "radial-gradient(circle_at_top_right,rgba(42,165,92,0.22),transparent 42%),radial-gradient(circle_at_bottom_left,rgba(29,128,74,0.16),transparent 45%),linear-gradient(180deg,rgba(12,28,24,0.95),rgba(12,22,20,0.9))",
    };
  }

  if (t.includes("brake")) {
    return {
      accent: "#ff6b7f",
      grid: "#5a2d3a",
      glow: "rgba(255, 92, 118, 0.24)",
      bg: "radial-gradient(circle_at_top_right,rgba(255,87,112,0.22),transparent 40%),radial-gradient(circle_at_bottom_left,rgba(188,42,70,0.16),transparent 45%),linear-gradient(180deg,rgba(34,13,22,0.95),rgba(30,13,20,0.9))",
    };
  }

  if (t.includes("gear")) {
    return {
      accent: "#f2ca5f",
      grid: "#5a4a2a",
      glow: "rgba(242, 202, 95, 0.22)",
      bg: "radial-gradient(circle_at_top_right,rgba(242,202,95,0.2),transparent 42%),radial-gradient(circle_at_bottom_left,rgba(171,126,36,0.16),transparent 46%),linear-gradient(180deg,rgba(33,24,12,0.95),rgba(28,21,12,0.9))",
    };
  }

  if (t.includes("rpm")) {
    return {
      accent: "#b58cff",
      grid: "#473366",
      glow: "rgba(181, 140, 255, 0.24)",
      bg: "radial-gradient(circle_at_top_right,rgba(177,122,255,0.22),transparent 40%),radial-gradient(circle_at_bottom_left,rgba(106,63,173,0.16),transparent 45%),linear-gradient(180deg,rgba(24,14,37,0.95),rgba(21,14,31,0.9))",
    };
  }

  if (t.includes("delta")) {
    return {
      accent: "#62d4ff",
      grid: "#2a4f5d",
      glow: "rgba(98, 212, 255, 0.24)",
      bg: "radial-gradient(circle_at_top_right,rgba(68,199,255,0.2),transparent 42%),radial-gradient(circle_at_bottom_left,rgba(41,139,196,0.16),transparent 45%),linear-gradient(180deg,rgba(12,24,34,0.95),rgba(12,20,30,0.9))",
    };
  }

  return {
    accent: "#8ea2ff",
    grid: "#2b3963",
    glow: "rgba(142, 162, 255, 0.22)",
    bg: "radial-gradient(circle_at_top_right,rgba(80,97,220,0.16),transparent 42%),radial-gradient(circle_at_bottom_left,rgba(232,0,45,0.08),transparent 40%),linear-gradient(180deg,rgba(13,15,24,0.95),rgba(14,16,26,0.9))",
  };
}

function TelemetryChartImpl({
  title,
  xData,
  series,
  yMin,
  yMax,
  height = 180,
  interactiveControls = false,
  onHoverX,
  activeX = null,
  deltaReferenceColor,
  legendUnit,
  legendDecimals,
  distanceUnit = "m",
  distanceScale = 1,
  cornerMarkers = [],
  cornerZones = [],
  showCornerAxis = false,
  showCornerZoneLabels = false,
  cornerSpeedClasses = CORNER_SPEED_CLASS_ORDER,
}: Props) {
  const theme = telemetryPlotTheme(title);
  const chartInstanceIdRef = useRef(nextChartInstanceId++);
  const onHoverXRef = useRef(onHoverX);
  onHoverXRef.current = onHoverX;
  const suppressBroadcastRef = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const chartAreaRef = useRef<HTMLDivElement>(null);
  const plotRef = useRef<uPlot | null>(null);
  const fullRangeRef = useRef<{ min: number; max: number } | null>(null);
  const currentRangeRef = useRef<{ min: number; max: number } | null>(null);
  const [visibleRange, setVisibleRange] = useState<{
    min: number;
    max: number;
  } | null>(null);
  const [plotBounds, setPlotBounds] = useState({ left: 0, width: 0 });
  const showSeriesChips = series.length > 0;

  const broadcastScale = (min: number, max: number) => {
    if (typeof window === "undefined") return;

    window.dispatchEvent(
      new CustomEvent(X_SYNC_EVENT, {
        detail: {
          group: X_SYNC_GROUP,
          sourceId: chartInstanceIdRef.current,
          min,
          max,
        },
      }),
    );
  };

  const setXScale = (nextMin: number, nextMax: number) => {
    const plot = plotRef.current as
      | (uPlot & {
          setScale?: (k: string, v: { min: number; max: number }) => void;
        })
      | null;
    const full = fullRangeRef.current;
    if (!plot || !plot.setScale || !full) return;

    const minSpan = Math.max((full.max - full.min) / 400, 1);
    const clampedMin = Math.max(
      full.min,
      Math.min(nextMin, full.max - minSpan),
    );
    const clampedMax = Math.min(
      full.max,
      Math.max(nextMax, full.min + minSpan),
    );

    if (clampedMax - clampedMin < minSpan) {
      const center = (clampedMin + clampedMax) / 2;
      const half = minSpan / 2;
      plot.setScale("x", {
        min: Math.max(full.min, center - half),
        max: Math.min(full.max, center + half),
      });
      return;
    }

    plot.setScale("x", { min: clampedMin, max: clampedMax });
  };

  const readXScale = () => {
    const plot = plotRef.current;
    const min = plot?.scales?.x?.min;
    const max = plot?.scales?.x?.max;
    if (min == null || max == null) return currentRangeRef.current;
    return { min, max };
  };

  const zoom = (factor: number, anchor?: number) => {
    const range = readXScale();
    if (!range) return;
    const center = anchor ?? (range.min + range.max) / 2;
    const half = ((range.max - range.min) * factor) / 2;
    setXScale(center - half, center + half);
  };

  const pan = (ratio: number) => {
    const range = readXScale();
    if (!range) return;
    const span = range.max - range.min;
    const delta = span * ratio;
    setXScale(range.min + delta, range.max + delta);
  };

  const resetZoom = () => {
    const full = fullRangeRef.current;
    if (!full) return;
    setXScale(full.min, full.max);
  };

  useEffect(() => {
    if (!containerRef.current || xData.length === 0) return;

    const w = containerRef.current.clientWidth || 800;

    const opts: uPlot.Options = {
      width: w,
      height,
      title,
      cursor: {
        sync: { key: "telemetry" },
        drag: { x: true, y: false, setScale: true },
      },
      legend: deltaReferenceColor
        ? { markers: { fill: (_u, index) => series[index - 1]!.color } }
        : undefined,
      scales: {
        x: { time: false },
        y: {
          range: deltaReferenceColor
            ? (_u, min, max) => uPlot.rangeNum(Math.min(min, 0), Math.max(max, 0), 0.1, true)
            : yMin !== undefined && yMax !== undefined ? [yMin, yMax] : undefined,
        },
      },
      axes: [
        {
          stroke: "#95a3bd",
          grid: { stroke: theme.grid, width: 1 },
          ticks: { stroke: theme.grid },
          values: (_u, vals) =>
            vals.map((v) => {
              const displayed = v * distanceScale;
              const formatted =
                Math.abs(displayed) >= 100
                  ? Math.round(displayed).toString()
                  : displayed.toFixed(1);
              return `${formatted} ${distanceUnit}`;
            }),
        },
        {
          stroke: "#95a3bd",
          grid: { stroke: theme.grid, width: 1 },
          ticks: { stroke: theme.grid },
        },
      ],
      series: [
        {
          label: `Dist (${distanceUnit})`,
          value: (_u: uPlot, rawValue: number | null) => {
            if (rawValue == null || !Number.isFinite(rawValue)) return "-";
            const displayed = rawValue * distanceScale;
            const formatted =
              Math.abs(displayed) >= 100
                ? Math.round(displayed).toString()
                : displayed.toFixed(1);
            return `${formatted} ${distanceUnit}`;
          },
        },
        ...series.map((s) => ({
          label: s.label,
          stroke: s.color,
          width: s.width ?? 1.8,
          fill: deltaReferenceColor
            ? (u: uPlot) => {
                const { top, height } = u.bbox;
                const zero = Math.max(0, Math.min(1, (u.valToPos(0, s.scale ?? "y", true) - top) / height));
                const gradient = u.ctx.createLinearGradient(0, top, 0, top + height);
                gradient.addColorStop(0, `${s.color}33`);
                gradient.addColorStop(zero, `${s.color}33`);
                gradient.addColorStop(zero, `${deltaReferenceColor}33`);
                gradient.addColorStop(1, `${deltaReferenceColor}33`);
                return gradient;
              }
            : s.fill,
          fillTo: deltaReferenceColor ? 0 : undefined,
          points: { show: s.points ?? false },
          scale: s.scale ?? "y",
          value: (_u: uPlot, rawValue: number | null) => {
            if (rawValue == null || !Number.isFinite(rawValue)) return "-";
            const decimals =
              typeof legendDecimals === "number"
                ? Math.max(0, legendDecimals)
                : Math.abs(rawValue) >= 100
                  ? 0
                  : 1;
            const rounded =
              decimals === 0
                ? Math.round(rawValue).toString()
                : rawValue.toFixed(decimals);
            return legendUnit ? `${rounded} ${legendUnit}` : rounded;
          },
        })),
      ],
      hooks: deltaReferenceColor
        ? {
            drawAxes: [(u) => {
              const { left, width, top, height } = u.bbox;
              const y = u.valToPos(0, "y", true);
              if (!Number.isFinite(y) || y < top || y > top + height) return;
              u.ctx.save();
              u.ctx.strokeStyle = TOKEN_HEX.fg;
              u.ctx.globalAlpha = 0.7;
              u.ctx.lineWidth = uPlot.pxRatio;
              u.ctx.beginPath();
              u.ctx.moveTo(left, y);
              u.ctx.lineTo(left + width, y);
              u.ctx.stroke();
              u.ctx.restore();
            }],
          }
        : undefined,
    };

    const data: uPlot.AlignedData = [
      new Float64Array(xData),
      ...series.map((s) => new Float64Array(s.data)),
    ];

    const full = {
      min: xData[0] ?? 0,
      max: xData[xData.length - 1] ?? 0,
    };
    fullRangeRef.current = full;

    plotRef.current?.destroy();
    const nextPlot = new uPlot(opts, data, containerRef.current);
    plotRef.current = nextPlot;

    if (currentRangeRef.current) {
      setXScale(currentRangeRef.current.min, currentRangeRef.current.max);
    } else {
      currentRangeRef.current = full;
      setVisibleRange(full);
    }
    setPlotBounds(readPlotBounds(nextPlot));

    const onSetScale = () => {
      const range = readXScale();
      if (!range) return;

      currentRangeRef.current = range;
      setVisibleRange(range);
      if (!suppressBroadcastRef.current) {
        broadcastScale(range.min, range.max);
      }
    };

    const onSetCursor = (u: uPlot) => {
      const notify = onHoverXRef.current;
      if (!notify) return;

      const idx = u.cursor?.idx;
      if (idx == null || idx < 0 || idx >= xData.length) {
        notify(null);
        return;
      }

      const x = xData[idx];
      notify(Number.isFinite(x) ? x : null);
    };

    if (nextPlot.hooks) {
      nextPlot.hooks.setScale = [
        ...(nextPlot.hooks.setScale ?? []),
        onSetScale,
      ];
      nextPlot.hooks.setCursor = [
        ...(nextPlot.hooks.setCursor ?? []),
        onSetCursor,
      ];
    }

    return () => {
      onHoverXRef.current?.(null);
      plotRef.current?.destroy();
      plotRef.current = null;
    };
  }, [
    xData,
    series,
    height,
    title,
    yMin,
    yMax,
    legendUnit,
    legendDecimals,
    distanceUnit,
    distanceScale,
    theme.grid,
    deltaReferenceColor,
  ]);

  // Keep x-axis zoom/pan synchronized across telemetry charts.
  useEffect(() => {
    if (typeof window === "undefined") return;

    const onSync = (event: Event) => {
      const customEvent = event as CustomEvent<{
        group: string;
        sourceId: number;
        min: number;
        max: number;
      }>;

      const payload = customEvent.detail;
      if (!payload || payload.group !== X_SYNC_GROUP) return;
      if (payload.sourceId === chartInstanceIdRef.current) return;

      suppressBroadcastRef.current = true;
      try {
        setXScale(payload.min, payload.max);
      } finally {
        suppressBroadcastRef.current = false;
      }
    };

    window.addEventListener(X_SYNC_EVENT, onSync);
    return () => {
      window.removeEventListener(X_SYNC_EVENT, onSync);
    };
  }, []);

  useEffect(() => {
    if (activeX === null || !Number.isFinite(activeX)) return;
    const plot = plotRef.current;
    if (!plot) return;
    if (typeof plot.valToPos !== "function" || typeof plot.setCursor !== "function") {
      return;
    }
    const left = plot.valToPos(activeX, "x", false);
    if (!Number.isFinite(left)) return;
    // fireHook false: a programmatic cursor must not seek via onHoverX (that pauses replay).
    plot.setCursor({ left, top: 0 }, false);
  }, [activeX, xData]);

  // Resize observer
  useEffect(() => {
    if (!containerRef.current) return;
    const ro = new ResizeObserver(([entry]) => {
      if (entry && plotRef.current) {
        plotRef.current.setSize({ width: entry.contentRect.width, height });
        setPlotBounds(readPlotBounds(plotRef.current));
      }
    });
    ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, [height]);

  // Double-click resets the current zoom window.
  useEffect(() => {
    const el = chartAreaRef.current;
    if (!el) return;

    const onDoubleClick = () => {
      resetZoom();
    };

    el.addEventListener("dblclick", onDoubleClick);
    return () => {
      el.removeEventListener("dblclick", onDoubleClick);
    };
  });

  if (xData.length === 0) {
    return (
      <div
        style={{ height }}
        className="rounded-sm border border-panel bg-surface shadow-[0_14px_36px_rgba(0,0,0,0.24)]"
      >
        <ErrorMessage message="No data found" variant="empty" />
      </div>
    );
  }

  return (
    <div
      className="overflow-hidden rounded-sm border border-panel bg-surface shadow-[0_14px_36px_rgba(0,0,0,0.26)] ring-1 ring-white/5 [&_.u-title]:px-3 [&_.u-title]:pt-2.5 [&_.u-title]:pb-1 [&_.u-title]:text-small [&_.u-title]:font-black [&_.u-title]:uppercase [&_.u-title]:tracking-caps [&_.u-title]:text-fg/90 [&_.u-legend]:mx-3 [&_.u-legend]:mb-2 [&_.u-legend]:rounded-sm [&_.u-legend]:border [&_.u-legend]:border-panel/80 [&_.u-legend]:bg-black/20 [&_.u-legend]:px-2 [&_.u-legend]:py-1 [&_.u-legend]:text-small [&_.u-legend]:font-medium [&_.u-legend_.u-label]:pr-2 [&_.u-legend_.u-value]:inline-block [&_.u-legend_.u-value]:min-w-[84px] [&_.u-legend_.u-value]:text-right [&_.u-legend_.u-value]:font-mono [&_.u-legend_.u-value]:[font-variant-numeric:tabular-nums] [&_.u-axis]:text-caption [&_.u-axis]:text-muted [&_.u-cursor-x]:bg-fg/30 [&_.u-cursor-y]:bg-fg/25"
      style={{
        boxShadow: `0 14px 36px rgba(0,0,0,0.26), inset 0 1px 0 rgba(255,255,255,0.04), 0 0 0 1px ${theme.glow}`,
      }}
    >
      {interactiveControls && (
        <div
          className="flex items-center gap-1 border-b border-panel px-2 py-1.5"
          style={{
            background: `linear-gradient(90deg, rgba(18,20,31,0.95), rgba(14,16,24,0.9)), ${theme.bg}`,
          }}
        >
          <span className="text-tiny font-bold uppercase tracking-widest text-muted">
            Zoom
          </span>
          <button
            type="button"
            onClick={() => pan(-0.2)}
            className="h-6 w-6 rounded-sm border border-panel/80 bg-black/20 text-small text-fg/80 transition-colors hover:border-fg/60 hover:text-fg"
            title="Pan left"
            aria-label="Pan left"
          >
            ←
          </button>
          <button
            type="button"
            onClick={() => zoom(0.82)}
            className="h-6 w-6 rounded-sm border border-panel/80 bg-black/20 text-small text-fg/80 transition-colors hover:border-fg/60 hover:text-fg"
            title="Zoom in"
            aria-label="Zoom in"
          >
            +
          </button>
          <button
            type="button"
            onClick={() => zoom(1.22)}
            className="h-6 w-6 rounded-sm border border-panel/80 bg-black/20 text-small text-fg/80 transition-colors hover:border-fg/60 hover:text-fg"
            title="Zoom out"
            aria-label="Zoom out"
          >
            −
          </button>
          <button
            type="button"
            onClick={() => pan(0.2)}
            className="h-6 w-6 rounded-sm border border-panel/80 bg-black/20 text-small text-fg/80 transition-colors hover:border-fg/60 hover:text-fg"
            title="Pan right"
            aria-label="Pan right"
          >
            →
          </button>
          <button
            type="button"
            onClick={resetZoom}
            className="ml-1 h-6 rounded-sm border border-panel/80 bg-black/20 px-2 text-tiny font-bold uppercase tracking-widest text-fg/80 transition-colors hover:border-fg/60 hover:text-fg"
            title="Reset zoom"
            aria-label="Reset zoom"
          >
            Reset
          </button>

          {showSeriesChips && (
            <div className="ml-2 hidden items-center gap-1 lg:flex">
              {series.map((line, idx) => (
                <span
                  key={`${line.label}-${idx}`}
                  className="inline-flex items-center gap-1 rounded-sm border border-panel/90 bg-track/80 px-1.5 py-0.5 text-tiny font-bold uppercase tracking-widest text-fg/85"
                  style={{ boxShadow: `inset 0 0 0 1px ${line.color}33` }}
                  title={`${line.label} series`}
                >
                  <span
                    className="h-1.5 w-3 rounded-full"
                    style={{
                      backgroundColor: line.color,
                      boxShadow: `0 0 8px ${line.color}`,
                    }}
                  />
                  {line.label}
                </span>
              ))}
            </div>
          )}

          <span className="ml-auto hidden text-tiny text-muted sm:inline">
            Drag to zoom window · double-click reset
          </span>
        </div>
      )}

      {!interactiveControls && showSeriesChips && (
        <div className="flex flex-wrap items-center gap-1 border-b border-panel/80 bg-black/15 px-2 py-1.5">
          {series.map((line, idx) => (
            <span
              key={`${line.label}-${idx}`}
              className="inline-flex items-center gap-1 rounded-sm border border-panel/90 bg-track/80 px-1.5 py-0.5 text-tiny font-bold uppercase tracking-widest text-fg/85"
              style={{ boxShadow: `inset 0 0 0 1px ${line.color}33` }}
              title={`${line.label} series`}
            >
              <span
                className="h-1.5 w-3 rounded-full"
                style={{
                  backgroundColor: line.color,
                  boxShadow: `0 0 8px ${line.color}`,
                }}
              />
              {line.label}
            </span>
          ))}
        </div>
      )}

      {visibleRange && showCornerZoneLabels && cornerZones.length > 0 && (
        <div className="border-t border-panel/70 bg-black/25">
          <div className="flex flex-wrap items-center gap-1 px-2 py-1">
            {cornerSpeedClasses.map((speedClass) => (
              <span
                key={speedClass}
                className="inline-flex items-center gap-1 rounded-sm border border-panel/80 bg-track/80 px-1.5 py-0.5 text-micro font-black uppercase tracking-widest text-fg/80"
                title={cornerSpeedLabel(speedClass)}
              >
                <span
                  className="h-2 w-2 rounded-sm"
                  style={{ background: CORNER_ZONE_ACCENT_COLORS[speedClass] }}
                />
                {cornerSpeedLabel(speedClass)}
              </span>
            ))}
          </div>
          <div className="relative h-4">
            {cornerZones.map((zone) => {
              const placement = placeRange(
                zone.startDistance,
                zone.endDistance,
                visibleRange,
                plotBounds,
              );
              if (!placement) return null;
              const widthPx = placement.width?.endsWith("px")
                ? parseFloat(placement.width)
                : 0;
              const showText = widthPx >= CORNER_ZONE_LABEL_MIN_PX;

              return (
                <div
                  key={`${zone.key}-label`}
                  className="pointer-events-none absolute bottom-0 top-0 flex items-center justify-center overflow-hidden border-b-2"
                  style={{
                    ...placement,
                    background: CORNER_ZONE_COLORS[zone.speedClass],
                    borderBottomColor: CORNER_ZONE_ACCENT_COLORS[zone.speedClass],
                  }}
                  title={cornerSpeedLabel(zone.speedClass)}
                >
                  {showText && (
                    <span className="whitespace-nowrap text-micro font-bold uppercase leading-3 tracking-widest text-fg/75">
                      {cornerSpeedShortLabel(zone.speedClass)}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div ref={chartAreaRef} className="relative">
        {visibleRange && cornerZones.length > 0 && (
          <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
            {cornerZones.map((zone) => {
              const placement = placeRange(
                zone.startDistance,
                zone.endDistance,
                visibleRange,
                plotBounds,
              );
              if (!placement) return null;

              return (
                <div
                  key={zone.key}
                  className="absolute bottom-0 top-0"
                  style={{
                    ...placement,
                    background: CORNER_ZONE_COLORS[zone.speedClass],
                  }}
                />
              );
            })}
          </div>
        )}
        <div
          className="relative z-[1]"
          ref={containerRef}
          style={{ background: theme.bg }}
        />
      </div>

      {visibleRange && showCornerAxis && cornerMarkers.length > 0 && (
        <div className="relative h-6 border-t border-panel/80 bg-black/30">
          <span className="pointer-events-none absolute left-2 top-0 text-micro font-bold uppercase leading-6 tracking-caps text-muted">
            Turns
          </span>
          {cornerMarkers.map((corner) => {
            const placement = placePoint(
              corner.distance,
              visibleRange,
              plotBounds,
            );
            if (!placement) return null;

            return (
              <span
                key={`${corner.label}-${corner.distance}`}
                className="pointer-events-none absolute top-0 -translate-x-1/2 text-tiny font-bold leading-6 text-fg/85"
                style={placement}
              >
                <span className="absolute left-1/2 top-1 h-1 w-1 -translate-x-1/2 rounded-full bg-white/70" />
                {corner.label}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Memoized: the Telemetry page re-renders on every chart hover move, and the
// charts' props are all stable between those renders.
export const TelemetryChart = memo(TelemetryChartImpl);
