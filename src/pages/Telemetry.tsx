import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { CSSProperties, PointerEvent } from "react";
import { createPortal } from "react-dom";
import type { Lap } from "@/api/types";
import { ErrorMessage } from "@/components/ErrorMessage";
import {
  TelemetryChart,
  type ChartCornerMarker,
} from "@/components/TelemetryChart/TelemetryChart";
import { DriverActionChart } from "@/components/TelemetryChart/DriverActionChart";
import {
  buildCornerZones,
  type CornerSpeedClass,
  type CornerZone,
} from "@/utils/corners";
import {
  computeTrackAutoRotationDeg,
  computeTrackBounds,
  locationToSvg,
  useTrackOutline,
} from "@/hooks/useTrackMap";
import { useSearchParams } from "react-router-dom";
import {
  useCarDataForLap,
  type TelemetrySample,
} from "@/hooks/useCarDataForLap";
import { useDrivers, useLaps, useSessions, useStints, useWeather } from "@/hooks/useSession";
import { useNumberParam, useStringParam } from "@/hooks/useSearchParamState";
import { TELEMETRY_CORNER_ZONE_SETTINGS, useSettings } from "@/stores/settings";
import { teamColor, telemetryComparisonColors } from "@/utils/color";
import {
  computeDelta,
  interpolateTelemetryAtTime,
  resampleToAxis,
  smooth,
  timeSForDistM as telemetryTimeSForDistM,
} from "@/utils/telemetry";
import { useTelemetryLapPlayback } from "@/hooks/useTelemetryLapPlayback";
import { TelemetryLapPlaybackBar } from "@/components/Telemetry/TelemetryLapPlaybackBar";
import {
  shortDistanceUnitLabel,
  speedUnitLabel,
  temperatureUnitLabel,
  toDisplayShortDistanceM,
  toDisplaySpeed,
  toDisplayTemperature,
} from "@/utils/units";
import { toSafeExternalUrl } from "@/utils/url";
import { tyreForLap, type LapTyre } from "@/utils/lapContext";
import { weatherAtSessionTime } from "@/utils/weather";
import { DriverHeadshot } from "@/components/DriverHeadshot";
import {
  CornerAnalysis,
  type CornerAnalysisLap,
} from "@/components/CornerAnalysis/CornerAnalysis";
import { CompoundRing } from "@/components/LiveTiming/TyreBadge";
import { minisectorClass } from "@/components/LiveTiming/sectorColors";
import { useCircuitGeometry } from "@/hooks/useCircuitGeometry";
import {
  CORNER_HIGH_SPEED_KMH,
  CORNER_LOW_SPEED_KMH,
  CORNER_ZONE_COLORS,
  SECTOR_COLORS,
  TRACK_SVG_H,
  TRACK_SVG_W,
} from "@/constants";
import { trackEvent } from "@/lib/analytics";
import {
  animateMotion,
  createDrawable,
  drawLineMotion,
  fadeUpMotion,
  motionEnabled,
  tabSwapMotion,
} from "@/lib/motion";
import { TOKEN_HEX, TOKEN_HEX_LIGHT } from "@/designTokens";
import { formatTimeSeconds } from "@/utils/time";
import { MapBackground } from "@/components/TrackMap/layers/MapBackground";
import {
  TrackSurface,
  TrackSurfaceGradient,
} from "@/components/TrackMap/layers/TrackSurfaceLayers";
import { mapBackgroundColor } from "@/components/TrackMap/trackMapFormat";

interface PlotSlot {
  num: number;
  label: string;
  color: string;
  data: TelemetrySample[];
}

type TrackCornerMarker = ChartCornerMarker;

const CORNER_SPEED_LEGEND = [
  {
    speedClass: "low",
    label: "Low",
    range: `< ${CORNER_LOW_SPEED_KMH}`,
    color: CORNER_ZONE_COLORS.low,
  },
  {
    speedClass: "medium",
    label: "Medium",
    range: `${CORNER_LOW_SPEED_KMH}-${CORNER_HIGH_SPEED_KMH - 1}`,
    color: CORNER_ZONE_COLORS.medium,
  },
  {
    speedClass: "high",
    label: "High",
    range: `${CORNER_HIGH_SPEED_KMH}+`,
    color: CORNER_ZONE_COLORS.high,
  },
] as const;

interface SplitRow {
  num: number;
  lapNo: number;
  color: string;
  acr: string;
  s1: number | null;
  s2: number | null;
  s3: number | null;
  lap: number | null;
  i1: number | null;
  i2: number | null;
  st: number | null;
  tyre: LapTyre | null;
}

interface LapMeta {
  timeText: string;
  statusLabel: string;
  statusClass: string;
}

interface LapConditions {
  tyre: LapTyre | null;
  trackTempC: number | null;
  airTempC: number | null;
  rainfall: boolean;
}

const EMPTY_SPEED_TRACE: number[] = [];

const EMPTY_LAP_CONDITIONS: LapConditions = {
  tyre: null,
  trackTempC: null,
  airTempC: null,
  rainfall: false,
};

interface SparklineStats {
  min: number;
  max: number;
  avg: number;
}

interface DeltaHint {
  text: string;
  className: string;
}

interface SectorWins {
  s1: boolean;
  s2: boolean;
  s3: boolean;
  total: number;
}

interface TrackMarker {
  driver: number;
  sx: number;
  sy: number;
  color: string;
  label: string;
  speed: number;
  throttle: number;
  brake: number;
  gear: number;
  drs: number;
  distM: number;
  timeS: number;
  s1: number | null;
  s2: number | null;
  s3: number | null;
  i1: number | null;
  i2: number | null;
  st: number | null;
  seg1: readonly number[] | null;
  seg2: readonly number[] | null;
  seg3: readonly number[] | null;
  lapNo: number | null;
  lapTime: number | null;
  pitOutLap: boolean;
  tyre: LapTyre | null;
  /** Share of the lap completed at the hovered moment, 0–1. */
  lapProgress: number;
}


interface TrackPreviewPoint {
  sx: number;
  sy: number;
  dist: number;
}

interface TrackSectorMarker {
  label: "S1" | "S2";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  cx: number;
  cy: number;
  lx: number;
  ly: number;
}

interface TrackCornerLabel {
  key: string;
  label: string;
  x: number;
  y: number;
}

const PANEL = "bg-surface border border-panel";
const PANEL_TITLE =
  "text-caption font-bold text-muted px-3 py-2 border-b border-panel uppercase tracking-caps border-l-2 border-l-f1red bg-track";
const LABEL = "text-caption font-bold uppercase tracking-widest text-muted";
const SELECT =
  "bg-track text-fg border border-panel text-xs font-medium px-3 py-2 focus:outline-none focus:border-muted transition-colors";
const SLOT_COLORS = [TOKEN_HEX.f1red, "#0067ff", "#23c552"];
const EMPTY_SECTOR_WINS: SectorWins = {
  s1: false,
  s2: false,
  s3: false,
  total: 0,
};
function interpolateTrackPoint(
  points: TrackPreviewPoint[],
  targetDist: number,
): { sx: number; sy: number } | null {
  if (points.length === 0) return null;
  if (targetDist <= 0) {
    const first = points[0]!;
    return { sx: first.sx, sy: first.sy };
  }

  const last = points[points.length - 1]!;
  if (targetDist >= last.dist) return { sx: last.sx, sy: last.sy };

  let lo = 0;
  let hi = points.length - 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (points[mid]!.dist < targetDist) lo = mid + 1;
    else hi = mid;
  }

  const right = points[lo]!;
  const left = points[Math.max(0, lo - 1)]!;
  const span = Math.max(1e-6, right.dist - left.dist);
  const t = Math.max(0, Math.min(1, (targetDist - left.dist) / span));
  return {
    sx: left.sx + (right.sx - left.sx) * t,
    sy: left.sy + (right.sy - left.sy) * t,
  };
}

function minisectorPriority(code: number): number {
  if (code >= 2064) return 4;
  if (code === 2051) return 3;
  if (code >= 2049) return 2;
  if (code > 0) return 1;
  return 0;
}

function formatLapTime(seconds: number | null): string {
  return formatTimeSeconds(seconds) ?? "--:--:---";
}

function sparklineStats(values: number[]): SparklineStats | null {
  if (values.length === 0) return null;
  let min = values[0]!;
  let max = values[0]!;
  let sum = 0;
  for (const value of values) {
    if (value < min) min = value;
    if (value > max) max = value;
    sum += value;
  }
  return { min, max, avg: sum / values.length };
}

function formatDeltaHint(deltaSeconds: number | null): DeltaHint {
  if (deltaSeconds === null || !Number.isFinite(deltaSeconds)) {
    return {
      text: "Δ N/A",
      className: "text-muted border-line bg-track",
    };
  }

  if (Math.abs(deltaSeconds) < 0.001) {
    return {
      text: "Δ 0.000s",
      className: "text-muted border-line bg-track",
    };
  }

  const ahead = deltaSeconds > 0;
  return {
    text: `${ahead ? "+" : ""}${deltaSeconds.toFixed(3)}s`,
    className: ahead
      ? "text-green-fg border-green-line bg-green-tint"
      : "text-red-fg border-red-line bg-red-tint",
  };
}

export default function Telemetry() {
  const lightMode = useSettings((s) => s.lightMode);
  const mapShowKerbs = useSettings((s) => s.mapShowKerbs);
  const trackPreviewId = useId().replaceAll(":", "");
  const metricSystem = useSettings((s) => s.metricSystem);
  const setSetting = useSettings((s) => s.setSetting);
  const showLowCornerZones = useSettings((s) => s.telemetryCornerZonesLow);
  const showMediumCornerZones = useSettings((s) => s.telemetryCornerZonesMedium);
  const showHighCornerZones = useSettings((s) => s.telemetryCornerZonesHigh);
  const cornerZoneVisibility = useMemo<Record<CornerSpeedClass, boolean>>(
    () => ({
      low: showLowCornerZones,
      medium: showMediumCornerZones,
      high: showHighCornerZones,
    }),
    [showLowCornerZones, showMediumCornerZones, showHighCornerZones],
  );
  const anyCornerZoneShown =
    showLowCornerZones || showMediumCornerZones || showHighCornerZones;
  const cardDeckRef = useRef<HTMLDivElement | null>(null);
  const trackPreviewRef = useRef<HTMLDivElement | null>(null);
  const chartsRef = useRef<HTMLDivElement | null>(null);
  const trackRouteRef = useRef<SVGPolylineElement | null>(null);
  const trackRouteDialogRef = useRef<SVGPolylineElement | null>(null);
  const prevSelectionRef = useRef<string>("");
  const [isCardsAccordionOpen, setIsCardsAccordionOpen] = useState(true);
  const [isTrackDialogOpen, setIsTrackDialogOpen] = useState(false);
  const [searchParams] = useSearchParams();
  const [isNarrowViewport, setIsNarrowViewport] = useState(() =>
    typeof window === "undefined"
      ? false
      : window.matchMedia("(max-width: 1023px)").matches,
  );

  const rawCardDensity = searchParams.get("card");
  const cardDensity: "compact" | "expanded" =
    rawCardDensity === "compact" || rawCardDensity === "expanded"
      ? rawCardDensity
      : isNarrowViewport
        ? "compact"
        : "expanded";
  const [meetingKey] = useNumberParam("meeting", null);
  const [sessionKey] = useNumberParam("session", null);

  const [driverA, setDriverA] = useNumberParam("a", null);
  const [driverB, setDriverB] = useNumberParam("b", null);
  const [driverC, setDriverC] = useNumberParam("c", null);

  const [lapA, setLapA] = useNumberParam("la", null);
  const [lapB, setLapB] = useNumberParam("lb", null);
  const [lapC, setLapC] = useNumberParam("lc", null);

  // Backward-compatible shared lap. Individual lap selectors can override this.
  const [sharedLap, setSharedLap] = useNumberParam("lap", null);

  const [smoothParam] = useStringParam<"0" | "1">("smooth", "0");
  const smoothing = smoothParam === "1";

  const sessions = useSessions(meetingKey);
  const drivers = useDrivers(sessionKey);
  // All-laps query shared with useCarDataForLap, useTrackOutline and the race
  // page (one request, one cache entry); pit-out laps are dropped client-side.
  const allLaps = useLaps(sessionKey);
  const lapRows = useMemo(
    () => allLaps.data?.filter((lap) => !lap.is_pit_out_lap),
    [allLaps.data],
  );
  const laps = { data: lapRows, isPending: allLaps.isPending };
  const stints = useStints(sessionKey);
  const weather = useWeather(sessionKey);

  const selectedLapA = lapA ?? sharedLap;
  const selectedLapB = lapB ?? sharedLap;
  const selectedLapC = lapC ?? sharedLap;

  const dataA = useCarDataForLap(sessionKey, driverA, selectedLapA);
  const dataB = useCarDataForLap(sessionKey, driverB, selectedLapB);
  const dataC = useCarDataForLap(sessionKey, driverC, selectedLapC);
  const [hoveredDistM, setHoveredDistM] = useState<number | null>(null);

  const lapPlaybackResetKey = [
    driverA ?? "na",
    selectedLapA ?? "na",
    smoothing ? "smooth" : "raw",
  ].join(":");

  const session = sessions.data?.find((s) => s.session_key === sessionKey);

  useEffect(() => {
    const selectionKey = [
      driverA ?? "na",
      selectedLapA ?? "na",
      driverB ?? "nb",
      selectedLapB ?? "nb",
      driverC ?? "nc",
      selectedLapC ?? "nc",
      smoothing ? "smooth" : "raw",
    ].join(":");

    if (prevSelectionRef.current === selectionKey) return;
    prevSelectionRef.current = selectionKey;
    if (!motionEnabled()) return;

    const animations = [
      animateMotion(
        cardDeckRef.current,
        tabSwapMotion({
          opacity: [0.45, 1],
          translateY: [16, 0],
          scale: [0.985, 1],
          duration: 320,
        }),
      ),
      animateMotion(
        trackPreviewRef.current,
        fadeUpMotion({
          opacity: [0.35, 1],
          translateY: [10, 0],
          duration: 260,
        }),
      ),
      animateMotion(
        chartsRef.current,
        tabSwapMotion({
          opacity: [0.45, 1],
          translateY: [18, 0],
          scale: [0.99, 1],
          duration: 300,
        }),
      ),
    ].filter((animation): animation is NonNullable<typeof animation> => animation !== null);

    // Trace the track outline like a pen drawing the lap, using anime.js's
    // SVG line-drawing helper (https://animejs.com/documentation/svg).
    const drawables = [trackRouteRef.current, trackRouteDialogRef.current]
      .filter((el): el is SVGPolylineElement => el !== null)
      .flatMap((el) => createDrawable(el));
    const drawAnimation = drawLineMotion(drawables, { duration: 620 });
    if (drawAnimation) animations.push(drawAnimation);

    return () => {
      animations.forEach((animation) => animation.revert());
    };
  }, [driverA, selectedLapA, driverB, selectedLapB, driverC, selectedLapC, smoothing]);

  const driverByNumber = useMemo(
    () => new Map((drivers.data ?? []).map((d) => [d.driver_number, d])),
    [drivers.data],
  );

  const lapsByDriver = useMemo(() => {
    const out = new Map<number, number[]>();
    for (const lap of laps.data ?? []) {
      if (lap.lap_duration === null) continue;
      const prev = out.get(lap.driver_number) ?? [];
      if (!prev.includes(lap.lap_number)) prev.push(lap.lap_number);
      out.set(lap.driver_number, prev);
    }
    for (const values of out.values()) values.sort((a, b) => a - b);
    return out;
  }, [laps.data]);

  // Stable sparkline inputs so the lap cards' memoized stats survive re-renders.
  const speedTraceA = useMemo(
    () => dataA.data?.map((sample) => sample.speed) ?? EMPTY_SPEED_TRACE,
    [dataA.data],
  );
  const speedTraceB = useMemo(
    () => dataB.data?.map((sample) => sample.speed) ?? EMPTY_SPEED_TRACE,
    [dataB.data],
  );

  const lapLookup = useMemo(() => {
    const out = new Map<string, Lap>();
    for (const lap of laps.data ?? []) {
      out.set(`${lap.driver_number}:${lap.lap_number}`, lap);
    }
    return out;
  }, [laps.data]);

  const anchorLapDurationS = useMemo(() => {
    if (driverA === null || selectedLapA === null) return null;
    return lapLookup.get(`${driverA}:${selectedLapA}`)?.lap_duration ?? null;
  }, [driverA, selectedLapA, lapLookup]);

  const {
    playing: lapPlaying,
    speed: lapSpeed,
    timeS: lapTimeS,
    durationS: lapDurationS,
    distM: lapDistM,
    togglePlay: toggleLapPlay,
    pause: pauseLapPlay,
    setSpeed: setLapSpeed,
    seekDistM: seekLapDistM,
    seekTimeS: seekLapTimeS,
  } = useTelemetryLapPlayback({
    samples: dataA.data ?? undefined,
    fallbackDurationS: anchorLapDurationS,
    resetKey: lapPlaybackResetKey,
  });

  // Wait for the session so its circuit_key can select baked geometry;
  // otherwise a deep link derives the outline from GPS (extra requests).
  const trackOutlineA = useTrackOutline(
    session ? sessionKey : null,
    driverA,
    session?.circuit_key ?? null,
    session?.circuit_short_name ?? null,
  );

  const bestLapByDriver = useMemo(() => {
    const out = new Map<number, number>();
    const bestDuration = new Map<number, number>();

    for (const lap of laps.data ?? []) {
      if (lap.lap_duration === null || lap.is_pit_out_lap) continue;
      const current = bestDuration.get(lap.driver_number);
      if (current === undefined || lap.lap_duration < current) {
        bestDuration.set(lap.driver_number, lap.lap_duration);
        out.set(lap.driver_number, lap.lap_number);
      }
    }

    return out;
  }, [laps.data]);

  const latestLapByDriver = useMemo(() => {
    const out = new Map<number, number>();
    for (const lap of laps.data ?? []) {
      if (lap.lap_duration === null) continue;
      const current = out.get(lap.driver_number);
      if (current === undefined || lap.lap_number > current) {
        out.set(lap.driver_number, lap.lap_number);
      }
    }
    return out;
  }, [laps.data]);

  const acr = useCallback(
    (num: number | null, fallback: string) =>
      (num !== null && driverByNumber.get(num)?.name_acronym) || fallback,
    [driverByNumber],
  );

  const comparisonColors = useMemo(
    () => telemetryComparisonColors(
      [driverA, driverB, driverC].map((num, i) =>
        num === null ? null : teamColor(driverByNumber.get(num)?.team_colour, SLOT_COLORS[i]),
      ),
    ),
    [driverA, driverB, driverC, driverByNumber],
  );
  const colorFor = useCallback(
    (_num: number | null, i: number) => comparisonColors[i] ?? SLOT_COLORS[i]!,
    [comparisonColors],
  );

  type SlotKey = "a" | "b" | "c";

  const setSlotLap = (slot: SlotKey, value: number | null) => {
    if (slot === "a") setLapA(value);
    if (slot === "b") setLapB(value);
    if (slot === "c") setLapC(value);
  };

  const applyPresetLap = (slot: SlotKey, preset: "best" | "latest") => {
    const selectedDriver =
      slot === "a" ? driverA : slot === "b" ? driverB : driverC;
    if (selectedDriver === null) return;

    const candidate =
      preset === "best"
        ? bestLapByDriver.get(selectedDriver)
        : latestLapByDriver.get(selectedDriver);

    if (candidate !== undefined) setSlotLap(slot, candidate);
  };

  const getLapMeta = useCallback(
    (driver: number | null, lapNo: number | null): LapMeta => {
      if (driver === null || lapNo === null) {
        return {
          timeText: "No lap selected",
          statusLabel: "Idle",
          statusClass: "text-muted border-line bg-track",
        };
      }

      const lap = lapLookup.get(`${driver}:${lapNo}`);
      if (!lap) {
        return {
          timeText: "No timing data",
          statusLabel: "Missing",
          statusClass: "text-yellow-fg border-yellow-line bg-yellow-tint",
        };
      }

      if (lap.is_pit_out_lap) {
        return {
          timeText: formatLapTime(lap.lap_duration),
          statusLabel: "Pit Out",
          statusClass: "text-orange-fg border-orange-line bg-orange-tint",
        };
      }

      if (lap.lap_duration === null) {
        return {
          timeText: "No timing data",
          statusLabel: "Invalid",
          statusClass: "text-yellow-fg border-yellow-line bg-yellow-tint",
        };
      }

      return {
        timeText: formatLapTime(lap.lap_duration),
        statusLabel: "Valid",
        statusClass: "text-green-fg border-green-line bg-green-tint",
      };
    },
    [lapLookup],
  );

  const lapMetaA = useMemo(
    () => getLapMeta(driverA, selectedLapA),
    [driverA, selectedLapA, getLapMeta],
  );
  const lapMetaB = useMemo(
    () => getLapMeta(driverB, selectedLapB),
    [driverB, selectedLapB, getLapMeta],
  );

  const getLapConditions = useCallback(
    (driver: number | null, lapNo: number | null): LapConditions => {
      if (driver === null || lapNo === null) return EMPTY_LAP_CONDITIONS;
      const tyre = tyreForLap(stints.data ?? [], driver, lapNo);
      const lapStart = lapLookup.get(`${driver}:${lapNo}`)?.date_start;
      const lapStartMs = lapStart ? new Date(lapStart).getTime() : NaN;
      const conditions = Number.isFinite(lapStartMs)
        ? weatherAtSessionTime(weather.data ?? [], lapStartMs, 0)
        : null;
      return {
        tyre,
        trackTempC: conditions?.track_temperature ?? null,
        airTempC: conditions?.air_temperature ?? null,
        rainfall: (conditions?.rainfall ?? 0) > 0,
      };
    },
    [stints.data, weather.data, lapLookup],
  );

  const lapConditionsA = useMemo(
    () => getLapConditions(driverA, selectedLapA),
    [driverA, selectedLapA, getLapConditions],
  );
  const lapConditionsB = useMemo(
    () => getLapConditions(driverB, selectedLapB),
    [driverB, selectedLapB, getLapConditions],
  );

  // Reference axis = driver A; B and C are resampled onto it.
  const dataBResampled = useMemo(
    () =>
      dataA.data && dataB.data ? resampleToAxis(dataA.data, dataB.data) : null,
    [dataA.data, dataB.data],
  );

  const dataCResampled = useMemo(
    () =>
      dataA.data && dataC.data ? resampleToAxis(dataA.data, dataC.data) : null,
    [dataA.data, dataC.data],
  );

  const xDist = useMemo(
    () => dataA.data?.map((s) => s.distM) ?? [],
    [dataA.data],
  );

  const { data: circuitGeom } = useCircuitGeometry(
    session?.circuit_key,
    session?.year,
  );
  const trackPreview = useMemo(() => {
    const outline = trackOutlineA.data;
    if (!outline || outline.points.length < 2) return null;

    const { points: outlinePoints, bounds } = outline;
    if (!Number.isFinite(bounds.width) || !Number.isFinite(bounds.height)) {
      return null;
    }

    // Points are rotated in Cartesian Y-up coordinates before locationToSvg
    // mirrors Y for SVG, yielding the same visible orientation as TrackMap.
    const rotationDeg =
      circuitGeom && Number.isFinite(circuitGeom.rotation)
        ? circuitGeom.rotation
        : computeTrackAutoRotationDeg(outlinePoints, true);
    const rotationRad = (rotationDeg * Math.PI) / 180;
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerY = (bounds.minY + bounds.maxY) / 2;

    const rotatePoint = (point: { x: number; y: number }) => {
      const dx = point.x - centerX;
      const dy = point.y - centerY;
      return {
        x: centerX + dx * Math.cos(rotationRad) - dy * Math.sin(rotationRad),
        y: centerY + dx * Math.sin(rotationRad) + dy * Math.cos(rotationRad),
      };
    };

    const rotatedPoints = outlinePoints.map(rotatePoint);
    const rotatedBounds = computeTrackBounds(rotatedPoints);

    const projectToSvg = (point: { x: number; y: number }) =>
      locationToSvg(
        rotatePoint(point).x,
        rotatePoint(point).y,
        rotatedBounds,
        TRACK_SVG_W,
        TRACK_SVG_H,
      );

    let dist = 0;
    const points: TrackPreviewPoint[] = rotatedPoints.map((point, idx) => {
      if (idx > 0) {
        const prev = rotatedPoints[idx - 1]!;
        const dx = point.x - prev.x;
        const dy = point.y - prev.y;
        dist += Math.hypot(dx, dy);
      }

      const { sx, sy } = locationToSvg(
        point.x,
        point.y,
        rotatedBounds,
        TRACK_SVG_W,
        TRACK_SVG_H,
      );

      return { sx, sy, dist };
    });

    const polyline = points
      .map((p) => `${p.sx.toFixed(1)},${p.sy.toFixed(1)}`)
      .join(" ");
    const pathData = `${points
      .map((point, index) => `${index === 0 ? "M" : "L"}${point.sx.toFixed(1)},${point.sy.toFixed(1)}`)
      .join(" ")} Z`;
    const totalDist = points[points.length - 1]!.dist;

    // Start/finish marker anchored to the first outline segment, matching the
    // main TrackMap's checkered-flag treatment.
    const finishLine = (() => {
      const p0 = points[0]!;
      const p1 = points[1]!;
      const dx = p1.sx - p0.sx;
      const dy = p1.sy - p0.sy;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const half = 4.5;
      return {
        x1: p0.sx + nx * half,
        y1: p0.sy + ny * half,
        x2: p0.sx - nx * half,
        y2: p0.sy - ny * half,
      };
    })();

    // Sector-1/2 boundary ticks, positioned at 1/3 and 2/3 of the lap arc
    // length — mirrors the sectorBoundaryOverlays logic in TrackMap.tsx.
    const sectorMarkers: TrackSectorMarker[] = (() => {
      const markerFor = (target: number, label: "S1" | "S2") => {
        const targetDist = target * totalDist;
        const idx = Math.max(
          1,
          points.findIndex((p) => p.dist >= targetDist),
        );
        if (idx <= 0) return null;
        const point = points[idx]!;
        const prev = points[idx - 1]!;
        const dx = point.sx - prev.sx;
        const dy = point.sy - prev.sy;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const half = 4;
        return {
          label,
          x1: point.sx + nx * half,
          y1: point.sy + ny * half,
          x2: point.sx - nx * half,
          y2: point.sy - ny * half,
          cx: point.sx,
          cy: point.sy,
          lx: point.sx + nx * 8,
          ly: point.sy + ny * 8,
        };
      };
      return [markerFor(1 / 3, "S1"), markerFor(2 / 3, "S2")].filter(
        (marker): marker is TrackSectorMarker => marker !== null,
      );
    })();

    // Corner number labels from baked official geometry (if available for
    // this circuit/year), offset outside the track ribbon.
    const cornerMarkers: TrackCornerMarker[] = [];
    const cornerLabels: TrackCornerLabel[] = (() => {
      if (!circuitGeom?.corners.length) return [];
      const OFFSET = 9;
      return circuitGeom.corners.map((corner) => {
        const { sx: apexSx, sy: apexSy } = projectToSvg(corner.trackPosition);

        let bestIdx = 0;
        let bestDist2 = Infinity;
        for (let j = 0; j < points.length; j++) {
          const dx = points[j]!.sx - apexSx;
          const dy = points[j]!.sy - apexSy;
          const d2 = dx * dx + dy * dy;
          if (d2 < bestDist2) {
            bestDist2 = d2;
            bestIdx = j;
          }
        }
        const prev = points[Math.max(0, bestIdx - 1)]!;
        const next = points[Math.min(points.length - 1, bestIdx + 1)]!;
        const tdx = next.sx - prev.sx;
        const tdy = next.sy - prev.sy;
        const tlen = Math.hypot(tdx, tdy) || 1;
        const nx = -tdy / tlen;
        const ny = tdx / tlen;
        cornerMarkers.push({
          label: `${corner.number}${corner.letter}`,
          distance: points[bestIdx]!.dist,
        });

        return {
          key: `corner-${corner.number}${corner.letter}`,
          label: `${corner.number}${corner.letter}`,
          x: apexSx + nx * OFFSET,
          y: apexSy + ny * OFFSET,
        };
      });
    })();

    return {
      points,
      polyline,
      pathData,
      totalDist,
      rotationDeg,
      finishLine,
      sectorMarkers,
      cornerLabels,
      cornerMarkers,
    };
  }, [trackOutlineA.data, circuitGeom]);

  const telemetryCornerMarkers = useMemo<ChartCornerMarker[]>(() => {
    const lapDistance = xDist[xDist.length - 1];
    if (!trackPreview || !Number.isFinite(lapDistance) || lapDistance <= 0) {
      return [];
    }

    return trackPreview.cornerMarkers.map((corner) => ({
      label: corner.label,
      distance: (corner.distance / trackPreview.totalDist) * lapDistance,
    }));
  }, [trackPreview, xDist]);

  const telemetryCornerZones = useMemo<CornerZone[]>(() => {
    if (telemetryCornerMarkers.length === 0 || !dataA.data?.length) return [];
    return buildCornerZones(
      telemetryCornerMarkers,
      xDist,
      dataA.data.map((sample) => sample.speed),
    );
  }, [telemetryCornerMarkers, xDist, dataA.data]);

  // Zones shaded on the charts; the corner analysis always uses every zone.
  const chartCornerZones = useMemo(
    () => telemetryCornerZones.filter((zone) => cornerZoneVisibility[zone.speedClass]),
    [telemetryCornerZones, cornerZoneVisibility],
  );
  const visibleCornerSpeedClasses = useMemo(
    () =>
      CORNER_SPEED_LEGEND.map((item) => item.speedClass).filter(
        (speedClass) => cornerZoneVisibility[speedClass],
      ),
    [cornerZoneVisibility],
  );

  // Dialog-specific hover: driven by mouse position on the large SVG
  const [dialogHoveredDistM, setDialogHoveredDistM] = useState<number | null>(null);

  // Returns the distM on the track outline closest to an SVG (x,y) point by projecting onto line segments
  const nearestTrackDistM = useCallback(
    (svgX: number, svgY: number, points: TrackPreviewPoint[]): number | null => {
      if (points.length === 0) return null;
      if (points.length === 1) return points[0]!.dist;

      let bestDistM = points[0]!.dist;
      let bestDistSq = Infinity;

      for (let i = 0; i < points.length - 1; i++) {
        const p0 = points[i]!;
        const p1 = points[i + 1]!;
        const vx = p1.sx - p0.sx;
        const vy = p1.sy - p0.sy;
        const segLenSq = vx * vx + vy * vy;

        let projT = 0;
        if (segLenSq > 1e-6) {
          projT = Math.max(0, Math.min(1, ((svgX - p0.sx) * vx + (svgY - p0.sy) * vy) / segLenSq));
        }

        const projX = p0.sx + projT * vx;
        const projY = p0.sy + projT * vy;
        const distSq = (svgX - projX) ** 2 + (svgY - projY) ** 2;

        if (distSq < bestDistSq) {
          bestDistSq = distSq;
          bestDistM = p0.dist + projT * (p1.dist - p0.dist);
        }
      }

      return bestDistM;
    },
    [],
  );

  // that corresponds to hoveredDistM on Driver A's timeline, then return that
  // driver's distM at that moment so their track dot is placed correctly.
  const distMForDriverAtSameTime = useCallback(
    (rawSamples: TelemetrySample[], timeS: number): number => {
      if (rawSamples.length === 0) return 0;
      const last = rawSamples[rawSamples.length - 1]!;
      if (timeS >= last.timeS) return last.distM;
      if (timeS <= rawSamples[0]!.timeS) return rawSamples[0]!.distM;
      let lo = 0;
      let hi = rawSamples.length - 1;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (rawSamples[mid]!.timeS < timeS) lo = mid + 1;
        else hi = mid;
      }
      const right = rawSamples[lo]!;
      const left = rawSamples[Math.max(0, lo - 1)]!;
      const span = Math.max(1e-6, right.timeS - left.timeS);
      const alpha = Math.max(0, Math.min(1, (timeS - left.timeS) / span));
      return left.distM + (right.distM - left.distM) * alpha;
    },
    [],
  );

  // Build markers for a given distM on Driver A's axis, returning full telemetry per driver
  const buildTrackMarkers = useCallback(
    (distM: number | null): TrackMarker[] => {
      if (distM === null || !trackPreview || xDist.length < 2) return [];
      const timeSAtHover = dataA.data
        ? telemetryTimeSForDistM(dataA.data, distM)
        : null;
      if (timeSAtHover === null) return [];

      const markers: TrackMarker[] = [];
      const driverEntries = [
        driverA !== null ? { driver: driverA, color: colorFor(driverA, 0), rawData: dataA.data, lapNo: selectedLapA } : null,
        driverB !== null ? { driver: driverB, color: colorFor(driverB, 1), rawData: dataB.data, lapNo: selectedLapB } : null,
        driverC !== null ? { driver: driverC, color: colorFor(driverC, 2), rawData: dataC.data, lapNo: selectedLapC } : null,
      ].filter(Boolean) as Array<{ driver: number; color: string; rawData: TelemetrySample[] | undefined; lapNo: number | null }>;

      for (const entry of driverEntries) {
        if (!entry.rawData?.length) continue;
        const driverDistM = distMForDriverAtSameTime(entry.rawData, timeSAtHover);
        const driverLapMaxDist = entry.rawData[entry.rawData.length - 1]!.distM;
        if (driverLapMaxDist <= 0) continue;
        const progress = Math.max(0, Math.min(1, driverDistM / driverLapMaxDist));
        const point = interpolateTrackPoint(trackPreview.points, progress * trackPreview.totalDist);
        if (!point) continue;
        const sample = interpolateTelemetryAtTime(entry.rawData, timeSAtHover);
        const lap = entry.lapNo !== null ? lapLookup.get(`${entry.driver}:${entry.lapNo}`) : undefined;
        markers.push({
          driver: entry.driver,
          sx: point.sx,
          sy: point.sy,
          color: entry.color,
          label: acr(entry.driver, String(entry.driver).slice(-1) || "D"),
          speed: sample?.speed ?? 0,
          throttle: sample?.throttle ?? 0,
          brake: sample?.brake ?? 0,
          gear: sample?.gear ?? 0,
          drs: sample?.drs ?? 0,
          distM: driverDistM,
          timeS: timeSAtHover,
          s1: lap?.duration_sector_1 ?? null,
          s2: lap?.duration_sector_2 ?? null,
          s3: lap?.duration_sector_3 ?? null,
          i1: lap?.i1_speed ?? null,
          i2: lap?.i2_speed ?? null,
          st: lap?.st_speed ?? null,
          seg1: lap?.segments_sector_1 ?? null,
          seg2: lap?.segments_sector_2 ?? null,
          seg3: lap?.segments_sector_3 ?? null,
          lapNo: entry.lapNo,
          lapTime: lap?.lap_duration ?? null,
          pitOutLap: lap?.is_pit_out_lap ?? false,
          tyre:
            entry.lapNo !== null
              ? tyreForLap(stints.data ?? [], entry.driver, entry.lapNo)
              : null,
          lapProgress: progress,
        });
      }
      return markers;
    },
    [trackPreview, xDist, dataA.data, dataB.data, dataC.data, driverA, driverB, driverC, colorFor, acr, distMForDriverAtSameTime, selectedLapA, selectedLapB, selectedLapC, lapLookup, stints.data],
  );

  const markerDistM = hoveredDistM ?? lapDistM;

  const hoveredTrackPoints = useMemo(
    () => (markerDistM !== null ? buildTrackMarkers(markerDistM) : []),
    [markerDistM, buildTrackMarkers],
  );

  useEffect(() => {
    if (lapPlaying && lapDistM !== null) {
      setDialogHoveredDistM(lapDistM);
    }
  }, [lapPlaying, lapDistM]);

  const miniSectorWinnerSegments = useMemo<Array<{ color: string; d: string }>>(() => {
    if (!trackPreview || trackPreview.points.length < 2) return [];

    const candidates = [
      { driver: driverA, lapNo: selectedLapA, color: colorFor(driverA, 0) },
      { driver: driverB, lapNo: selectedLapB, color: colorFor(driverB, 1) },
      { driver: driverC, lapNo: selectedLapC, color: colorFor(driverC, 2) },
    ].filter(
      (entry): entry is { driver: number; lapNo: number; color: string } =>
        entry.driver !== null && entry.lapNo !== null,
    );

    if (candidates.length === 0) return [];

    const points = trackPreview.points;
    const totalDist = trackPreview.totalDist;
    if (totalDist <= 0) return [];

    const getSegmentColor = (dist: number): string => {
      const progress = Math.max(0, Math.min(0.999999, dist / totalDist));
      const sectorIndex = Math.min(2, Math.floor(progress * 3));
      const sectorStart = (sectorIndex / 3) * totalDist;
      const sectorEnd = ((sectorIndex + 1) / 3) * totalDist;
      const sectorSpan = Math.max(1e-6, sectorEnd - sectorStart);
      const sectorFrac = Math.max(0, Math.min(0.999999, (dist - sectorStart) / sectorSpan));

      let winner: { driver: number; color: string; priority: number } | null = null;

      for (const entry of candidates) {
        const lap = lapLookup.get(`${entry.driver}:${entry.lapNo}`);
        if (!lap) continue;
        const sectorValues =
          sectorIndex === 0
            ? lap.segments_sector_1
            : sectorIndex === 1
              ? lap.segments_sector_2
              : lap.segments_sector_3;
        if (!sectorValues || sectorValues.length === 0) continue;
        const miniIdx = Math.min(
          sectorValues.length - 1,
          Math.floor(sectorFrac * sectorValues.length),
        );
        const code = sectorValues[miniIdx] ?? 0;
        const priority = minisectorPriority(code);
        if (priority === 0) continue;

        if (winner === null || priority > winner.priority) {
          winner = { driver: entry.driver, color: entry.color, priority };
        } else if (priority === winner.priority) {
          // Speed telemetry tiebreaker when available
          let winEntry = false;
          if (entry.driver === driverB && dataBResampled && dataA.data?.length) {
            const idxA = Math.min(
              dataA.data.length - 1,
              Math.floor(progress * (dataA.data.length - 1)),
            );
            const idxB = Math.min(
              dataBResampled.length - 1,
              Math.floor(progress * (dataBResampled.length - 1)),
            );
            const speedA = dataA.data[idxA]?.speed ?? 0;
            const speedB = dataBResampled[idxB]?.speed ?? 0;
            if (speedB > speedA + 1.0) winEntry = true;
          } else if (entry.driver === driverC && dataCResampled && dataA.data?.length) {
            const idxA = Math.min(
              dataA.data.length - 1,
              Math.floor(progress * (dataA.data.length - 1)),
            );
            const idxC = Math.min(
              dataCResampled.length - 1,
              Math.floor(progress * (dataCResampled.length - 1)),
            );
            const speedA = dataA.data[idxA]?.speed ?? 0;
            const speedC = dataCResampled[idxC]?.speed ?? 0;
            if (speedC > speedA + 1.0) winEntry = true;
          }
          if (winEntry) {
            winner = { driver: entry.driver, color: entry.color, priority };
          }
        }
      }

      return winner?.color ?? candidates[0]!.color;
    };

    const pathSegments: Array<{ color: string; d: string }> = [];
    let currentPath: { color: string; pts: Array<{ sx: number; sy: number }> } | null = null;

    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[i]!;
      const p1 = points[i + 1]!;
      const midDist = (p0.dist + p1.dist) / 2;
      const color = getSegmentColor(midDist);

      if (!currentPath || currentPath.color !== color) {
        if (currentPath) {
          const d = currentPath.pts
            .map((p, idx) => `${idx === 0 ? "M" : "L"}${p.sx.toFixed(1)},${p.sy.toFixed(1)}`)
            .join(" ");
          pathSegments.push({ color: currentPath.color, d });
        }
        currentPath = {
          color,
          pts: [p0, p1],
        };
      } else {
        currentPath.pts.push(p1);
      }
    }

    if (currentPath) {
      const d = currentPath.pts
        .map((p, idx) => `${idx === 0 ? "M" : "L"}${p.sx.toFixed(1)},${p.sy.toFixed(1)}`)
        .join(" ");
      pathSegments.push({ color: currentPath.color, d });
    }

    return pathSegments;
  }, [
    trackPreview,
    driverA,
    driverB,
    driverC,
    selectedLapA,
    selectedLapB,
    selectedLapC,
    lapLookup,
    colorFor,
    dataA.data,
    dataBResampled,
    dataCResampled,
  ]);

  const dialogTrackMarkers = useMemo(
    () => buildTrackMarkers(dialogHoveredDistM),
    [dialogHoveredDistM, buildTrackMarkers],
  );

  const handleChartHoverX = useCallback(
    (value: number | null) => {
      if (value !== null) {
        seekLapDistM(value);
      }
      setHoveredDistM((prev) => {
        if (prev === value) return prev;
        if (prev !== null && value !== null && Math.abs(prev - value) < 0.5) {
          return prev;
        }
        return value;
      });
    },
    [seekLapDistM],
  );

  const chartActiveX = hoveredDistM ?? lapDistM;

  const plotSlots = useMemo<PlotSlot[]>(() => {
    const out: PlotSlot[] = [];

    if (dataA.data?.length)
      out.push({
        num: driverA!,
        label: acr(driverA, "A"),
        color: colorFor(driverA, 0),
        data: dataA.data,
      });

    if (driverB && dataBResampled?.length)
      out.push({
        num: driverB,
        label: acr(driverB, "B"),
        color: colorFor(driverB, 1),
        data: dataBResampled,
      });

    if (driverC && dataCResampled?.length)
      out.push({
        num: driverC,
        label: acr(driverC, "C"),
        color: colorFor(driverC, 2),
        data: dataCResampled,
      });

    return out;
  }, [
    dataA.data,
    dataBResampled,
    dataCResampled,
    driverA,
    driverB,
    driverC,
    acr,
    colorFor,
  ]);

  const actionLanes = useMemo(() => {
    const slots = [
      { num: driverA, data: dataA.data, index: 0, fallback: "A" },
      { num: driverB, data: dataB.data, index: 1, fallback: "B" },
      { num: driverC, data: dataC.data, index: 2, fallback: "C" },
    ];
    return slots.flatMap((slot) => {
      if (slot.num == null || !slot.data?.length) return [];
      return [
        {
          label: acr(slot.num, slot.fallback),
          color: colorFor(slot.num, slot.index),
          samples: slot.data,
        },
      ];
    });
  }, [
    dataA.data,
    dataB.data,
    dataC.data,
    driverA,
    driverB,
    driverC,
    acr,
    colorFor,
  ]);

  const series = useCallback(
    (
      key: keyof Omit<TelemetrySample, "distM" | "timeS">,
      smoothable: boolean,
      withFill = false,
    ) => {
      return plotSlots.map((s) => {
        const raw = s.data.map((d) => d[key] as number);
        return {
          label: s.label,
          color: s.color,
          fill: withFill ? `${s.color}26` : undefined,
          data: smoothing && smoothable ? smooth(raw) : raw,
        };
      });
    },
    [plotSlots, smoothing],
  );

  const speedSeries = useMemo(() => {
    const base = series("speed", true);
    return base.map((s) => ({
      ...s,
      data: s.data.map((value) => toDisplaySpeed(value, metricSystem)),
    }));
  }, [series, metricSystem]);
  const throttleSeries = useMemo(
    () => series("throttle", true, true),
    [series],
  );
  const brakeSeries = useMemo(() => series("brake", true, true), [series]);
  const gearSeries = useMemo(() => series("gear", false), [series]);
  const rpmSeries = useMemo(() => series("rpm", true), [series]);
  const speedUnit = speedUnitLabel(metricSystem);
  const speedChartMax = metricSystem === "imperial" ? 240 : 380;
  const distanceUnit = metricSystem === "imperial" ? "mi" : "m";
  const distanceScale = metricSystem === "imperial" ? 0.000621371 : 1;

  const deltaSeries = useMemo(() => {
    if (!dataA.data) return [];
    const out: {
      label: string;
      color: string;
      fill?: string;
      data: number[];
    }[] = [];

    if (driverB && dataBResampled)
      out.push({
        label: acr(driverB, "B"),
        color: colorFor(driverB, 1),
        data: computeDelta(dataA.data, dataBResampled),
      });

    if (driverC && dataCResampled)
      out.push({
        label: acr(driverC, "C"),
        color: colorFor(driverC, 2),
        data: computeDelta(dataA.data, dataCResampled),
      });

    return out;
  }, [
    dataA.data,
    dataBResampled,
    dataCResampled,
    driverB,
    driverC,
    acr,
    colorFor,
  ]);

  const finishDeltaB = useMemo(() => {
    if (!dataA.data || !dataBResampled) return null;
    const values = computeDelta(dataA.data, dataBResampled);
    return values.length ? (values[values.length - 1] ?? null) : null;
  }, [dataA.data, dataBResampled]);

  const deltaHintA = useMemo<DeltaHint>(
    () => ({
      text: "Reference",
      className: "text-blue-fg border-blue-line bg-blue-tint",
    }),
    [],
  );

  const deltaHintB = useMemo(
    () => formatDeltaHint(finishDeltaB),
    [finishDeltaB],
  );

  // Raw (non-resampled) laps: the analysis aligns them by distance itself, and
  // the native sample positions give the most accurate brake/throttle points.
  const cornerAnalysisLaps = useMemo<CornerAnalysisLap[]>(() => {
    const out: CornerAnalysisLap[] = [];
    // Only the two drivers selectable in the UI (A and B) are compared.
    const slots = [
      { key: "a", num: driverA, lapNo: selectedLapA, data: dataA.data, index: 0, fallback: "A" },
      { key: "b", num: driverB, lapNo: selectedLapB, data: dataB.data, index: 1, fallback: "B" },
    ];
    for (const slot of slots) {
      if (slot.num === null || !slot.data?.length) continue;
      // Without the reference lap there is no distance axis to compare on.
      if (slot.key !== "a" && out.length === 0) break;
      const lap =
        slot.lapNo !== null ? lapLookup.get(`${slot.num}:${slot.lapNo}`) : undefined;
      out.push({
        key: slot.key,
        label: acr(slot.num, slot.fallback),
        lapNo: slot.lapNo,
        color: colorFor(slot.num, slot.index),
        samples: slot.data,
        timing: {
          lapS: lap?.lap_duration ?? null,
          sectorsS: [lap?.duration_sector_1 ?? null, lap?.duration_sector_2 ?? null],
        },
      });
    }
    return out;
  }, [
    driverA,
    driverB,
    selectedLapA,
    selectedLapB,
    dataA.data,
    dataB.data,
    acr,
    colorFor,
    lapLookup,
  ]);

  const speedChartAnchorRef = useRef<HTMLDivElement | null>(null);
  const scrollToSpeedChart = useCallback(() => {
    speedChartAnchorRef.current?.scrollIntoView({
      behavior: motionEnabled() ? "smooth" : "auto",
      block: "start",
    });
  }, []);
  const splitRows = useMemo(() => {
    const slots = [
      { num: driverA, lapNo: selectedLapA, index: 0 },
      { num: driverB, lapNo: selectedLapB, index: 1 },
      { num: driverC, lapNo: selectedLapC, index: 2 },
    ];

    const rows = slots.flatMap(({ num, lapNo, index }) => {
      if (num === null || lapNo === null) return [];
      const lap = lapLookup.get(`${num}:${lapNo}`);
      if (!lap) return [];

      return [
        {
          num,
          lapNo,
          color: colorFor(num, index),
          acr: acr(num, String(num)),
          s1: lap.duration_sector_1,
          s2: lap.duration_sector_2,
          s3: lap.duration_sector_3,
          lap: lap.lap_duration,
          i1: lap.i1_speed,
          i2: lap.i2_speed,
          st: lap.st_speed,
          tyre: tyreForLap(stints.data ?? [], num, lapNo),
        },
      ];
    });

    return rows;
  }, [
    driverA,
    driverB,
    driverC,
    selectedLapA,
    selectedLapB,
    selectedLapC,
    lapLookup,
    acr,
    colorFor,
    stints.data,
  ]);

  const fastest = useMemo(() => {
    const min = (vals: (number | null)[]) => {
      const nums = vals.filter((v): v is number => v !== null);
      return nums.length ? Math.min(...nums) : null;
    };

    const max = (vals: (number | null)[]) => {
      const nums = vals.filter((v): v is number => v !== null);
      return nums.length ? Math.max(...nums) : null;
    };

    return {
      s1: min(splitRows.map((r) => r.s1)),
      s2: min(splitRows.map((r) => r.s2)),
      s3: min(splitRows.map((r) => r.s3)),
      lap: min(splitRows.map((r) => r.lap)),
      i1: max(splitRows.map((r) => r.i1)),
      i2: max(splitRows.map((r) => r.i2)),
      st: max(splitRows.map((r) => r.st)),
    };
  }, [splitRows]);

  const sectorWinsByDriver = useMemo(() => {
    const wins = new Map<number, SectorWins>();

    for (const row of splitRows) {
      wins.set(row.num, { ...EMPTY_SECTOR_WINS });
    }

    const assign = (key: "s1" | "s2" | "s3") => {
      const best = fastest[key];
      if (best === null) return;

      for (const row of splitRows) {
        if (row[key] !== best) continue;
        const prev = wins.get(row.num) ?? { ...EMPTY_SECTOR_WINS };
        if (!prev[key]) {
          prev[key] = true;
          prev.total += 1;
        }
        wins.set(row.num, prev);
      }
    };

    assign("s1");
    assign("s2");
    assign("s3");

    return wins;
  }, [fastest, splitRows]);

  const isLoading =
    (dataA.isPending && driverA !== null) ||
    (dataB.isPending && driverB !== null) ||
    (dataC.isPending && driverC !== null);
  const isLoadingEventSession =
    meetingKey !== null &&
    (sessionKey === null ||
      sessions.isPending ||
      (sessionKey !== null && (drivers.isPending || laps.isPending)));

  const hasError = dataA.isError || dataB.isError || dataC.isError;

  const noTelemetry =
    driverA !== null &&
    selectedLapA !== null &&
    !dataA.isPending &&
    !dataA.isError &&
    (dataA.data == null || dataA.data.length === 0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const media = window.matchMedia("(max-width: 1023px)");
    const onChange = (event: MediaQueryListEvent) => {
      setIsNarrowViewport(event.matches);
    };

    setIsNarrowViewport(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  // When the session changes (driven by the global Nav picker), clear local state.
  useEffect(() => {
    setDriverA(null);
    setDriverB(null);
    setDriverC(null);

    setLapA(null);
    setLapB(null);
    setLapC(null);
    setSharedLap(null);

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionKey]);

  // If a driver is removed, clear only their lap override.
  useEffect(() => {
    if (driverA === null) setLapA(null);
    if (driverB === null) setLapB(null);
    if (driverC === null) setLapC(null);
  }, [driverA, driverB, driverC, setLapA, setLapB, setLapC]);

  return (
    <div className="relative flex flex-col md:h-full md:overflow-hidden">
      <h1 className="sr-only">F1 telemetry comparison: lap-by-lap driver analysis</h1>
      {isLoadingEventSession && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/80 backdrop-blur-sm">
          <div className="mx-4 w-full max-w-sm rounded-sm border border-panel bg-surface px-4 py-4 text-center shadow-2xl">
            <div className="text-f1red text-small font-black uppercase tracking-eyebrow">
              Loading Event
            </div>
            <div className="mt-2 text-xs text-muted">
              Fetching sessions and loading telemetry context.
            </div>
          </div>
        </div>
      )}

      <div className="border-b border-panel bg-track px-3 py-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-caption font-black uppercase tracking-caps text-muted">
            Driver & track preview
          </span>
          <button
            type="button"
            onClick={() => {
              setIsCardsAccordionOpen((open) => {
                const nextValue = !open;
                trackEvent("telemetry_cards_toggled", {
                  expanded: nextValue,
                });
                return nextValue;
              });
            }}
            className="h-7 border border-panel bg-track px-2 text-caption font-black uppercase tracking-widest text-fg transition-colors hover:border-f1red"
            aria-expanded={isCardsAccordionOpen}
            title={
              isCardsAccordionOpen
                ? "Collapse preview cards"
                : "Expand preview cards"
            }
          >
            {isCardsAccordionOpen ? "Hide" : "Show"}
          </button>
        </div>

        {isCardsAccordionOpen && (() => {
          const TrackSvg = (
            <svg
              viewBox={`0 0 ${TRACK_SVG_W} ${TRACK_SVG_H}`}
              className="relative h-full w-full lg:absolute lg:inset-0"
              role="img"
              aria-label="Lap track preview"
              style={{ background: mapBackgroundColor(lightMode) }}
            >
              <>
                <defs>
                  <TrackSurfaceGradient
                    id={`${trackPreviewId}-card`}
                    lightMode={lightMode}
                  />
                </defs>
                <MapBackground
                  view={{ x: 0, y: 0, w: TRACK_SVG_W, h: TRACK_SVG_H }}
                  lightMode={lightMode}
                />
                {trackPreview && (
                  <>
                    <TrackSurface
                      geom={{
                        pathData: trackPreview.pathData,
                        svgPts: trackPreview.points,
                      }}
                      gradientId={`${trackPreviewId}-card`}
                      lightMode={lightMode}
                      showKerbs={mapShowKerbs}
                    />
                    {miniSectorWinnerSegments.length > 0 ? (
                      miniSectorWinnerSegments.map((segment, idx) => (
                        <path
                          key={`mini-sector-${idx}`}
                          d={segment.d}
                          fill="none"
                          stroke={segment.color}
                          strokeWidth={3.6}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          opacity={0.96}
                        />
                      ))
                    ) : (
                      <polyline
                        ref={trackRouteRef}
                        points={trackPreview.polyline}
                        fill="none"
                        stroke={lightMode ? TOKEN_HEX_LIGHT.fg : TOKEN_HEX.fg}
                        strokeWidth={1.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity={0.55}
                      />
                    )}
                  </>
                )}
                {hoveredTrackPoints.length > 0 && (
                  <>
                    {hoveredTrackPoints.length > 1 &&
                      hoveredTrackPoints.slice(1).map((marker, idx) => {
                        const prev = hoveredTrackPoints[idx]!;
                        const dx = marker.sx - prev.sx;
                        const dy = marker.sy - prev.sy;
                        const dist = Math.hypot(dx, dy);
                        if (dist < 3) return null;
                        return (
                          <line
                            key={`connector-${marker.driver}`}
                            x1={prev.sx}
                            y1={prev.sy}
                            x2={marker.sx}
                            y2={marker.sy}
                            stroke="rgba(255,255,255,0.25)"
                            strokeWidth={1}
                            strokeDasharray="2 2"
                          />
                        );
                      })}
                    {hoveredTrackPoints.map((marker) => {
                      const cx = TRACK_SVG_W / 2;
                      const cy = TRACK_SVG_H / 2;
                      const dx = marker.sx - cx;
                      const dy = marker.sy - cy;
                      const len = Math.hypot(dx, dy) || 1;
                      const tagX = marker.sx + (dx / len) * 13;
                      const tagY = marker.sy + (dy / len) * 13;
                      const textAnchor =
                        tagX < marker.sx
                          ? "end"
                          : tagX > marker.sx
                            ? "start"
                            : "middle";
                      return (
                        <g key={`hover-${marker.driver}`}>
                          <circle cx={marker.sx} cy={marker.sy} r={10} fill={marker.color} opacity={0.22} />
                          <circle cx={marker.sx} cy={marker.sy} r={5} fill={marker.color} stroke="#15151e" strokeWidth={1.5} />
                          <text x={tagX} y={tagY + 2.5} fill={marker.color} fontSize={6.5} fontWeight={800} letterSpacing={0.4} textAnchor={textAnchor} style={{ paintOrder: "stroke" }} stroke="#15151e" strokeWidth={2.5} strokeLinejoin="round">{marker.label}</text>
                          <text x={tagX} y={tagY + 2.5} fill={marker.color} fontSize={6.5} fontWeight={800} letterSpacing={0.4} textAnchor={textAnchor}>{marker.label}</text>
                        </g>
                      );
                    })}
                  </>
                )}
              </>
            </svg>
          );

          const inspectTrackAt = (e: PointerEvent<SVGSVGElement>) => {
            if (!trackPreview) return;
            const svg = e.currentTarget;
            let svgX: number;
            let svgY: number;

            const ctm = svg.getScreenCTM();
            if (ctm) {
              const pt = svg.createSVGPoint();
              pt.x = e.clientX;
              pt.y = e.clientY;
              const transformed = pt.matrixTransform(ctm.inverse());
              svgX = transformed.x;
              svgY = transformed.y;
            } else {
              const rect = svg.getBoundingClientRect();
              svgX = (e.clientX - rect.left) * (TRACK_SVG_W / rect.width);
              svgY = (e.clientY - rect.top) * (TRACK_SVG_H / rect.height);
            }

            const trackDist = nearestTrackDistM(svgX, svgY, trackPreview.points);
            if (trackDist === null || !dataA.data?.length) return;
            // Convert track outline dist back to Driver A's distM axis
            const driverAMaxDist = dataA.data[dataA.data.length - 1]!.distM;
            const progress = trackDist / trackPreview.totalDist;
            const distM = progress * driverAMaxDist;
            pauseLapPlay();
            seekLapDistM(distM);
            setDialogHoveredDistM(distM);
          };

          return (
          <>
          <div
            ref={cardDeckRef}
            className="grid grid-cols-1 gap-1.5 lg:grid-cols-3"
          >
            <DriverLapCard
              slotLabel="Driver A"
              accent={colorFor(driverA, 0)}
              driverTag={acr(driverA, "A")}
              driverName={
                driverA !== null
                  ? (driverByNumber.get(driverA)?.full_name ??
                    acr(driverA, "A"))
                  : "Unselected"
              }
              driverHeadshotUrl={
                driverA !== null
                  ? (driverByNumber.get(driverA)?.headshot_url ?? null)
                  : null
              }
              driver={driverA}
              onDriverChange={(value) => {
                setDriverA(value);
                trackEvent("telemetry_driver_changed", {
                  slot: "a",
                  driver_number: value ?? -1,
                });
              }}
              driverOptions={drivers.data ?? []}
              driverPlaceholder="Select anchor"
              lap={selectedLapA}
              lapOptions={
                driverA !== null ? (lapsByDriver.get(driverA) ?? []) : []
              }
              onLapChange={(value) => {
                setLapA(value);
                trackEvent("telemetry_lap_changed", {
                  slot: "a",
                  lap_number: value ?? -1,
                });
              }}
              onBest={() => {
                trackEvent("telemetry_lap_preset", {
                  slot: "a",
                  preset: "best",
                });
                applyPresetLap("a", "best");
              }}
              onLatest={() => {
                trackEvent("telemetry_lap_preset", {
                  slot: "a",
                  preset: "latest",
                });
                applyPresetLap("a", "latest");
              }}
              bestLap={
                driverA !== null ? (bestLapByDriver.get(driverA) ?? null) : null
              }
              latestLap={
                driverA !== null
                  ? (latestLapByDriver.get(driverA) ?? null)
                  : null
              }
              lapMeta={lapMetaA}
              conditions={lapConditionsA}
              speedTrace={speedTraceA}
              deltaHint={deltaHintA}
              sectorWins={
                driverA !== null
                  ? (sectorWinsByDriver.get(driverA) ?? EMPTY_SECTOR_WINS)
                  : EMPTY_SECTOR_WINS
              }
              sectorAnimationSeed={selectedLapA}
              compact={cardDensity === "compact"}
              disabled={!sessionKey}
            />

            <DriverLapCard
              slotLabel="Driver B"
              accent={colorFor(driverB, 1)}
              driverTag={acr(driverB, "B")}
              driverName={
                driverB !== null
                  ? (driverByNumber.get(driverB)?.full_name ??
                    acr(driverB, "B"))
                  : "Unselected"
              }
              driverHeadshotUrl={
                driverB !== null
                  ? (driverByNumber.get(driverB)?.headshot_url ?? null)
                  : null
              }
              driver={driverB}
              onDriverChange={(value) => {
                setDriverB(value);
                trackEvent("telemetry_driver_changed", {
                  slot: "b",
                  driver_number: value ?? -1,
                });
              }}
              driverOptions={(drivers.data ?? []).filter(
                (d) =>
                  d.driver_number !== driverA && d.driver_number !== driverC,
              )}
              driverPlaceholder="Optional"
              lap={selectedLapB}
              lapOptions={
                driverB !== null ? (lapsByDriver.get(driverB) ?? []) : []
              }
              onLapChange={(value) => {
                setLapB(value);
                trackEvent("telemetry_lap_changed", {
                  slot: "b",
                  lap_number: value ?? -1,
                });
              }}
              onBest={() => {
                trackEvent("telemetry_lap_preset", {
                  slot: "b",
                  preset: "best",
                });
                applyPresetLap("b", "best");
              }}
              onLatest={() => {
                trackEvent("telemetry_lap_preset", {
                  slot: "b",
                  preset: "latest",
                });
                applyPresetLap("b", "latest");
              }}
              bestLap={
                driverB !== null ? (bestLapByDriver.get(driverB) ?? null) : null
              }
              latestLap={
                driverB !== null
                  ? (latestLapByDriver.get(driverB) ?? null)
                  : null
              }
              lapMeta={lapMetaB}
              conditions={lapConditionsB}
              speedTrace={speedTraceB}
              deltaHint={deltaHintB}
              sectorWins={
                driverB !== null
                  ? (sectorWinsByDriver.get(driverB) ?? EMPTY_SECTOR_WINS)
                  : EMPTY_SECTOR_WINS
              }
              sectorAnimationSeed={selectedLapB}
              compact={cardDensity === "compact"}
              disabled={!sessionKey}
            />

            <div
              ref={trackPreviewRef}
              className="flex h-full min-w-0 flex-col border border-panel bg-track p-2"
            >
              <div className="mb-1 flex items-center gap-1.5">
                <span className="text-caption font-black uppercase tracking-caps text-muted">
                  Track position preview
                </span>
                <span className="h-0.5 w-6 bg-f1red" />
                <button
                  type="button"
                  onClick={() => setIsTrackDialogOpen((v) => !v)}
                  className="ml-auto h-7 border border-panel bg-track px-2 text-tiny lg:h-5 font-black uppercase tracking-widest text-muted transition-colors hover:border-f1red hover:text-fg"
                  title={isTrackDialogOpen ? "Close track dialog" : "Expand track"}
                >
                  {isTrackDialogOpen ? "✕ Close" : "↗ Expand"}
                </button>
              </div>

              {trackPreview ? (
                <div className="relative aspect-[3/2] overflow-hidden border border-panel bg-track lg:aspect-auto lg:min-h-[112px] lg:flex-1">
                  {TrackSvg}
                </div>
              ) : (
                <div className="flex min-h-[112px] flex-1 items-center justify-center border border-panel bg-track px-3 text-center text-xs text-muted">
                  Select Driver A and a valid lap to draw the track.
                </div>
              )}
            </div>
          </div>

          {/* Track dialog — full-screen modal with interactive hover */}
          {isTrackDialogOpen &&
            trackPreview &&
            typeof document !== "undefined" &&
            createPortal(
              (
            <div
              className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/75 p-2 backdrop-blur-sm sm:items-center sm:p-4"
              onClick={(e) => { if (e.target === e.currentTarget) setIsTrackDialogOpen(false); }}
            >
              <div className="relative flex h-full w-full max-w-[calc(100vw-1rem)] min-h-0 flex-col gap-2 overflow-y-auto overscroll-contain rounded-sm border border-panel bg-track p-2 shadow-2xl sm:h-[92dvh] sm:max-w-6xl sm:gap-3 sm:p-4 lg:max-w-7xl">
                {/* Dialog header */}
                <div className="sticky -top-2 z-10 -mx-2 -mt-2 flex shrink-0 flex-wrap items-center gap-2 bg-track px-2 pt-2 pb-1 sm:static sm:m-0 sm:p-0">
                  <span className="text-caption font-black uppercase tracking-caps text-muted">
                    Track position preview
                  </span>
                  <span className="h-0.5 w-6 bg-f1red" />
                  {session && (
                    <span className="order-last w-full text-caption text-muted sm:order-none sm:ml-2 sm:w-auto">
                      {session.circuit_short_name} · {session.session_name} · {session.year}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsTrackDialogOpen(false)}
                    className="ml-auto flex h-7 w-7 items-center justify-center border border-panel bg-track text-sm text-muted transition-colors hover:border-f1red hover:text-fg"
                    aria-label="Close dialog"
                  >
                    ✕
                  </button>
                </div>

                {/* Track SVG — interactive */}
                <div className="relative aspect-[3/2] shrink-0 overflow-hidden border border-panel bg-track sm:aspect-auto sm:min-h-[14rem] sm:flex-1 sm:shrink">
                  <svg
                    viewBox={`0 0 ${TRACK_SVG_W} ${TRACK_SVG_H}`}
                    className="relative h-full w-full cursor-crosshair touch-none"
                    role="img"
                    aria-label="Interactive lap track preview"
                    style={{ background: mapBackgroundColor(lightMode) }}
                    onPointerDown={(e) => {
                      // Touch: keep tracking the finger while it drags along the track.
                      if (e.pointerType !== "mouse") e.currentTarget.setPointerCapture(e.pointerId);
                      inspectTrackAt(e);
                    }}
                    onPointerMove={(e) => {
                      if (e.pointerType !== "mouse" && e.buttons === 0) return;
                      inspectTrackAt(e);
                    }}
                  >
                    <defs>
                      <TrackSurfaceGradient
                        id={`${trackPreviewId}-dialog`}
                        lightMode={lightMode}
                      />
                    </defs>
                    <MapBackground
                      view={{ x: 0, y: 0, w: TRACK_SVG_W, h: TRACK_SVG_H }}
                      lightMode={lightMode}
                    />
                    <TrackSurface
                      geom={{
                        pathData: trackPreview.pathData,
                        svgPts: trackPreview.points,
                      }}
                      gradientId={`${trackPreviewId}-dialog`}
                      lightMode={lightMode}
                      showKerbs={mapShowKerbs}
                    />
                    {miniSectorWinnerSegments.length > 0 ? (
                      miniSectorWinnerSegments.map((segment, idx) => (
                        <path
                          key={`mini-sector-dialog-${idx}`}
                          d={segment.d}
                          fill="none"
                          stroke={segment.color}
                          strokeWidth={3.8}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          opacity={0.96}
                        />
                      ))
                    ) : (
                      <polyline
                        ref={trackRouteDialogRef}
                        points={trackPreview.polyline}
                        fill="none"
                        stroke={lightMode ? TOKEN_HEX_LIGHT.fg : TOKEN_HEX.fg}
                        strokeWidth={1.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity={0.55}
                      />
                    )}
                    {trackPreview.finishLine && (
                      <line
                        x1={trackPreview.finishLine.x1}
                        y1={trackPreview.finishLine.y1}
                        x2={trackPreview.finishLine.x2}
                        y2={trackPreview.finishLine.y2}
                        stroke="#ffffff"
                        strokeWidth={2.5}
                        strokeDasharray="1.4 1.4"
                        opacity={0.95}
                      />
                    )}
                    {trackPreview.sectorMarkers.map((marker) => {
                      const color = marker.label === "S1" ? SECTOR_COLORS[1] : SECTOR_COLORS[2];
                      return (
                        <g key={`sector-${marker.label}`}>
                          <line x1={marker.x1} y1={marker.y1} x2={marker.x2} y2={marker.y2} stroke={color} strokeWidth={2} opacity={0.9} />
                          <text x={marker.lx} y={marker.ly} fill={color} fontSize={6} fontWeight={800} textAnchor="middle" stroke="#15151e" strokeWidth={2} style={{ paintOrder: "stroke" }}>{marker.label}</text>
                        </g>
                      );
                    })}
                    {trackPreview.cornerLabels.map((corner) => (
                      <text
                        key={corner.key}
                        x={corner.x}
                        y={corner.y}
                        fill="#9aa5c0"
                        fontSize={5}
                        fontWeight={600}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        stroke="#15151e"
                        strokeWidth={1.6}
                        style={{ paintOrder: "stroke" }}
                      >
                        {corner.label}
                      </text>
                    ))}
                    {dialogTrackMarkers.length > 1 &&
                      dialogTrackMarkers.slice(1).map((marker, idx) => {
                        const prev = dialogTrackMarkers[idx]!;
                        const dx = marker.sx - prev.sx;
                        const dy = marker.sy - prev.sy;
                        if (Math.hypot(dx, dy) < 3) return null;
                        return (
                          <line key={`dlg-conn-${marker.driver}`} x1={prev.sx} y1={prev.sy} x2={marker.sx} y2={marker.sy} stroke="rgba(255,255,255,0.25)" strokeWidth={1} strokeDasharray="2 2" />
                        );
                      })}
                    {dialogTrackMarkers.map((marker) => {
                      const cx = TRACK_SVG_W / 2;
                      const cy = TRACK_SVG_H / 2;
                      const dx = marker.sx - cx;
                      const dy = marker.sy - cy;
                      const len = Math.hypot(dx, dy) || 1;
                      const tagX = marker.sx + (dx / len) * 14;
                      const tagY = marker.sy + (dy / len) * 14;
                      const textAnchor = tagX < marker.sx ? "end" : tagX > marker.sx ? "start" : "middle";
                      return (
                        <g key={`dlg-${marker.driver}`}>
                          <circle cx={marker.sx} cy={marker.sy} r={10} fill={marker.color} opacity={0.22} />
                          <circle cx={marker.sx} cy={marker.sy} r={5} fill={marker.color} stroke="#15151e" strokeWidth={1.5} />
                          <text x={tagX} y={tagY + 2.5} fill={marker.color} fontSize={6.5} fontWeight={800} letterSpacing={0.4} textAnchor={textAnchor} stroke="#15151e" strokeWidth={2.5} strokeLinejoin="round" style={{ paintOrder: "stroke" }}>{marker.label}</text>
                          <text x={tagX} y={tagY + 2.5} fill={marker.color} fontSize={6.5} fontWeight={800} letterSpacing={0.4} textAnchor={textAnchor}>{marker.label}</text>
                        </g>
                      );
                    })}
                  </svg>
                  {dialogTrackMarkers.length === 0 && (
                    <div className="pointer-events-none absolute inset-0 flex items-end justify-center pb-3">
                      <span className="text-caption text-muted">
                        <span className="sm:hidden">Tap or drag along the track to inspect driver data</span>
                        <span className="hidden sm:inline">Move cursor over the track to inspect driver data</span>
                      </span>
                    </div>
                  )}
                </div>

                {/* Driver data cards — shown when hovering the dialog track */}
                {dialogTrackMarkers.length > 0 && (() => {
                  const minS1 = dialogTrackMarkers.reduce<number | null>((m, r) => r.s1 !== null && (m === null || r.s1 < m) ? r.s1 : m, null);
                  const minS2 = dialogTrackMarkers.reduce<number | null>((m, r) => r.s2 !== null && (m === null || r.s2 < m) ? r.s2 : m, null);
                  const minS3 = dialogTrackMarkers.reduce<number | null>((m, r) => r.s3 !== null && (m === null || r.s3 < m) ? r.s3 : m, null);
                  const minLapTime = dialogTrackMarkers.reduce<number | null>((m, r) => r.lapTime !== null && (m === null || r.lapTime < m) ? r.lapTime : m, null);
                  const leaderDistM = Math.max(...dialogTrackMarkers.map((r) => r.distM));
                  const sectorTier = (val: number | null, best: number | null): string => {
                    if (val === null) return "bg-panel";
                    if (best !== null && val === best) return "bg-purple";
                    return "bg-green";
                  };
                  return (
                    <div
                      className="grid shrink-0 grid-cols-1 gap-2 pb-1 sm:overflow-x-auto sm:[grid-template-columns:repeat(var(--track-card-cols),minmax(14rem,1fr))]"
                      style={
                        {
                          "--track-card-cols": dialogTrackMarkers.length,
                        } as CSSProperties
                      }
                    >
                      {dialogTrackMarkers.map((marker) => (
                        <div key={`dlg-data-${marker.driver}`} className="rounded-sm border bg-track p-2.5" style={{ borderColor: `${marker.color}55` }}>
                          {/* Header: headshot + name + time */}
                          <div className="mb-2 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
                            <DriverHeadshot
                              driver={driverByNumber.get(marker.driver)}
                              accent={marker.color}
                              size="xs"
                            />
                            <span
                              className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-caption font-black uppercase tracking-caps"
                              style={{ color: marker.color }}
                              title={driverByNumber.get(marker.driver)?.full_name ?? marker.label}
                            >
                              {driverByNumber.get(marker.driver)?.full_name ?? marker.label}
                            </span>
                            <span className="font-mono text-caption text-muted" title="Elapsed lap time at this point">{formatLapTime(marker.timeS)}</span>
                          </div>

                          {/* Lap summary */}
                          <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-sm border border-panel bg-black/20 px-2 py-1.5">
                            <div>
                              <div className="text-micro uppercase tracking-widest text-muted">
                                Lap{marker.lapNo !== null ? ` ${marker.lapNo}` : ""}
                              </div>
                              <div className="flex items-baseline gap-1.5">
                                <span
                                  className={`font-mono text-sm font-bold ${
                                    marker.lapTime !== null && marker.lapTime === minLapTime && dialogTrackMarkers.length > 1
                                      ? "text-purple"
                                      : "text-fg"
                                  }`}
                                >
                                  {marker.lapTime !== null ? formatLapTime(marker.lapTime) : "—"}
                                </span>
                                {marker.lapTime !== null && minLapTime !== null && marker.lapTime > minLapTime && (
                                  <span className="font-mono text-caption text-f1red">
                                    +{(marker.lapTime - minLapTime).toFixed(3)}
                                  </span>
                                )}
                              </div>
                            </div>
                            {marker.tyre && (
                              <div
                                className="flex items-center gap-1"
                                title={`${marker.tyre.compound} tyre · ${marker.tyre.age} lap${marker.tyre.age === 1 ? "" : "s"} old at lap start · stint ${marker.tyre.stintNumber}`}
                              >
                                <span className="scale-75">
                                  <CompoundRing compound={marker.tyre.compound} />
                                </span>
                                <span className="font-mono text-caption text-fg">
                                  {marker.tyre.age}L
                                </span>
                              </div>
                            )}
                            {marker.pitOutLap && (
                              <span className="rounded-sm border border-panel px-1 text-micro font-black uppercase tracking-widest text-muted">
                                Out lap
                              </span>
                            )}
                            <div className="ml-auto text-right">
                              <div className="text-micro uppercase tracking-widest text-muted">
                                {Math.round(marker.lapProgress * 100)}% lap
                              </div>
                              <div className="font-mono text-caption text-fg" title="Distance behind the leading car at this moment">
                                {leaderDistM - marker.distM < 0.5
                                  ? "Ahead"
                                  : `−${toDisplayShortDistanceM(leaderDistM - marker.distM, metricSystem).toFixed(0)} ${shortDistanceUnitLabel(metricSystem)}`}
                              </div>
                            </div>
                          </div>

                          {/* Live telemetry */}
                          <div className="mb-3 grid grid-cols-2 gap-x-3 gap-y-1.5">
                            <div>
                              <div className="text-tiny uppercase tracking-widest text-muted">Speed</div>
                              <div className="font-mono text-sm font-bold text-fg">{toDisplaySpeed(marker.speed, metricSystem).toFixed(0)} <span className="text-tiny text-muted">{speedUnitLabel(metricSystem)}</span></div>
                            </div>
                            <div>
                              <div className="text-tiny uppercase tracking-widest text-muted">Gear</div>
                              <div className="font-mono text-sm font-bold text-fg">{marker.gear}</div>
                            </div>
                            <div>
                              <div className="text-tiny uppercase tracking-widest text-muted">Throttle</div>
                              <div className="flex items-center gap-1.5">
                                <div className="h-1.5 flex-1 rounded-full bg-panel overflow-hidden">
                                  <div className="h-full rounded-full bg-green" style={{ width: `${marker.throttle}%` }} />
                                </div>
                                <span className="font-mono text-caption text-fg w-7 text-right">{Math.round(marker.throttle)}%</span>
                              </div>
                            </div>
                            <div>
                              <div className="text-tiny uppercase tracking-widest text-muted">Brake</div>
                              <div className="flex items-center gap-1.5">
                                <div className="h-1.5 flex-1 rounded-full bg-panel overflow-hidden">
                                  <div className="h-full rounded-full bg-f1red" style={{ width: `${marker.brake}%` }} />
                                </div>
                                <span className="font-mono text-caption text-fg w-7 text-right">{Math.round(marker.brake)}%</span>
                              </div>
                            </div>
                            <div className="col-span-2">
                              <div className="text-tiny uppercase tracking-widest text-muted">DRS</div>
                              <div className={`text-caption font-bold ${marker.drs > 10 ? "text-green-fg" : "text-muted"}`}>{marker.drs > 10 ? "Active" : "Closed"}</div>
                            </div>
                          </div>

                          {/* Sectors inline */}
                          <div className="border-t border-panel pt-2">
                            <div className="flex gap-2">
                              {(["s1", "s2", "s3"] as const).map((sk, si) => {
                                const dur = marker[sk];
                                const best = [minS1, minS2, minS3][si]!;
                                const segs = [marker.seg1, marker.seg2, marker.seg3][si];
                                const isFastest = dur !== null && best !== null && dur === best;
                                return (
                                  <div key={sk} className="flex-1 min-w-0">
                                    <div className="text-micro uppercase tracking-widest text-muted mb-0.5">S{si + 1}</div>
                                    {/* Sector bar + mini-segments */}
                                    <div className="flex flex-col gap-[2px] mb-1">
                                      <div className={`h-[5px] rounded-sm ${sectorTier(dur, best)}`} />
                                      {segs && segs.length > 0 && (
                                        <div className="flex h-[3px] gap-px overflow-hidden rounded-sm">
                                          {segs.map((code, idx) => (
                                            <div key={idx} className={`h-full flex-1 ${minisectorClass(code)}`} />
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                    <span className={`font-mono text-tiny leading-none ${isFastest ? "text-purple font-bold" : "text-fg"}`}>
                                      {dur !== null ? formatLapTime(dur) : "—"}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>

                            {/* Speed traps */}
                            {(marker.i1 !== null || marker.i2 !== null || marker.st !== null) && (
                              <div className="mt-2 flex gap-3">
                                {marker.i1 !== null && (
                                  <div>
                                    <div className="text-micro uppercase tracking-widest text-muted">I1</div>
                                    <div className="font-mono text-caption text-fg">{toDisplaySpeed(marker.i1, metricSystem).toFixed(0)}</div>
                                  </div>
                                )}
                                {marker.i2 !== null && (
                                  <div>
                                    <div className="text-micro uppercase tracking-widest text-muted">I2</div>
                                    <div className="font-mono text-caption text-fg">{toDisplaySpeed(marker.i2, metricSystem).toFixed(0)}</div>
                                  </div>
                                )}
                                {marker.st !== null && (
                                  <div>
                                    <div className="text-micro uppercase tracking-widest text-muted">ST</div>
                                    <div className="font-mono text-caption text-fg">{toDisplaySpeed(marker.st, metricSystem).toFixed(0)}</div>
                                  </div>
                                )}
                                <div className="self-end text-micro text-muted">{speedUnitLabel(metricSystem)}</div>
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>
            </div>
              ),
              document.body,
            )}
        </>
          );
        })()}

        {isLoading && (
          <span className="mt-1 block text-xs text-f1red">
            Loading telemetry...
          </span>
        )}
      </div>

      <div
        className="panel-scroll space-y-2 bg-track px-3 pb-3 pt-1"
      >
        {(() => {
          if (hasError) {
            return (
              <ErrorMessage message="Failed to load telemetry for a selected driver" />
            );
          }

          if (!driverA || !selectedLapA) {
            return (
              <div className="flex h-full items-center justify-center text-caption font-bold uppercase tracking-widest text-muted">
                Select Driver A and a lap to view telemetry
              </div>
            );
          }

          if (noTelemetry) {
            return (
              <div className="flex h-full items-center justify-center text-sm text-muted">
                No telemetry available for this lap - try another lap or driver
              </div>
            );
          }

          return (
            <div ref={chartsRef} className="flex flex-col gap-3">
              <div className="mb-1 flex flex-wrap items-center gap-3 text-xs sm:gap-5">
                {plotSlots.map((s) => {
                  const lapForSlot =
                    s.num === driverA
                      ? selectedLapA
                      : s.num === driverB
                        ? selectedLapB
                        : selectedLapC;

                  return (
                    <span
                      key={`${s.num}-${lapForSlot ?? "na"}`}
                      className="flex items-center gap-1.5"
                    >
                      <span
                        className="inline-block h-0.5 w-6"
                        style={{ background: s.color }}
                      />
                      <span className="font-bold" style={{ color: s.color }}>
                        {s.label} · L{lapForSlot ?? "-"}
                      </span>
                    </span>
                  );
                })}
                <div className="flex flex-wrap items-center gap-1.5 text-tiny uppercase tracking-caps text-muted">
                  <span className="font-black">Corner speed</span>
                  {CORNER_SPEED_LEGEND.map((item) => {
                    const shown = cornerZoneVisibility[item.speedClass];
                    return (
                      <button
                        key={item.label}
                        type="button"
                        aria-pressed={shown}
                        onClick={() =>
                          setSetting(
                            TELEMETRY_CORNER_ZONE_SETTINGS[item.speedClass],
                            !shown,
                          )
                        }
                        className={`inline-flex items-center gap-1 rounded-sm border px-1.5 py-1 uppercase tracking-caps transition-colors hover:border-muted ${
                          shown
                            ? "border-panel bg-surface"
                            : "border-dashed border-panel bg-transparent opacity-50"
                        }`}
                        title={`${shown ? "Hide" : "Show"} ${item.label.toLowerCase()} speed corner bands on the charts (${item.range} km/h apex speed)`}
                      >
                        <span
                          className="h-2 w-2 rounded-sm border border-fg/20"
                          style={{ background: shown ? item.color : "transparent" }}
                        />
                        <span
                          className={`font-black ${shown ? "text-fg/85" : "text-muted line-through"}`}
                        >
                          {item.label}
                        </span>
                        <span className="font-mono normal-case text-muted">
                          {item.range} km/h
                        </span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => {
                      const next = !anyCornerZoneShown;
                      for (const key of Object.values(TELEMETRY_CORNER_ZONE_SETTINGS)) {
                        setSetting(key, next);
                      }
                    }}
                    className="rounded-sm border border-panel bg-surface px-1.5 py-1 font-black uppercase tracking-caps text-muted transition-colors hover:border-muted hover:text-fg"
                    title={
                      anyCornerZoneShown
                        ? "Hide all corner speed bands on the charts"
                        : "Show all corner speed bands on the charts"
                    }
                  >
                    {anyCornerZoneShown ? "Hide all" : "Show all"}
                  </button>
                </div>
              </div>

              <TelemetryLapPlaybackBar
                playing={lapPlaying}
                speed={lapSpeed}
                timeS={lapTimeS}
                durationS={lapDurationS}
                disabled={noTelemetry}
                onTogglePlay={() => {
                  if (!lapPlaying) {
                    setHoveredDistM(null);
                    trackEvent("telemetry_lap_replay_play", {
                      speed: lapSpeed,
                    });
                  }
                  toggleLapPlay();
                }}
                onSeekStart={() => seekLapTimeS(0)}
                onSeekEnd={() => seekLapTimeS(lapDurationS)}
                onSetSpeed={(next) => {
                  setLapSpeed(next);
                  trackEvent("telemetry_lap_replay_speed", { speed: next });
                }}
                onSeekTimeS={seekLapTimeS}
              />

              <SplitsTable rows={splitRows} fastest={fastest} />

              <div ref={speedChartAnchorRef} className="scroll-mt-2">
                <TelemetryChart
                  title={`Speed (${speedUnit})`}
                  xData={xDist}
                  cornerMarkers={telemetryCornerMarkers}
                  cornerZones={chartCornerZones}
                  showCornerAxis
                  showCornerZoneLabels
                  cornerSpeedClasses={visibleCornerSpeedClasses}
                  yMin={0}
                  yMax={speedChartMax}
                  height={280}
                  interactiveControls
                  onHoverX={handleChartHoverX}
                  activeX={chartActiveX}
                  legendUnit={speedUnit}
                  distanceUnit={distanceUnit}
                  distanceScale={distanceScale}
                  series={speedSeries}
                />
              </div>
              <TelemetryChart
                title="Throttle (%)"
                xData={xDist}
                cornerMarkers={telemetryCornerMarkers}
                cornerZones={chartCornerZones}
                showCornerAxis
                yMin={0}
                yMax={100}
                height={210}
                interactiveControls
                onHoverX={handleChartHoverX}
                activeX={chartActiveX}
                legendUnit="%"
                distanceUnit={distanceUnit}
                distanceScale={distanceScale}
                series={throttleSeries}
              />
              <TelemetryChart
                title="Brake"
                xData={xDist}
                cornerMarkers={telemetryCornerMarkers}
                cornerZones={chartCornerZones}
                showCornerAxis
                yMin={0}
                yMax={100}
                height={200}
                interactiveControls
                onHoverX={handleChartHoverX}
                activeX={chartActiveX}
                legendUnit="%"
                distanceUnit={distanceUnit}
                distanceScale={distanceScale}
                series={brakeSeries}
              />
              <DriverActionChart
                lanes={actionLanes}
                xData={xDist}
                cornerMarkers={telemetryCornerMarkers}
                onHoverX={handleChartHoverX}
                activeX={chartActiveX}
                distanceUnit={distanceUnit}
                distanceScale={distanceScale}
              />
              <TelemetryChart
                title="Gear"
                xData={xDist}
                cornerMarkers={telemetryCornerMarkers}
                cornerZones={chartCornerZones}
                showCornerAxis
                yMin={0}
                yMax={9}
                height={210}
                interactiveControls
                onHoverX={handleChartHoverX}
                activeX={chartActiveX}
                legendUnit="gear"
                legendDecimals={0}
                distanceUnit={distanceUnit}
                distanceScale={distanceScale}
                series={gearSeries}
              />
              <TelemetryChart
                title="RPM"
                xData={xDist}
                cornerMarkers={telemetryCornerMarkers}
                cornerZones={chartCornerZones}
                showCornerAxis
                yMin={0}
                yMax={15000}
                height={220}
                interactiveControls
                onHoverX={handleChartHoverX}
                activeX={chartActiveX}
                legendUnit="rpm"
                distanceUnit={distanceUnit}
                distanceScale={distanceScale}
                series={rpmSeries}
              />

              {deltaSeries.length > 0 && (
                <div className={PANEL}>
                  <div className={PANEL_TITLE}>
                    Delta vs {acr(driverA, "A")}
                    <span className="ml-2 font-normal normal-case tracking-normal text-muted">
                      (+ = compared driver ahead; − = {acr(driverA, "A")} ahead)
                    </span>
                    <span className="ml-2 inline-flex items-center gap-1">
                      <span className="h-1.5 w-3 rounded-full" style={{ backgroundColor: colorFor(driverA, 0) }} />
                      {acr(driverA, "A")} reference
                    </span>
                  </div>
                  <TelemetryChart
                    title=""
                    xData={xDist}
                    cornerMarkers={telemetryCornerMarkers}
                    cornerZones={chartCornerZones}
                    showCornerAxis
                    height={220}
                    interactiveControls
                    onHoverX={handleChartHoverX}
                    activeX={chartActiveX}
                    legendUnit="s"
                    distanceUnit={distanceUnit}
                    distanceScale={distanceScale}
                    deltaReferenceColor={colorFor(driverA, 0)}
                    series={deltaSeries}
                  />
                </div>
              )}

              <CornerAnalysis
                zones={telemetryCornerZones}
                laps={cornerAnalysisLaps}
                onHoverDistance={handleChartHoverX}
                onFocusSegment={scrollToSpeedChart}
              />
            </div>
          );
        })()}
      </div>
    </div>
  );
}

function DriverSelect({
  label,
  value,
  onChange,
  options,
  disabled,
  placeholder,
}: {
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
  options: { driver_number: number; name_acronym: string; full_name: string }[];
  disabled: boolean;
  placeholder: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className={LABEL}>{label}</span>
      <select
        value={value ?? ""}
        onChange={(e) => onChange(Number(e.target.value) || null)}
        disabled={disabled}
        className={`${SELECT} min-w-0 w-full`}
      >
        <option value="">{placeholder}</option>
        {options.map((d) => (
          <option key={d.driver_number} value={d.driver_number}>
            {d.name_acronym} - {d.full_name}
          </option>
        ))}
      </select>
    </div>
  );
}

function DriverLapCard({
  slotLabel,
  accent,
  driverTag,
  driverName,
  driverHeadshotUrl,
  driver,
  onDriverChange,
  driverOptions,
  driverPlaceholder,
  lap,
  lapOptions,
  onLapChange,
  onBest,
  onLatest,
  bestLap,
  latestLap,
  lapMeta,
  conditions,
  speedTrace,
  deltaHint,
  sectorWins,
  sectorAnimationSeed,
  compact,
  disabled,
}: {
  slotLabel: string;
  accent: string;
  driverTag: string;
  driverName: string;
  driverHeadshotUrl: string | null;
  driver: number | null;
  onDriverChange: (value: number | null) => void;
  driverOptions: {
    driver_number: number;
    name_acronym: string;
    full_name: string;
  }[];
  driverPlaceholder: string;
  lap: number | null;
  lapOptions: number[];
  onLapChange: (value: number | null) => void;
  onBest: () => void;
  onLatest: () => void;
  bestLap: number | null;
  latestLap: number | null;
  lapMeta: LapMeta;
  conditions: LapConditions;
  speedTrace: number[];
  deltaHint: DeltaHint;
  sectorWins: SectorWins;
  sectorAnimationSeed: number | null;
  compact: boolean;
  disabled: boolean;
}) {
  const speedStats = useMemo(() => sparklineStats(speedTrace), [speedTrace]);
  const [headshotFailed, setHeadshotFailed] = useState(false);
  const safeHeadshotUrl = toSafeExternalUrl(driverHeadshotUrl);

  useEffect(() => {
    setHeadshotFailed(false);
  }, [safeHeadshotUrl, driver]);

  const hasHeadshot = !!safeHeadshotUrl && !headshotFailed;
  const avatarLabel = driverTag.toUpperCase().slice(0, 3);
  const isBestSelected =
    lap !== null && bestLap !== null && Number(lap) === Number(bestLap);
  const isLatestSelected =
    lap !== null && latestLap !== null && Number(lap) === Number(latestLap);

  const metricSystem = useSettings((s) => s.metricSystem);
  const speedUnit = speedUnitLabel(metricSystem);
  const hasLapTime = /^\d/.test(lapMeta.timeText);
  const chip =
    "inline-flex h-5 shrink-0 items-center border px-1.5 text-tiny font-bold tracking-widest";
  const presetClass = (selected: boolean, selectedTone: string) =>
    `inline-flex h-6 items-center px-2 text-tiny font-bold uppercase tracking-widest transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
      selected ? selectedTone : "text-muted hover:text-fg"
    }`;

  return (
    <div
      className="flex h-full min-w-0 flex-col border border-t-2 border-panel bg-track p-2"
      style={{ borderTopColor: accent }}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <div className="relative h-8 w-8 shrink-0 overflow-hidden rounded-sm border border-panel bg-surface">
            {hasHeadshot ? (
              <img
                src={safeHeadshotUrl}
                alt={`${driverName} profile`}
                className="h-full w-full object-cover"
                onError={() => setHeadshotFailed(true)}
                loading="lazy"
              />
            ) : (
              <span className="flex h-full w-full items-center justify-center text-caption font-black uppercase tracking-caps text-muted">
                {avatarLabel}
              </span>
            )}
          </div>

          <div className="min-w-0">
            <span className="block text-tiny font-black uppercase tracking-caps text-muted">
              {slotLabel}
            </span>
            <span
              className="block truncate text-small font-black uppercase leading-tight tracking-widest"
              style={{ color: accent }}
              title={driverName}
            >
              {driverTag}
            </span>
          </div>
        </div>
        <div
          className="flex shrink-0 items-center gap-1"
          title={`Sectors won on the selected lap: ${sectorWins.total} of 3`}
        >
          <SectorChip
            label="S1"
            active={sectorWins.s1}
            animationSeed={sectorAnimationSeed}
          />
          <SectorChip
            label="S2"
            active={sectorWins.s2}
            animationSeed={sectorAnimationSeed}
          />
          <SectorChip
            label="S3"
            active={sectorWins.s3}
            animationSeed={sectorAnimationSeed}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_108px]">
        <DriverSelect
          label="Driver"
          value={driver}
          onChange={onDriverChange}
          options={driverOptions}
          disabled={disabled}
          placeholder={driverPlaceholder}
        />

        <div className="flex min-w-0 flex-col gap-1">
          <span className={LABEL}>Lap</span>
          <select
            value={lap ?? ""}
            onChange={(e) => onLapChange(Number(e.target.value) || null)}
            disabled={disabled || driver === null}
            className={`${SELECT} min-w-0`}
          >
            <option value="">Select</option>
            {lapOptions.map((n) => (
              <option key={n} value={n}>
                Lap {n}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="mt-2 border border-panel bg-surface px-2 py-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <span
            className={
              hasLapTime
                ? "font-mono text-base font-bold leading-none tabular-nums text-fg"
                : "text-caption font-bold uppercase tracking-widest text-muted"
            }
          >
            {lapMeta.timeText}
          </span>
          <span className={`${chip} uppercase ${lapMeta.statusClass}`}>
            {lapMeta.statusLabel}
          </span>
          <span
            className={`${chip} ${/\d/.test(deltaHint.text) ? "font-mono" : "uppercase"} ${deltaHint.className}`}
            title="Estimated lap-end delta versus Driver A"
          >
            {deltaHint.text}
          </span>
          <div
            className="ml-auto flex shrink-0 divide-x divide-panel border border-panel bg-track"
            role="group"
            aria-label={`${slotLabel} quick lap`}
          >
            <button
              type="button"
              onClick={onBest}
              disabled={driver === null || bestLap === null}
              aria-pressed={isBestSelected}
              className={presetClass(
                isBestSelected,
                "bg-purple-tint text-purple-fg",
              )}
              title="Select best valid lap"
            >
              Best{bestLap !== null ? ` L${bestLap}` : ""}
            </button>
            <button
              type="button"
              onClick={onLatest}
              disabled={driver === null || latestLap === null}
              aria-pressed={isLatestSelected}
              className={presetClass(
                isLatestSelected,
                "bg-panel text-fg",
              )}
              title="Select latest valid lap"
            >
              Latest{latestLap !== null ? ` L${latestLap}` : ""}
            </button>
          </div>
        </div>

        <LapConditionsRow conditions={conditions} />
      </div>

      {!compact && (
        <div className="mt-2 flex min-h-0 flex-1 flex-col overflow-hidden border border-panel bg-surface">
          <div className="flex items-center justify-between border-b border-panel px-2 py-1">
            <span className="text-caption font-bold uppercase tracking-caps text-muted">
              Speed trace
            </span>
            {speedStats && (
              <span className="font-mono text-tiny text-muted">
                AVG{" "}
                <span className="text-fg">
                  {Math.round(toDisplaySpeed(speedStats.avg, metricSystem))}
                </span>{" "}
                · MAX{" "}
                <span className="text-fg">
                  {Math.round(toDisplaySpeed(speedStats.max, metricSystem))}
                </span>{" "}
                {speedUnit}
              </span>
            )}
          </div>
          <div className="flex flex-1 items-center px-2 py-1.5">
            <SpeedSparkline values={speedTrace} color={accent} />
          </div>
        </div>
      )}
    </div>
  );
}

function LapConditionsRow({ conditions }: { conditions: LapConditions }) {
  const metricSystem = useSettings((s) => s.metricSystem);
  const { tyre, trackTempC, airTempC, rainfall } = conditions;
  if (!tyre && trackTempC === null && airTempC === null) return null;

  const tempUnit = `°${temperatureUnitLabel(metricSystem)}`;
  const fmtTemp = (c: number) =>
    `${Math.round(toDisplayTemperature(c, metricSystem))}${tempUnit}`;
  const item =
    "inline-flex items-center gap-1 text-tiny font-bold uppercase tracking-widest text-muted";

  return (
    <div
      className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-panel pt-1.5"
      data-testid="lap-conditions"
    >
      {tyre && (
        <span
          className={item}
          title={`${tyre.compound} tyre · ${tyre.age} lap${tyre.age === 1 ? "" : "s"} old at lap start · stint ${tyre.stintNumber}`}
        >
          <span className="-my-1 scale-75">
            <CompoundRing compound={tyre.compound} />
          </span>
          <span className="text-fg">
            {tyre.compound === "INTERMEDIATE" ? "INTER" : tyre.compound}
          </span>
          <span className="font-mono normal-case tracking-normal">
            {tyre.age} lap{tyre.age === 1 ? "" : "s"}
          </span>
        </span>
      )}
      {trackTempC !== null && (
        <span className={item} title="Track temperature at lap start">
          Track{" "}
          <span className="font-mono tracking-normal text-fg">
            {fmtTemp(trackTempC)}
          </span>
        </span>
      )}
      {airTempC !== null && (
        <span className={item} title="Air temperature at lap start">
          Air{" "}
          <span className="font-mono tracking-normal text-fg">
            {fmtTemp(airTempC)}
          </span>
        </span>
      )}
      {rainfall && (
        <span
          className="inline-flex h-5 items-center border border-blue-line bg-blue-tint px-1.5 text-tiny font-bold uppercase tracking-widest text-blue-fg"
          title="Rainfall reported at lap start"
        >
          Rain
        </span>
      )}
    </div>
  );
}

function SectorChip({
  label,
  active,
  animationSeed,
}: {
  label: string;
  active: boolean;
  animationSeed: number | null;
}) {
  return (
    <span
      key={`${label}-${animationSeed ?? "none"}-${active ? 1 : 0}`}
      className={`inline-flex h-5 items-center border px-1.5 text-tiny font-black uppercase tracking-widest ${
        active
          ? "border-purple-line bg-purple-tint text-purple-fg animate-[pulse_0.45s_ease-out_1]"
          : "border-panel bg-surface text-muted"
      }`}
      title={active ? `${label} winner` : `${label} not quickest`}
    >
      {label}
    </span>
  );
}

function SpeedSparkline({
  values,
  color,
}: {
  values: number[];
  color: string;
}) {
  const traceRef = useRef<SVGPolylineElement | null>(null);

  const width = 320;
  const height = 34;
  // Keep the 2px stroke inside the viewBox at the trace's min/max.
  const inset = 1.5;
  const hasTrace = values.length >= 2;
  const min = hasTrace ? Math.min(...values) : 0;
  const max = hasTrace ? Math.max(...values) : 0;
  const span = Math.max(1, max - min);

  const points = hasTrace
    ? values
        .map((value, index) => {
          const x = (index / (values.length - 1)) * width;
          const y =
            height - inset - ((value - min) / span) * (height - inset * 2);
          return `${x.toFixed(2)},${y.toFixed(2)}`;
        })
        .join(" ")
    : "";

  useEffect(() => {
    if (!hasTrace || !traceRef.current) return;
    // Trace the speed line like a pen drawing the lap
    // (https://animejs.com/documentation/svg).
    const drawable = createDrawable(traceRef.current);
    const animation = drawLineMotion(drawable, { duration: 520 });
    return () => {
      animation?.revert();
    };
  }, [hasTrace, points]);

  if (!hasTrace) {
    return (
      <div className="flex h-10 items-center justify-center text-caption font-semibold uppercase tracking-caps text-muted">
        No trace
      </div>
    );
  }

  const areaPoints = `0,${height} ${points} ${width},${height}`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="block h-10 w-full"
      preserveAspectRatio="none"
      aria-label="Lap speed sparkline"
      role="img"
    >
      <polyline points={areaPoints} fill={`${color}22`} stroke="none" />
      <polyline
        ref={traceRef}
        points={points}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

function SplitsTable({
  rows,
  fastest,
}: {
  rows: SplitRow[];
  fastest: {
    s1: number | null;
    s2: number | null;
    s3: number | null;
    lap: number | null;
    i1: number | null;
    i2: number | null;
    st: number | null;
  };
}) {
  const metricSystem = useSettings((s) => s.metricSystem);

  if (rows.length === 0) return null;
  const speedUnit = speedUnitLabel(metricSystem);

  const fmt = (v: number | null) => (v === null ? "-" : v.toFixed(3));
  const fmtLap = (v: number | null) => formatLapTime(v);
  const fmtSpeed = (v: number | null) =>
    v === null ? "-" : `${Math.round(toDisplaySpeed(v, metricSystem))}`;
  // Lower sector time = better (min wins); higher speed = better (max wins)
  const clsMin = (v: number | null, best: number | null) =>
    v !== null && best !== null && v === best ? "text-purple" : "text-fg";
  const clsMax = (v: number | null, best: number | null) =>
    v !== null && best !== null && v === best ? "text-blue-fg" : "text-fg";

  const hasSpeedData = rows.some(
    (r) => r.i1 !== null || r.i2 !== null || r.st !== null,
  );

  return (
    <div className={PANEL}>
      <div className={PANEL_TITLE}>Sector splits</div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] font-mono text-xs">
          <thead>
            <tr className="text-caption uppercase tracking-widest text-faint">
              <th className="whitespace-nowrap px-2 py-1 text-left sm:px-3">
                Driver
              </th>
              <th className="whitespace-nowrap px-2 py-1 text-right sm:px-3">
                Lap #
              </th>
              <th
                className="whitespace-nowrap px-2 py-1 text-left sm:px-3"
                title="Tyre compound and age (laps) at the start of the lap"
              >
                Tyre
              </th>
              <th className="whitespace-nowrap px-2 py-1 text-right sm:px-3">
                S1
              </th>
              <th className="whitespace-nowrap px-2 py-1 text-right sm:px-3">
                S2
              </th>
              <th className="whitespace-nowrap px-2 py-1 text-right sm:px-3">
                S3
              </th>
              <th className="whitespace-nowrap px-2 py-1 text-right sm:px-3">
                Lap
              </th>
              {hasSpeedData && (
                <>
                  <th className="whitespace-nowrap px-2 py-1 text-right text-blue-fg sm:px-3">
                    I1
                  </th>
                  <th className="whitespace-nowrap px-2 py-1 text-right text-blue-fg sm:px-3">
                    I2
                  </th>
                  <th
                    className="whitespace-nowrap px-2 py-1 text-right text-blue-fg sm:px-3"
                    title={`Speed trap (${speedUnit})`}
                  >
                    ST
                  </th>
                </>
              )}
            </tr>
          </thead>

          <tbody>
            {rows.map((r) => (
              <tr key={`${r.num}-${r.lapNo}`} className="border-t border-panel">
                <td className="whitespace-nowrap px-2 py-1 sm:px-3">
                  <span className="font-black" style={{ color: r.color }}>
                    {r.acr}
                  </span>
                </td>
                <td className="whitespace-nowrap px-2 py-1 text-right tabular-nums text-muted sm:px-3">
                  {r.lapNo}
                </td>
                <td className="whitespace-nowrap px-2 py-1 text-left sm:px-3">
                  {r.tyre ? (
                    <span
                      className="inline-flex items-center gap-1"
                      title={`${r.tyre.compound} · ${r.tyre.age} lap${r.tyre.age === 1 ? "" : "s"} old`}
                    >
                      <span className="scale-75">
                        <CompoundRing compound={r.tyre.compound} />
                      </span>
                      <span className="tabular-nums text-muted">{r.tyre.age}L</span>
                    </span>
                  ) : (
                    <span className="text-muted">-</span>
                  )}
                </td>
                <td
                  className={`whitespace-nowrap px-2 py-1 text-right tabular-nums sm:px-3 ${clsMin(r.s1, fastest.s1)}`}
                >
                  {fmt(r.s1)}
                </td>
                <td
                  className={`whitespace-nowrap px-2 py-1 text-right tabular-nums sm:px-3 ${clsMin(r.s2, fastest.s2)}`}
                >
                  {fmt(r.s2)}
                </td>
                <td
                  className={`whitespace-nowrap px-2 py-1 text-right tabular-nums sm:px-3 ${clsMin(r.s3, fastest.s3)}`}
                >
                  {fmt(r.s3)}
                </td>
                <td
                  className={`whitespace-nowrap px-2 py-1 text-right tabular-nums font-bold sm:px-3 ${clsMin(
                    r.lap,
                    fastest.lap,
                  )}`}
                >
                  {fmtLap(r.lap)}
                </td>
                {hasSpeedData && (
                  <>
                    <td
                      className={`whitespace-nowrap px-2 py-1 text-right tabular-nums sm:px-3 ${clsMax(r.i1, fastest.i1)}`}
                      title="Intermediate 1 speed"
                    >
                      {fmtSpeed(r.i1)}
                    </td>
                    <td
                      className={`whitespace-nowrap px-2 py-1 text-right tabular-nums sm:px-3 ${clsMax(r.i2, fastest.i2)}`}
                      title="Intermediate 2 speed"
                    >
                      {fmtSpeed(r.i2)}
                    </td>
                    <td
                      className={`whitespace-nowrap px-2 py-1 text-right tabular-nums sm:px-3 ${clsMax(r.st, fastest.st)}`}
                      title={`Speed trap (${speedUnit})`}
                    >
                      {fmtSpeed(r.st)}
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {hasSpeedData && (
        <p className="px-3 py-1 text-caption text-faint">
          I1 / I2 = intermediate speeds · ST = speed trap · unit: {speedUnit} ·
          cyan = fastest
        </p>
      )}
    </div>
  );
}
