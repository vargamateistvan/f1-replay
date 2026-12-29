import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUp, ChevronDown, ChevronUp, Cloud, CloudRain, Droplets, Thermometer, ThermometerSun, Wind } from "lucide-react";
import type { Driver, Stint } from "@/api/types";
import {
  COMPOUND_COLORS,
  COMPOUND_HARD_LIGHT_COLOR,
  COMPOUND_LETTERS,
  FLAG_COLORS,
  PIT_MARKER_COLOR,
  PIT_WINDOW_COLOR,
  RING_CARDINAL_LABEL_RADIUS,
  RING_CENTER_TELEMETRY_WIDTH,
  RING_CENTER_TELEMETRY_HEIGHT,
  RING_CENTER_TELEMETRY_Y,
  RING_CENTER_TELEMETRY_SCALE,
  RING_CENTER_TELEMETRY_SHIFT,
  RING_CENTER_FOCUS_SHIFT,
  RING_CENTER_GUIDANCE_SHIFT,
  RING_CENTER_EXPANDED_TELEMETRY_HEIGHT,
  RING_CENTER_EXPANDED_TELEMETRY_Y,
  RING_CENTER_EXPANDED_FOCUS_SHIFT,
  RING_GAP_TREND_DURATION_MS,
  RING_GAP_TREND_SEEK_MS,
  SAFETY_CAR_NUMBERS,
  TRACK_PIT_CAR_SCALE,
} from "@/constants";
import type { PitLaneStatus, TimingSectorFlags } from "@/timeline/raceControl";
import { FONT_FAMILIES, TOKEN_HEX } from "@/designTokens";
import { trackEvent } from "@/lib/analytics";
import { formatSessionElapsedTime } from "@/components/CommentaryPanels/commentaryList";
import { teamColor } from "@/utils/color";
import { forwardSpan, ringPoint, wrapFraction } from "@/utils/lapProgress";
import { PIT_CONDITION_LABEL, type PitLossCondition } from "@/utils/pitRejoin";
import { SPECIAL_TRACK_VEHICLES } from "../TrackMap/layers/specialVehicles";
import { PitAccessLight } from "../TrackMap/layers/PitAccessLight";
import { mapBackgroundColor } from "../TrackMap/trackMapFormat";
import {
  displayArc,
  fromTimeFraction,
  signedTimeDelta,
  timeArc,
  toDisplay,
  type RingCarLayout,
  type RingModel,
  type RingScale,
} from "./ringModel";

export const RING_TRACK_WIDTH = 14;
const RING_WIDTH = RING_TRACK_WIDTH;
const PIT_WIDTH = 6;
const FONT = "Inter, sans-serif";
const MONO = FONT_FAMILIES.mono.join(", ");
const PANEL = "rgb(var(--color-panel))";

function formatCenterGap(gap: string | null): string {
  if (gap === "LEAD") return "LEADER";
  return gap ?? "—";
}

type GapTrend = "gaining" | "losing";
type GapSide = "ahead" | "behind";
type GapSample = { neighbour: number | null; seconds: number | null };

function useGapTrends(
  sessionKey: number | null,
  time: number,
  driver: number | null,
  ahead: GapSample,
  behind: GapSample,
) {
  const [trends, setTrends] = useState<Partial<Record<GapSide, GapTrend>>>({});
  const previous = useRef<{ sessionKey: number | null; time: number; driver: number | null; ahead: GapSample; behind: GapSample } | null>(null);
  const timers = useRef<Partial<Record<GapSide, number>>>({});
  const { neighbour: aheadNeighbour, seconds: aheadSeconds } = ahead;
  const { neighbour: behindNeighbour, seconds: behindSeconds } = behind;

  useEffect(() => {
    const current = {
      sessionKey, time, driver,
      ahead: { neighbour: aheadNeighbour, seconds: aheadSeconds },
      behind: { neighbour: behindNeighbour, seconds: behindSeconds },
    };
    const last = previous.current;
    previous.current = current;
    const seek = !last || last.sessionKey !== sessionKey || last.driver !== driver ||
      time < last.time || time - last.time > RING_GAP_TREND_SEEK_MS;

    for (const side of ["ahead", "behind"] as const) {
      const sample = current[side];
      const prior = last?.[side];
      const reset = seek || sample.neighbour === null || sample.neighbour !== prior?.neighbour ||
        sample.seconds === null || prior?.seconds == null;
      if (reset) {
        window.clearTimeout(timers.current[side]);
        delete timers.current[side];
        setTrends((old) => old[side] ? { ...old, [side]: undefined } : old);
      } else if (sample.seconds !== null && prior?.seconds != null && sample.seconds !== prior.seconds) {
        const gaining = side === "ahead" ? sample.seconds < prior.seconds : sample.seconds > prior.seconds;
        setTrends((old) => ({ ...old, [side]: gaining ? "gaining" : "losing" }));
        window.clearTimeout(timers.current[side]);
        timers.current[side] = window.setTimeout(() => {
          setTrends((old) => ({ ...old, [side]: undefined }));
          delete timers.current[side];
        }, RING_GAP_TREND_DURATION_MS);
      }
    }
  }, [sessionKey, time, driver, aheadNeighbour, aheadSeconds, behindNeighbour, behindSeconds]);

  useEffect(() => () => {
    for (const timer of Object.values(timers.current)) window.clearTimeout(timer);
  }, []);

  return trends;
}

interface RingFrame {
  cx: number;
  cy: number;
  r: number;
}

/** Text rotated to follow the ring at dial position `d`, kept upright. */
function tangentRotation(d: number): number {
  const deg = d * 360;
  return d > 0.25 && d < 0.75 ? deg + 180 : deg;
}

/** Dark text on light team colours (Haas white, McLaren papaya), white otherwise. */
function labelTextColor(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return "#ffffff";
  const n = parseInt(m[1]!, 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.62 ? "#111318" : "#ffffff";
}

function compoundBadgeColor(compound: Stint["compound"], lightMode: boolean): string {
  return lightMode && compound === "HARD"
    ? COMPOUND_HARD_LIGHT_COLOR
    : COMPOUND_COLORS[compound];
}

/** Cardinal labels around the dial, in the same fixed orientation as a map. */
export const RingCardinalDirections = memo(function RingCardinalDirections({
  cx,
  cy,
  rotationDeg,
  lightMode,
}: Pick<RingFrame, "cx" | "cy"> & { rotationDeg: number; lightMode: boolean }) {
  const color = lightMode ? "#2a3246" : "#d4dbee";
  const labels = [
    { direction: "N", fraction: 0 },
    { direction: "E", fraction: 0.25 },
    { direction: "S", fraction: 0.5 },
    { direction: "W", fraction: 0.75 },
  ] as const;
  return (
    <g role="group" aria-label="Cardinal directions" data-testid="ring-cardinal-directions">
      {labels.map(({ direction, fraction }) => {
        const point = ringPoint(
          cx,
          cy,
          RING_CARDINAL_LABEL_RADIUS,
          fraction + rotationDeg / 360,
        );
        return (
          <text
            key={direction}
            data-direction={direction}
            x={point.x}
            y={point.y}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={8}
            fill={direction === "N" ? TOKEN_HEX.f1red : color}
            fontFamily={FONT}
            fontWeight="900"
            letterSpacing="0.08em"
          >
            {direction}
          </text>
        );
      })}
    </g>
  );
});

/** The ring, sector flag tints, sector bars + labels, corner ticks and the finish line. */
export const RingTrack = memo(function RingTrack({
  cx,
  cy,
  r,
  model,
  scale,
  timingSectorFlags,
  showCornerNumbers,
  patternId,
  lightMode,
}: RingFrame & {
  model: RingModel;
  scale: RingScale;
  timingSectorFlags: TimingSectorFlags | null;
  showCornerNumbers: boolean;
  patternId: string;
  lightMode: boolean;
}) {
  const [b2, b3] = model.sectorBoundaries;
  const sectors: { n: 1 | 2 | 3; from: number; to: number }[] = [
    { n: 1, from: 0, to: b2 },
    { n: 2, from: b2, to: b3 },
    { n: 3, from: b3, to: 1 },
  ];
  const tickColor = lightMode ? "#5b6478" : "#8d97ad";
  const labelColor = lightMode ? "#2a3246" : "#d4dbee";
  const inner = r - RING_WIDTH / 2;
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill="none" stroke={lightMode ? "#aebad0" : "#3a4356"} strokeWidth={RING_WIDTH + 2} />
      <circle cx={cx} cy={cy} r={r} fill="none" stroke={lightMode ? "#d7e0f0" : "#232a37"} strokeWidth={RING_WIDTH} />
      {sectors.map(({ n, from, to }) => {
        const flag = timingSectorFlags?.[n];
        if (!flag || flag === "CLEAR" || flag === "GREEN") return null;
        return (
          <path
            key={`flag-${n}`}
            d={displayArc(scale, cx, cy, r, from, to)}
            fill="none"
            stroke={FLAG_COLORS[flag] ?? FLAG_COLORS.CLEAR}
            strokeWidth={RING_WIDTH}
            opacity={0.55}
          />
        );
      })}
      {model.corners.map((c) => {
        const d = toDisplay(scale, c.fraction);
        const a = ringPoint(cx, cy, inner + 1, d);
        const b = ringPoint(cx, cy, inner + 5, d);
        const t = ringPoint(cx, cy, inner - 7, d);
        return (
          <g key={`corner-${c.label}`}>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={tickColor} strokeWidth={1.4} />
            {showCornerNumbers && (
              <text
                x={t.x}
                y={t.y}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize={6}
                fill={tickColor}
                fontFamily={FONT}
                fontWeight="800"
              >
                {c.label}
              </text>
            )}
          </g>
        );
      })}
      {[b2, b3].map((f, i) => {
        const d = toDisplay(scale, f);
        const a = ringPoint(cx, cy, inner - 3, d);
        const b = ringPoint(cx, cy, r + RING_WIDTH / 2 + 3, d);
        return (
          <line
            key={`boundary-${i}`}
            x1={a.x}
            y1={a.y}
            x2={b.x}
            y2={b.y}
            stroke="#9aa4be"
            strokeWidth={2.5}
            strokeLinecap="round"
            opacity={0.85}
          />
        );
      })}
      {sectors.map(({ n, from, to }) => {
        const d = toDisplay(scale, from + forwardSpan(from, to === 1 ? 0 : to) / 2);
        const p = ringPoint(cx, cy, inner - (showCornerNumbers ? 16 : 9), d);
        return (
          <text
            key={`sector-${n}`}
            x={p.x}
            y={p.y}
            textAnchor="middle"
            dominantBaseline="middle"
            transform={`rotate(${tangentRotation(d).toFixed(1)} ${p.x.toFixed(1)} ${p.y.toFixed(1)})`}
            fontSize={8}
            fill={labelColor}
            opacity={0.75}
            fontFamily={FONT}
            fontWeight="900"
            letterSpacing="0.08em"
          >
            S{n}
          </text>
        );
      })}
      {/* Start/finish at 12 o'clock. */}
      <rect
        x={cx - 3}
        y={cy - r - RING_WIDTH / 2 - 2}
        width={6}
        height={RING_WIDTH + 4}
        fill={`url(#${patternId})`}
        stroke={lightMode ? "#111318" : "#f2f4fb"}
        strokeWidth={0.8}
      />
    </g>
  );
});

/** Inner pit-lane arc between pit entry and exit, joined to the ring. */
export const RingPitLane = memo(function RingPitLane({
  cx,
  cy,
  r,
  ringR,
  model,
  scale,
  lightMode,
  pitLaneStatus,
}: RingFrame & { ringR: number; model: RingModel; scale: RingScale; lightMode: boolean; pitLaneStatus?: PitLaneStatus | null }) {
  const color = pitLaneStatus?.lane === "closed" ? TOKEN_HEX.red : pitLaneStatus?.lane === "open" ? TOKEN_HEX.green : lightMode ? "#b7c2d8" : "#2c3444";
  const labelColor = lightMode ? "#4b5468" : "#8d97ad";
  if (!model.pit) {
    // No baked pit lane: cars in the pits still drop to the inner circle.
    if (model.unitsPerMetre == null) return null;
    return <circle cx={cx} cy={cy} r={r} fill="none" stroke={color} strokeWidth={1.2} strokeDasharray="3 4" />;
  }
  const { entry, exit } = model.pit;
  const mid = toDisplay(scale, entry + forwardSpan(entry, exit) / 2);
  const join = (f: number) => {
    const d = toDisplay(scale, f);
    const a = ringPoint(cx, cy, ringR - RING_WIDTH / 2, d);
    const b = ringPoint(cx, cy, r, d);
    return <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color} strokeWidth={PIT_WIDTH * 0.6} strokeLinecap="round" />;
  };
  // Outside the arc: pit cars' dots sit on it and their labels go inward.
  const label = ringPoint(cx, cy, r + PIT_WIDTH + 3, mid);
  return (
    <g>
      {join(entry)}
      {join(exit)}
      <path
        d={displayArc(scale, cx, cy, r, entry, exit)}
        fill="none"
        stroke={color}
        strokeWidth={PIT_WIDTH}
        strokeLinecap="round"
      />
      {(["entry", "exit"] as const).map((part) => {
        const state = pitLaneStatus?.[part];
        if (!state || state === "unknown") return null;
        const point = ringPoint(cx, cy, r, toDisplay(scale, part === "entry" ? entry : exit));
        return (
          <PitAccessLight key={part} part={part} state={state} x={point.x} y={point.y} />
        );
      })}
      <text
        x={label.x}
        y={label.y}
        textAnchor="middle"
        dominantBaseline="middle"
        transform={`rotate(${tangentRotation(mid).toFixed(1)} ${label.x.toFixed(1)} ${label.y.toFixed(1)})`}
        fontSize={7}
        fill={labelColor}
        fontFamily={FONT}
        fontWeight="900"
        letterSpacing="0.2em"
      >
        PIT LANE
      </text>
    </g>
  );
});

export interface RingStatus {
  label: string;
  color: string;
}

/** Optional key for the ring's gap labels, pit window and hover interaction. */
export function RingLegend() {
  return (
    <aside
      role="note"
      aria-label="Ring view legend"
      className="w-64 rounded-sm border border-fg/15 bg-track/95 p-2.5 text-fg shadow-lg backdrop-blur"
    >
      <div className="mb-1.5 text-tiny font-black uppercase tracking-eyebrow">Ring view key</div>
      <ul className="space-y-1.5 text-caption leading-snug">
        <li>
          <strong>Gap labels:</strong> + behind, − ahead of the focused driver. <strong>+1L · +2.4s</strong> shows
          lap deficit and timing gap when available.
        </li>
        <li>
          <strong className="text-purple-fg">Purple band:</strong> pit-loss window; the lighter section ahead marks
          cars that would drop behind if they pitted.
        </li>
        <li>
          <strong className="text-orange-fg">Orange ticks:</strong> alternate pit loss for Green, VSC or Safety Car
          conditions.
        </li>
        <li>
          <strong>Compare:</strong> hover another car with a driver focused to see their on-track time gap. Requires
          time spacing.
        </li>
      </ul>
    </aside>
  );
}

/** Centre dashboard for lap context, focused-driver data, weather and tyre guidance. */
export function RingCenter({
  cx,
  cy,
  lapLabel,
  countdownMs,
  status,
  reference,
  focusInfo = null,
  telemetry = null,
  weather = null,
  tyreGuidance = null,
  sessionKey,
  gapTime,
  lightMode,
}: {
  cx: number;
  cy: number;
  lapLabel: string | null;
  countdownMs: number | null;
  status: RingStatus | null;
  reference: { title: string };
  sessionKey: number | null;
  gapTime: number;
  telemetry?: ReactNode;
  focusInfo?: {
    number: number;
    acronym: string;
    position: number | null;
    color: string;
    gapAhead: string | null;
    gapBehind: string | null;
    aheadNeighbour: number | null;
    behindNeighbour: number | null;
    aheadAcronym: string | null;
    behindAcronym: string | null;
    aheadColor: string;
    behindColor: string;
    aheadSeconds: number | null;
    behindSeconds: number | null;
    compound: Stint["compound"] | null;
    tyreAge: number | null;
    speed: string | null;
  } | null;
  weather?: {
    track: string;
    air: string;
    humidity: string;
    /** 0–100, drives the humidity bar. */
    humidityPct: number;
    wind: string;
    /** Meteorological direction the wind blows from, degrees clockwise from north. */
    windDeg: number;
    raining: boolean;
  } | null;
  tyreGuidance?: {
    suggested: Stint["compound"];
    fastest: Stint["compound"] | null;
  } | null;
  lightMode: boolean;
}) {
  const gapTrends = useGapTrends(sessionKey, gapTime, focusInfo?.number ?? null,
    { neighbour: focusInfo?.aheadNeighbour ?? null, seconds: focusInfo?.aheadSeconds ?? null },
    { neighbour: focusInfo?.behindNeighbour ?? null, seconds: focusInfo?.behindSeconds ?? null });
  const fg = "rgb(var(--color-fg))";
  const muted = "rgb(var(--color-muted))";
  const trendColor = (side: GapSide) => gapTrends[side] ? `rgb(var(--color-${gapTrends[side] === "gaining" ? "green" : "red"}-fg))` : fg;
  const chipW = status ? Math.max(34, status.label.length * 5.4 + 12) : 0;
  const centerLabel = lapLabel ?? (countdownMs === null
    ? null
    : formatSessionElapsedTime(Math.max(0, countdownMs)));
  const hasHeader = centerLabel !== null;
  const expanded = !hasHeader;
  const telemetryHeight = expanded ? RING_CENTER_EXPANDED_TELEMETRY_HEIGHT : RING_CENTER_TELEMETRY_HEIGHT;
  const telemetryY = expanded ? RING_CENTER_EXPANDED_TELEMETRY_Y : RING_CENTER_TELEMETRY_Y;
  const focusShift = expanded ? RING_CENTER_EXPANDED_FOCUS_SHIFT : RING_CENTER_FOCUS_SHIFT;
  const weatherY = expanded ? -39 : -7;
  const weatherTileHeight = expanded ? 50 : 34;
  const weatherBottomY = weatherY + weatherTileHeight + 4;
  const weatherBottomHeight = 67 - weatherBottomY;
  // Race layout with the HUD embedded: header + tiles must fit between the
  // divider and the telemetry box, so the rows tighten up.
  const compactTelemetry = !!telemetry && !expanded;
  const chipY = compactTelemetry ? 3 : 2;
  const chipH = compactTelemetry ? 10 : 12;
  const headerY = chipY + chipH / 2;
  const tilesY = compactTelemetry ? 16 : 17;
  const gapTileH = compactTelemetry ? 18 : 22;
  const gapLabelY = tilesY + 5.5;
  const gapValueY = compactTelemetry ? 28.5 : 32;
  const speedRowY = 48;
  const tyreBadgeR = compactTelemetry ? 4 : 4.5;
  const posLabel = focusInfo ? (focusInfo.position == null ? "P—" : `P${focusInfo.position}`) : "";
  const posChipW = Math.max(18, posLabel.length * 5.2 + 6);
  const rainFg = "rgb(var(--color-blue-fg))";
  // Arrow shows where the wind blows to; the label keeps the compass "from" direction.
  const windFlowDeg = (weather?.windDeg ?? 0) + 180;
  const windArrowSize = 7;
  return (
    <g
      fontFamily={FONT}
      pointerEvents="none"
      data-testid="ring-center-dashboard"
      transform={`translate(0 ${-RING_CENTER_TELEMETRY_SHIFT})`}
    >
      {hasHeader && <text
        x={cx}
        y={cy - 62}
        textAnchor="middle"
        fontSize={4.5}
        fontWeight="800"
        fill={muted}
        letterSpacing="0.16em"
        dominantBaseline="middle"
      >
        {lapLabel ? "LAP" : "TIME LEFT"}
      </text>}
      {hasHeader && (
        <text
          data-testid={lapLabel ? "ring-lap-label" : "ring-countdown"}
          x={cx}
          y={cy - 46}
          textAnchor="middle"
          fontSize={20}
          fontWeight="900"
          fill={fg}
          dominantBaseline="middle"
        >
          {centerLabel}
        </text>
      )}
      {status && (
        <g>
          <rect x={cx - chipW / 2} y={cy - (expanded ? 70 : 36)} width={chipW} height={12} rx={3} fill={status.color} />
          <text
            x={cx}
            y={cy - (expanded ? 64 : 30)}
            textAnchor="middle"
            fontSize={6}
            fontWeight="900"
            fill={labelTextColor(status.color)}
            dominantBaseline="middle"
            letterSpacing="0.04em"
          >
            {status.label}
          </text>
        </g>
      )}
      <text
        x={cx}
        y={cy - (expanded ? 51 : 19)}
        textAnchor="middle"
        fontSize={5.5}
        fill={muted}
        dominantBaseline="middle"
      >
        {reference.title}
      </text>
      <line
        x1={cx - (expanded ? 67 : 72)}
        y1={cy - (expanded ? 45 : 13)}
        x2={cx + (expanded ? 67 : 72)}
        y2={cy - (expanded ? 45 : 13)}
        stroke="rgb(var(--color-surface))"
        strokeWidth={0.6}
      />
      {focusInfo ? (
        <g data-testid="ring-focused-driver-info" aria-label={`Focused driver ${focusInfo.acronym}`} transform={`translate(0 ${-focusShift})`}>
          <rect x={cx - 72} y={cy + chipY} width={posChipW} height={chipH} rx={2} fill={focusInfo.color} />
          <text
            x={cx - 72 + posChipW / 2}
            y={cy + headerY + 0.3}
            textAnchor="middle"
            fontSize={7}
            fontFamily={MONO}
            fill={labelTextColor(focusInfo.color)}
            fontWeight="900"
            dominantBaseline="middle"
          >
            {posLabel}
          </text>
          <text x={cx - 72 + posChipW + 5} y={cy + headerY} textAnchor="start" fontSize={compactTelemetry ? 9 : 10} fill={fg} fontWeight="900" letterSpacing="0.02em" dominantBaseline="middle">
            {focusInfo.acronym}
            <tspan dx={4} fontSize={5} fontFamily={MONO} fill={muted} fontWeight="500" letterSpacing="0">
              #{focusInfo.number}
            </tspan>
          </text>
          <g data-testid="ring-focused-tyre-row">
            {focusInfo.compound ? (
              <>
                <text x={cx + 72 - tyreBadgeR * 2 - 4} y={cy + headerY} textAnchor="end" fontSize={5} dominantBaseline="middle">
                  <tspan fill={compoundBadgeColor(focusInfo.compound, lightMode)} fontWeight="800" letterSpacing="0.02em">
                    {focusInfo.compound}
                  </tspan>
                  <tspan fill={muted}> · </tspan>
                  <tspan fill={fg} fontFamily={MONO} fontWeight="700">
                    {focusInfo.tyreAge == null ? "—" : `${focusInfo.tyreAge}L`}
                  </tspan>
                </text>
                <g role="img" aria-label={`Tyre: ${focusInfo.compound}`} transform={`translate(${cx + 72 - tyreBadgeR} ${cy + headerY})`}>
                  <circle r={tyreBadgeR} fill="none" stroke={compoundBadgeColor(focusInfo.compound, lightMode)} strokeWidth={1.5} />
                  <text y={0.3} textAnchor="middle" fontSize={4.2} fill={fg} fontWeight="900" dominantBaseline="middle">
                    {COMPOUND_LETTERS[focusInfo.compound]}
                  </text>
                </g>
              </>
            ) : (
              <text x={cx + 72} y={cy + headerY} textAnchor="end" fontSize={4.6} fill={muted} fontWeight="800" letterSpacing="0.04em" dominantBaseline="middle">
                NO TYRE DATA
              </text>
            )}
          </g>
          <g aria-label="Focused driver gaps">
            {/* Same 144-unit column as the telemetry box and the weather tiles. */}
            <rect x={cx - 72} y={cy + tilesY} width={69} height={gapTileH} rx={3} fill={PANEL} />
            <rect x={cx + 3} y={cy + tilesY} width={69} height={gapTileH} rx={3} fill={PANEL} />
            <ChevronUp x={cx - 65} y={cy + gapLabelY - 3} size={6} strokeWidth={2.6} color={muted} aria-hidden="true" />
            <text x={cx - 58} y={cy + gapLabelY} textAnchor="start" fontSize={4.5} fill={muted} fontWeight="700" letterSpacing="0.1em" dominantBaseline="middle">
              AHEAD
            </text>
            {focusInfo.aheadAcronym && <text x={cx - 10} y={cy + gapLabelY} textAnchor="end" fontSize={5.5} fill={focusInfo.aheadColor} fontWeight="800" dominantBaseline="middle">{focusInfo.aheadAcronym}</text>}
            <text x={cx - 64} y={cy + gapValueY} textAnchor="start" fontSize={compactTelemetry ? 7 : 7.5} fontFamily={MONO} fill={trendColor("ahead")} fontWeight="800" dominantBaseline="middle" aria-label={`Gap ahead: ${formatCenterGap(focusInfo.gapAhead)}${focusInfo.aheadAcronym ? `, ${focusInfo.aheadAcronym}` : ""}${gapTrends.ahead ? `, ${gapTrends.ahead}` : ""}`}>
              {formatCenterGap(focusInfo.gapAhead)}
            </text>
            {gapTrends.ahead && <text x={cx - 11} y={cy + gapValueY} textAnchor="end" fontSize={6} fill={trendColor("ahead")} dominantBaseline="middle" aria-hidden="true">{gapTrends.ahead === "gaining" ? "▲" : "▼"}</text>}
            <ChevronDown x={cx + 10} y={cy + gapLabelY - 3} size={6} strokeWidth={2.6} color={muted} aria-hidden="true" />
            <text x={cx + 17} y={cy + gapLabelY} textAnchor="start" fontSize={4.5} fill={muted} fontWeight="700" letterSpacing="0.1em" dominantBaseline="middle">
              BEHIND
            </text>
            {focusInfo.behindAcronym && <text x={cx + 65} y={cy + gapLabelY} textAnchor="end" fontSize={5.5} fill={focusInfo.behindColor} fontWeight="800" dominantBaseline="middle">{focusInfo.behindAcronym}</text>}
            <text x={cx + 11} y={cy + gapValueY} textAnchor="start" fontSize={compactTelemetry ? 7 : 7.5} fontFamily={MONO} fill={trendColor("behind")} fontWeight="800" dominantBaseline="middle" aria-label={`Gap behind: ${formatCenterGap(focusInfo.gapBehind)}${focusInfo.behindAcronym ? `, ${focusInfo.behindAcronym}` : ""}${gapTrends.behind ? `, ${gapTrends.behind}` : ""}`}>
              {formatCenterGap(focusInfo.gapBehind)}
            </text>
            {gapTrends.behind && <text x={cx + 64} y={cy + gapValueY} textAnchor="end" fontSize={6} fill={trendColor("behind")} dominantBaseline="middle" aria-hidden="true">{gapTrends.behind === "gaining" ? "▲" : "▼"}</text>}
          </g>
          {focusInfo.speed && (
            <text x={cx} y={cy + speedRowY} textAnchor="middle" fontSize={5.5} fontFamily={MONO} fill={fg} fontWeight="700" dominantBaseline="middle">
              {focusInfo.speed}
            </text>
          )}
        </g>
      ) : weather ? (
        <g data-testid="ring-center-weather" aria-label="Track weather">
          {[
            { label: "TRACK", value: weather.track, x: cx - 72, tone: "orange", Icon: Thermometer },
            { label: "AIR", value: weather.air, x: cx - 23, tone: "teal", Icon: ThermometerSun },
            { label: "HUMIDITY", value: weather.humidity, x: cx + 26, tone: "blue", Icon: Droplets },
          ].map(({ label, value, x, tone, Icon }) => (
            <g key={label} data-testid={`ring-weather-${label.toLowerCase()}`}>
              <rect x={x} y={cy + weatherY} width={46} height={weatherTileHeight} rx={3} fill={PANEL} />
              <rect x={x + 4} y={cy + weatherY} width={38} height={1.4} rx={0.7} fill={`rgb(var(--color-${tone}))`} opacity={0.6} />
              <Icon
                x={x + 5}
                y={cy + weatherY + weatherTileHeight * 0.32 - 3}
                size={6}
                strokeWidth={2}
                color={`rgb(var(--color-${tone}-fg))`}
                aria-hidden="true"
              />
              <text x={x + 13} y={cy + weatherY + weatherTileHeight * 0.32} textAnchor="start" fontSize={4.6} fill={muted} fontWeight="700" letterSpacing="0.06em" dominantBaseline="middle">
                {label}
              </text>
              <text x={x + 23} y={cy + weatherY + weatherTileHeight * (label === "HUMIDITY" ? 0.62 : 0.7)} textAnchor="middle" fontSize={9.5} fontFamily={MONO} fill={fg} fontWeight="800" dominantBaseline="middle">
                {value}
              </text>
              {label === "HUMIDITY" && Number.isFinite(weather.humidityPct) && (
                <g data-testid="ring-weather-humidity-bar">
                  <rect x={x + 6} y={cy + weatherY + weatherTileHeight - 5} width={34} height={1.6} rx={0.8} fill="rgb(var(--color-line))" />
                  <rect
                    x={x + 6}
                    y={cy + weatherY + weatherTileHeight - 5}
                    width={34 * Math.min(1, Math.max(0, weather.humidityPct / 100))}
                    height={1.6}
                    rx={0.8}
                    fill={`rgb(var(--color-${tone}))`}
                  />
                </g>
              )}
            </g>
          ))}
          <g
            data-testid="ring-weather-bottom-row"
            transform={`translate(${cx} ${cy + weatherBottomY})`}
            dominantBaseline="middle"
          >
            <rect x={-72} y={0} width={69} height={weatherBottomHeight} rx={3} fill={PANEL} />
            <rect
              x={3}
              y={0}
              width={69}
              height={weatherBottomHeight}
              rx={3}
              fill={PANEL}
              stroke={weather.raining ? "rgb(var(--color-blue-line))" : "none"}
              strokeWidth={0.6}
            />
            <Wind x={-67} y={weatherBottomHeight * 0.32 - 3} size={6} strokeWidth={2} color="rgb(var(--color-teal-fg))" aria-hidden="true" />
            <text x={-59} y={weatherBottomHeight * 0.32} fontSize={4.6} fontWeight="700" fill={muted} letterSpacing="0.06em">WIND</text>
            <circle cx={-63 + windArrowSize / 2} cy={weatherBottomHeight * 0.7} r={5.5} fill="rgb(var(--color-teal-tint))" stroke="rgb(var(--color-teal-line))" strokeWidth={0.6} aria-hidden="true" />
            <g
              data-testid="ring-weather-wind-arrow"
              transform={`rotate(${windFlowDeg} ${-63 + windArrowSize / 2} ${weatherBottomHeight * 0.7})`}
            >
              <ArrowUp
                x={-63}
                y={weatherBottomHeight * 0.7 - windArrowSize / 2}
                size={windArrowSize}
                strokeWidth={2.4}
                color="rgb(var(--color-teal-fg))"
                aria-hidden="true"
              />
            </g>
            <text x={-52} y={weatherBottomHeight * 0.7} fontSize={6.5} fontFamily={MONO} fontWeight="700" fill={fg} textAnchor="start">
              {weather.wind}
            </text>
            {weather.raining ? (
              <CloudRain
                x={8}
                y={weatherBottomHeight * 0.32 - 3}
                size={6}
                strokeWidth={2}
                color={rainFg}
                aria-hidden="true"
              />
            ) : (
              <Cloud
                x={8}
                y={weatherBottomHeight * 0.32 - 3}
                size={6}
                strokeWidth={2}
                color={muted}
                aria-hidden="true"
              />
            )}
            <text x={16} y={weatherBottomHeight * 0.32} fontSize={4.6} fontWeight="700" fill={weather.raining ? rainFg : muted} letterSpacing="0.06em">RAINFALL</text>
            {weather.raining && (
              <circle cx={12} cy={weatherBottomHeight * 0.7} r={2.2} fill={rainFg} aria-hidden="true" />
            )}
            <text
              x={weather.raining ? 18 : 11}
              y={weatherBottomHeight * 0.7}
              fill={weather.raining ? rainFg : fg}
              textAnchor="start"
              fontSize={6.5}
              fontWeight="800"
              letterSpacing="0.04em"
            >
              {weather.raining ? "RAIN" : "NO RAIN"}
            </text>
          </g>
        </g>
      ) : (
        <g data-testid="ring-center-empty" fill={muted} textAnchor="middle">
          <text x={cx} y={cy + 17} fontSize={6.5} fontWeight="800" letterSpacing="0.08em">
            SELECT A DRIVER
          </text>
          <text x={cx} y={cy + 29} fontSize={5.5}>
            Choose a car for gaps and telemetry
          </text>
        </g>
      )}
      {focusInfo && telemetry && (
        <g transform={`translate(${cx - RING_CENTER_TELEMETRY_WIDTH / 2} ${cy + telemetryY}) scale(${RING_CENTER_TELEMETRY_SCALE})`}>
          <foreignObject
            data-testid="ring-center-telemetry"
            data-ring-telemetry
            width={RING_CENTER_TELEMETRY_WIDTH / RING_CENTER_TELEMETRY_SCALE}
            height={telemetryHeight / RING_CENTER_TELEMETRY_SCALE}
            pointerEvents="auto"
          >
            <div className="h-full overflow-y-auto">
              {telemetry}
            </div>
          </foreignObject>
        </g>
      )}
      {tyreGuidance && (
        <g
          data-testid="ring-center-tyre-guidance"
          aria-label="Tyre recommendation and fastest clean lap compound"
          transform={`translate(0 ${RING_CENTER_TELEMETRY_HEIGHT - RING_CENTER_GUIDANCE_SHIFT})`}
        >
          <line
            x1={cx - 72}
            y1={cy + 67}
            x2={cx + 72}
            y2={cy + 67}
            stroke="rgb(var(--color-surface))"
            strokeWidth={0.5}
          />
          <text x={cx - 68} y={cy + 70} textAnchor="start" fontSize={4.2} fill={muted} letterSpacing="0.08em" dominantBaseline="middle">
            SUGGESTED
          </text>
          <g
            role="img"
            aria-label={`Suggested tyre: ${tyreGuidance.suggested}`}
            transform={`translate(${cx - 20} ${cy + 70})`}
          >
            <circle r={4.5} fill="none" stroke={compoundBadgeColor(tyreGuidance.suggested, lightMode)} strokeWidth={1.5} />
            <text y={0.3} textAnchor="middle" fontSize={4.2} fill={fg} fontWeight="900" dominantBaseline="middle">
              {COMPOUND_LETTERS[tyreGuidance.suggested]}
            </text>
          </g>
          <text x={cx + 5} y={cy + 70} textAnchor="start" fontSize={4.2} fill={muted} letterSpacing="0.08em" dominantBaseline="middle">
            FASTEST
          </text>
          {tyreGuidance.fastest ? (
            <g
              role="img"
              aria-label={`Fastest clean-lap tyre: ${tyreGuidance.fastest}`}
              transform={`translate(${cx + 53} ${cy + 70})`}
            >
              <circle r={4.5} fill="none" stroke={compoundBadgeColor(tyreGuidance.fastest, lightMode)} strokeWidth={1.5} />
              <text y={0.3} textAnchor="middle" fontSize={4.2} fill={fg} fontWeight="900" dominantBaseline="middle">
                {COMPOUND_LETTERS[tyreGuidance.fastest]}
              </text>
            </g>
          ) : (
            <text
              x={cx + 53}
              y={cy + 70}
              textAnchor="middle"
              fontSize={5}
              fill={muted}
              dominantBaseline="middle"
              aria-label="Fastest clean-lap tyre unavailable"
            >
              —
            </text>
          )}
        </g>
      )}
    </g>
  );
}

/**
 * Pit window for the focused car, on the ring itself: the band behind it is
 * how far it would fall if it pitted now (cars in it would pass it), the band
 * ahead how far a car ahead would fall (cars in it would drop behind it if
 * they pitted). The rejoin point carries the projected position; hatched
 * ticks show the pit loss under the other track conditions (SC, VSC, green).
 * With `inPit` the car is already in the lane: only the rejoin point is drawn.
 */
export function RingPitWindow({
  cx,
  cy,
  r,
  scale,
  carTf,
  behindTf,
  aheadTf,
  markers,
  position,
  lossS,
  inPit = false,
}: RingFrame & {
  scale: RingScale;
  /** Lap time fractions (unwrapped is fine) of the car, its rejoin point and the window's far end ahead. */
  carTf: number;
  behindTf: number;
  aheadTf: number | null;
  markers: readonly { tf: number; condition: PitLossCondition }[];
  position: number;
  lossS: number;
  inPit?: boolean;
}) {
  const bandW = RING_WIDTH + 8;
  const ghostD = fromTimeFraction(scale, wrapFraction(behindTf));
  const ghost = ringPoint(cx, cy, r, ghostD);
  const tag = ringPoint(cx, cy, r - 30, ghostD);
  const tagHalfW = inPit ? 25 : 21;
  return (
    <g pointerEvents="none" data-testid="ring-pit-window">
      {!inPit && (
        <path
          data-part="behind"
          d={timeArc(scale, cx, cy, r, behindTf, carTf)}
          fill="none"
          stroke={PIT_WINDOW_COLOR}
          strokeWidth={bandW}
          strokeOpacity={0.55}
        />
      )}
      {aheadTf !== null && (
        <path
          data-part="ahead"
          d={timeArc(scale, cx, cy, r, carTf, aheadTf)}
          fill="none"
          stroke={PIT_WINDOW_COLOR}
          strokeWidth={bandW}
          strokeOpacity={0.25}
        />
      )}
      {markers.map(({ tf, condition }) => {
        const d = fromTimeFraction(scale, wrapFraction(tf));
        const a = ringPoint(cx, cy, r - bandW / 2, d);
        const b = ringPoint(cx, cy, r + bandW / 2, d);
        const t = ringPoint(cx, cy, r + bandW / 2 + 6, d);
        return (
          <g key={condition} data-marker={condition}>
            <line
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke={PIT_MARKER_COLOR}
              strokeWidth={4}
              strokeDasharray="2 1.5"
            />
            <text
              x={t.x}
              y={t.y}
              textAnchor="middle"
              dominantBaseline="middle"
              transform={`rotate(${tangentRotation(d).toFixed(1)} ${t.x.toFixed(1)} ${t.y.toFixed(1)})`}
              fontSize={5.5}
              fontWeight="900"
              fill={PIT_MARKER_COLOR}
              fontFamily={FONT}
            >
              {PIT_CONDITION_LABEL[condition]}
            </text>
          </g>
        );
      })}
      <circle
        data-part="ghost"
        cx={ghost.x}
        cy={ghost.y}
        r={7}
        fill="none"
        stroke="#ffffff"
        strokeWidth={1.6}
        strokeDasharray="2.5 2"
      />
      <g data-part="tag" fontFamily={FONT} textAnchor="middle">
        <rect
          x={tag.x - tagHalfW}
          y={tag.y - 9}
          width={tagHalfW * 2}
          height={18}
          rx={2}
          fill={PIT_WINDOW_COLOR}
          fillOpacity={0.9}
        />
        <text
          data-part="tag-title"
          x={tag.x}
          y={tag.y - 2.5}
          fontSize={6.5}
          fontWeight="900"
          fill="#ffffff"
          dominantBaseline="middle"
        >
          {inPit ? `REJOIN P${position}` : `PIT → P${position}`}
        </text>
        <text
          data-part="tag-loss"
          x={tag.x}
          y={tag.y + 4.5}
          fontSize={5.5}
          fill="#f3e8ff"
          dominantBaseline="middle"
        >
          −{lossS.toFixed(1)}s
        </text>
      </g>
    </g>
  );
}

/** On-track time between two cars: an arc just inside the ring and a "4.000" bubble. */
export function RingGapMeasure({
  cx,
  cy,
  r,
  scale,
  fromTf,
  toTf,
  gapMs,
  lightMode,
}: RingFrame & { scale: RingScale; fromTf: number; toTf: number; gapMs: number; lightMode: boolean }) {
  const delta = signedTimeDelta(fromTf, toTf);
  const [a, b] = delta >= 0 ? [fromTf, fromTf + delta] : [fromTf + delta, fromTf];
  const arcR = r - RING_WIDTH / 2 - 5;
  const mid = fromTimeFraction(scale, wrapFraction(fromTf + delta / 2));
  const bubble = ringPoint(cx, cy, r - 34, mid);
  const fg = lightMode ? "#111318" : "#ffffff";
  const text = (gapMs / 1000).toFixed(3);
  const w = text.length * 5 + 10;
  return (
    <g pointerEvents="none" data-testid="ring-gap-measure">
      <path
        data-part="arc"
        d={timeArc(scale, cx, cy, arcR, a, b)}
        fill="none"
        stroke={fg}
        strokeWidth={2.2}
        strokeLinecap="round"
      />
      <rect
        data-part="bubble"
        x={bubble.x - w / 2}
        y={bubble.y - 8}
        width={w}
        height={16}
        rx={3}
        fill={lightMode ? "#ffffff" : "#111318"}
        stroke={fg}
        strokeWidth={0.9}
      />
      <text
        data-part="label"
        x={bubble.x}
        y={bubble.y + 0.5}
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize={8.5}
        fontWeight="800"
        fill={fg}
        fontFamily={FONT}
      >
        {text}
      </text>
    </g>
  );
}

interface RingCarsProps {
  cars: readonly RingCarLayout[];
  driverByNumber: ReadonlyMap<number, Driver>;
  focusDriver: number | null;
  /** With a focused car: cars that stay at full opacity (pit window rivals, the measured car). */
  highlightDrivers?: ReadonlySet<number>;
  gapText?: ReadonlyMap<number, string>;
  pulseDrivers?: readonly number[];
  battlingDrivers?: ReadonlySet<number>;
  activeCompounds?: ReadonlyMap<number, { compound: Stint["compound"]; age: number }>;
  safetyCarSirenOn: boolean;
  lightMode: boolean;
  showAcronym: boolean;
  showNumberInside: boolean;
  onSelectDriver?: (driverNumber: number) => void;
  /** Pointer over a car (null when it leaves): drives the gap measure. */
  onHoverDriver?: (driverNumber: number | null) => void;
}

/** Car dots with leader-lined label boxes; the focused car paints last. */
export function RingCars({ cars, focusDriver, pulseDrivers, ...rest }: RingCarsProps) {
  const pulseSet = new Set(pulseDrivers ?? []);
  const ordered = cars
    .slice()
    .sort((a, b) => (a.num === focusDriver ? 1 : 0) - (b.num === focusDriver ? 1 : 0));
  return (
    <>
      {ordered.map((car) => (
        <RingCarMarker
          key={car.num}
          {...rest}
          car={car}
          focusDriver={focusDriver}
          pulsing={pulseSet.has(car.num)}
        />
      ))}
    </>
  );
}

function RingCarMarker({
  car,
  driverByNumber,
  focusDriver,
  highlightDrivers,
  gapText,
  pulsing,
  battlingDrivers,
  activeCompounds,
  safetyCarSirenOn,
  lightMode,
  showAcronym,
  showNumberInside,
  onSelectDriver,
  onHoverDriver,
}: Omit<RingCarsProps, "cars" | "pulseDrivers"> & { car: RingCarLayout; pulsing: boolean }) {
  const { num } = car;
  const driver = driverByNumber.get(num);
  const special = SPECIAL_TRACK_VEHICLES[num];
  const sirenOn = SAFETY_CAR_NUMBERS.has(num) && safetyCarSirenOn;
  const color = special ? special.fill : teamColor(driver?.team_colour, "#ffffff");
  const focused = focusDriver === num;
  const highlighted = highlightDrivers?.has(num) ?? false;
  const hasInspection = focused || (highlightDrivers?.size ?? 0) > 0;
  const dimmed = hasInspection && !focused && !highlighted;
  const markerScale = car.inPit && !special ? TRACK_PIT_CAR_SCALE : 1;
  const r = markerScale * (showNumberInside || special ? (focused ? 8 : 6.6) : focused ? 6.5 : 5);
  const compound = activeCompounds?.get(num);
  const label = special ? special.shortLabel : (driver?.name_acronym ?? String(num));
  const gap = special ? null : (gapText?.get(num) ?? null);
  const textColor = labelTextColor(color);
  const boxW = gap ? Math.max(34, gap.length * 4.5 + 8) : 34;
  const boxH = gap ? 20 : 13;
  const boxX = car.labelX - boxW / 2;
  const boxY = car.labelY - boxH / 2;

  return (
    <g
      data-ring-driver={num}
      opacity={dimmed ? (highlightDrivers?.size ? 0.3 : 0.4) : 1}
      onClick={() => {
        trackEvent("trackmap_driver_selected", { driver_number: num, view: "ring" });
        onSelectDriver?.(num);
      }}
      onPointerEnter={onHoverDriver ? () => onHoverDriver(num) : undefined}
      onPointerLeave={onHoverDriver ? () => onHoverDriver(null) : undefined}
      style={onSelectDriver ? { cursor: "pointer" } : undefined}
    >
      {showAcronym && (
        <>
          <line
            data-ring-leader=""
            {...car.leader}
            stroke={color}
            strokeWidth={focused ? 1.2 : 0.8}
            strokeOpacity={0.55}
          />
          <g
            data-ring-label=""
            data-pit-scaled={car.inPit && !special ? "true" : undefined}
            transform={
              car.inPit && !special
                ? `translate(${car.labelX} ${car.labelY}) scale(${TRACK_PIT_CAR_SCALE}) translate(${-car.labelX} ${-car.labelY})`
                : undefined
            }
          >
            <rect
              data-ring-label-box=""
              x={boxX}
              y={boxY}
              width={boxW}
              height={boxH}
              rx={2}
              fill={color}
              stroke={focused ? (lightMode ? "#111318" : "#ffffff") : mapBackgroundColor(lightMode)}
              strokeWidth={focused ? 1.4 : 0.6}
            />
            <text
              data-ring-label-name=""
              x={car.labelX}
              y={boxY + 7}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={8.5}
              fill={textColor}
              fontFamily={FONT}
              fontWeight="900"
              letterSpacing="0.03em"
            >
              {label}
            </text>
            {gap && (
              <text
                data-ring-label-gap=""
                x={car.labelX}
                y={boxY + 15.5}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={6}
                fill={textColor}
                opacity={0.85}
                fontFamily={FONT}
                fontWeight="700"
              >
                {gap}
              </text>
            )}
          </g>
        </>
      )}
      <g data-ring-dot="" transform={`translate(${car.x.toFixed(1)},${car.y.toFixed(1)})`}>
        {battlingDrivers?.has(num) && !pulsing && (
          <circle
            r={focused ? 12 : 9}
            fill="none"
            stroke="#ffd700"
            strokeWidth={1.5}
            strokeOpacity={0.75}
            strokeDasharray="3 2"
          />
        )}
        {pulsing && (
          <circle r={6} fill="none" stroke="#ffffff" strokeWidth={1.5}>
            <animate attributeName="r" from="6" to="14" dur="0.8s" repeatCount="indefinite" />
            <animate attributeName="stroke-opacity" from="0.9" to="0" dur="0.8s" repeatCount="indefinite" />
          </circle>
        )}
        {(focused || sirenOn) && (
          <circle r={r + 2.5} fill="none" stroke={special ? special.halo : color} strokeWidth={1.5} strokeOpacity={0.6} />
        )}
        <circle
          r={r}
          fill={color}
          stroke={special ? special.stroke : "#ffffff"}
          strokeWidth={focused ? 1.6 : 1.1}
          strokeOpacity={focused ? 0.9 : 0.75}
        />
        {(showNumberInside || special) && (
          <text
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={markerScale * (special ? 4 : focused ? (num >= 10 ? 5.6 : 6.2) : 4.8)}
            fill={special ? (lightMode ? special.text : (special.textDark ?? special.text)) : "#ffffff"}
            stroke="rgba(0,0,0,0.58)"
            strokeWidth={0.6}
            paintOrder="stroke"
            fontFamily={FONT}
            fontWeight="900"
          >
            {special ? special.shortLabel : num}
          </text>
        )}
        {compound && (
          <circle
            cx={r * 0.8}
            cy={r * 0.8}
            r={focused ? 2.5 : 2}
            fill={COMPOUND_COLORS[compound.compound]}
            stroke={mapBackgroundColor(lightMode)}
            strokeWidth={0.5}
          />
        )}
      </g>
    </g>
  );
}
