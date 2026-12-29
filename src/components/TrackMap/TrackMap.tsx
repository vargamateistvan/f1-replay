import { useMemo, useState, useEffect, useRef, useCallback, type ReactNode } from "react";
import { ErrorMessage } from "@/components/ErrorMessage";
import { RainLayer } from "./layers/RainLayer";
import { useCarDataForLap } from "@/hooks/useCarDataForLap";
import { useCarDataWindow } from "@/hooks/useCarDataWindow";
import { chunkIndexFor } from "@/hooks/useLocationChunks";
import { useCoarseTime } from "@/hooks/useCoarseTime";
import { useStartLightsSound } from "@/hooks/useStartLightsSound";
import {
  computeTrackAutoRotationDeg,
  useTrackOutline,
} from "@/hooks/useTrackMap";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { buildDriverIndexes } from "@/timeline/interpolate";
import {
  isActiveTrackFlag,
  projectToTimingSectors,
  type TrackFlagState,
  type PitLaneStatus,
} from "@/timeline/raceControl";
import { startLightsState } from "@/timeline/startLights";
import { useSettings } from "@/stores/settings";
import { trackEvent } from "@/lib/analytics";
import { animateMotion, motionEnabled, tabSwapMotion } from "@/lib/motion";
import type { Driver, Location, Stint, Weather } from "@/api/types";
import {
  TRACK_SVG_W as SVG_W,
  TRACK_SVG_H as SVG_H,
  TRACK_SVG_PAD,
  TRACK_FIT_ZOOM,
  FOLLOW_ZOOM_W,
  FOLLOW_ZOOM_H,
  TRACK_WHEEL_ZOOM_PER_PIXEL,
  TRACK_WHEEL_LINE_PIXELS,
  TRACK_WHEEL_MAX_DELTA,
  TRACK_DRAG_ROTATION_DEG_PER_PIXEL,
} from "@/constants";
import { getCircuitLayout } from "@/data/circuits";
import { getPitLane } from "@/data/pitLanes";
import { TOKEN_HEX, TOKEN_HEX_LIGHT } from "@/designTokens";
import { useCircuitGeometry } from "@/hooks/useCircuitGeometry";
import {
  clampFollowView,
  fitRotatedTrack,
  lerpCameraView,
  visibleViewSize,
  type CameraView,
} from "./trackCamera";
import {
  mapBackgroundColor,
  normalizeDeg,
  overlayBackgroundColor,
} from "./trackMapFormat";
import {
  buildBrakingHotspots,
  buildDeltaSegments,
  buildElevationSegments,
  buildHeatSegments,
  buildMarshalHeatmapSegments,
  buildPitLanePath,
  buildTrackGeometry,
  carDataAt,
  projectToSvg,
} from "./trackGeometry";
import { buildStatusBadges, type ActiveTrackVehicles } from "./statusBadges";
import { exportTrackSnapshot } from "./exportSnapshot";
import {
  SectorBoundaryMarkers,
  SectorClipPaths,
  StartFinishLine,
  TrackConditionRibbon,
  TrackSurface,
  TrackSurfaceGradient,
} from "./layers/TrackSurfaceLayers";
import {
  MarshalFlagSegments,
  SectorFlagTints,
  TrackFlagColors,
} from "./layers/FlagLayers";
import {
  BrakingHotspots,
  SpeedHeatLayer,
  TintedSegmentLayer,
} from "./layers/TelemetryLayers";
import {
  CircuitLayoutOverlays,
  CornerNumbers,
  MarshalHeatmapLayer,
  MarshalSectorDots,
} from "./layers/CircuitLayers";
import { MotionCarLayer } from "./layers/MotionCarLayer";
import { MotionPitWindowLayer } from "./layers/MotionPitWindowLayer";
import { buildTrackCarPositions } from "@/utils/trackCarPositions";
import { MapBackground } from "./layers/MapBackground";
import { buildRingModel } from "../TrackRing/ringModel";
import { PitRejoinGhost } from "./layers/PitRejoinGhost";
import { PitAccessLight } from "./layers/PitAccessLight";
import { PitWindowBands, PitWindowMarkers } from "./layers/PitWindowLayer";
import { usePitWindow } from "./usePitWindow";
import { StatusBadges } from "./overlays/StatusBadges";
import { TrackControls } from "./overlays/TrackControls";
import { TrackClockPanel, WeatherPanel } from "./overlays/InfoPanels";
import { FocusedDriverHud, LapSpeedLegend } from "./overlays/FocusedDriverHud";
import { Compass, SectorChips } from "./overlays/MapCornerWidgets";
import { PitRejoinPanel } from "./overlays/PitRejoinPanel";
import { StartReplayHint } from "./overlays/StartReplayHint";
import { teamColor } from "@/utils/color";
import { RotateCcw } from "lucide-react";
import { MapWidget, MapWidgetGrid } from "./overlays/MapWidgetLayout";
import { useMapWidgetLayout } from "./overlays/useMapWidgetLayout";

export type { ActiveTrackVehicles } from "./statusBadges";

const ROTATION_STEP_DEG = 15;
const ZOOM_STEP = 0.2;
const ZOOM_MIN = 0.6;
const ZOOM_MAX = 3;
const FOLLOW_CAMERA_FOCUS_ALPHA = 0.35;
const FOLLOW_CAMERA_RETURN_ALPHA = 0.2;

interface Props {
  readonly sessionKey: number | null;
  readonly drivers: Driver[];
  readonly locationData: Location[];
  readonly sessionStartMs: number;
  readonly previewTimeMs?: number;
  readonly sessionGmtOffset?: string | null;
  readonly focusDriver?: number | null;
  readonly pulseDrivers?: readonly number[];
  readonly circuitShortName?: string | null;
  readonly circuitKey?: number | null;
  readonly year?: number | null;
  readonly activeCompounds?: ReadonlyMap<
    number,
    { compound: Stint["compound"]; age: number }
  >;
  readonly battlingDrivers?: ReadonlySet<number>;
  readonly retiredDrivers?: ReadonlySet<number>;
  readonly focusDriverLap?: number | null;
  /** Latest gap to leader per driver; enables the pit rejoin projection for
   * the focused driver when set (races only). */
  readonly pitRejoinGaps?: ReadonlyMap<number, number> | null;
  readonly showPitProjection?: boolean;
  readonly showPitNowWidget?: boolean;
  /** Current race leader; stale 0 s gaps on other cars are ignored. */
  readonly leaderNumber?: number | null;
  readonly weatherOverlay?: Weather | null;
  readonly weatherEntries?: readonly Weather[];
  readonly weather?: Weather | null;
  readonly trackFlagState?: TrackFlagState | null;
  readonly pitLaneStatus?: PitLaneStatus | null;
  readonly activeTrackVehicles?: ActiveTrackVehicles | null;
  readonly safetyCarSirenOn?: boolean;
  readonly showSectorBox?: boolean;
  readonly showTrackControls?: boolean;
  readonly showCompass?: boolean;
  readonly showFocusedHud?: boolean;
  readonly focusedTelemetryOverlay?: ReactNode;
  /** True when the all-driver car_data window is already being fetched
   * (leaderboard telemetry columns) — reuse it for the HUD instead of
   * per-driver requests. */
  readonly sharedAllDriverWindow?: boolean;
  readonly telemetryEnabled?: boolean;
  readonly raceLeader?: Driver | null;
  readonly fiaStewardsMessage?: string | null;
  /** Session-relative ms of race start; drives the start-lights badge. */
  readonly lightsOutMs?: number | null;
  readonly showTrackScreenshot?: boolean;
  readonly showStartReplayHint?: boolean;
  readonly onSelectDriver?: (driverNumber: number) => void;
  /** When set, shows a shortcut to the track map settings. */
  readonly onOpenSettings?: () => void;
  /** When set, shows a button that switches to the 3D map. */
  readonly onEnter3d?: () => void;
  /** When set, shows a button that switches to the ring view. */
  readonly onEnterRing?: () => void;
}

/**
 * Orchestrates the track map: owns data hooks, zoom/rotation state and the
 * follow camera, then composes memoized SVG layers (`layers/`) and HTML
 * overlays (`overlays/`). Session-static layers only re-render when their
 * inputs change; the car layer and camera are the per-tick work.
 */
export function TrackMap({
  sessionKey,
  drivers,
  locationData,
  sessionStartMs,
  previewTimeMs,
  sessionGmtOffset = "+00:00",
  focusDriver = null,
  pulseDrivers,
  circuitShortName,
  circuitKey = null,
  year = null,
  activeCompounds,
  battlingDrivers,
  retiredDrivers,
  focusDriverLap = null,
  pitRejoinGaps = null,
  showPitProjection = true,
  showPitNowWidget = true,
  leaderNumber = null,
  weatherOverlay = null,
  weatherEntries = [],
  weather = null,
  trackFlagState = null,
  pitLaneStatus = null,
  activeTrackVehicles = null,
  safetyCarSirenOn = false,
  showSectorBox = true,
  showTrackControls = true,
  showCompass = true,
  showFocusedHud = true,
  focusedTelemetryOverlay,
  raceLeader = null,
  fiaStewardsMessage = null,
  lightsOutMs = null,
  sharedAllDriverWindow = false,
  telemetryEnabled = true,
  showTrackScreenshot = true,
  showStartReplayHint = true,
  onSelectDriver,
  onOpenSettings,
  onEnter3d,
  onEnterRing,
}: Props) {
  const chunkPlayheadT = useCoarseTime(100);
  const timelineT = useCoarseTime(250);
  const t = previewTimeMs ?? timelineT;
  const carMotionEnabled = previewTimeMs === undefined;
  const lightMode = useSettings((s) => s.lightMode);
  const metricSystem = useSettings((s) => s.metricSystem);
  const mapShowDriverAcronym = useSettings((s) => s.mapShowDriverAcronym);
  const mapShowDriverNumberInside = useSettings(
    (s) => s.mapShowDriverNumberInside,
  );
  const mapShowMarshalHeatmap = useSettings((s) => s.mapShowMarshalHeatmap);
  const mapShowCornerNumbers = useSettings((s) => s.mapShowCornerNumbers);
  const mapShowKerbs = useSettings((s) => s.mapShowKerbs);
  const mapShowSectorMarkers = useSettings((s) => s.mapShowSectorMarkers);
  const mapShowElevation = useSettings((s) => s.mapShowElevation);
  const mapShowRaceLeader = useSettings((s) => s.mapShowRaceLeader);
  const mapShowFiaStewards = useSettings((s) => s.mapShowFiaStewards);
  const mapStartLightsSound = useSettings((s) => s.mapStartLightsSound);
  const mapShowClock = useSettings((s) => s.mapShowClock);
  const followFocused = useSettings((s) => s.mapFollowFocusedCar);
  const showHeatmap = useSettings((s) => s.mapShowDriverHeatmap);
  const weatherEffects = useSettings((s) => s.mapWeatherEffectsEnabled);
  const isCompactViewport = useMediaQuery("(max-width: 767px)");
  const widgetLayout = useMapWidgetLayout("2d", isCompactViewport);
  const widgetRootRef = widgetLayout.rootRef;
  const [zoomLevel, setZoomLevel] = useState(TRACK_FIT_ZOOM);
  const zoomLevelRef = useRef(zoomLevel);
  zoomLevelRef.current = zoomLevel;
  const [rotationDeg, setRotationDeg] = useState(0);
  const svgRef = useRef<SVGSVGElement>(null);
  const prevFocusDriverRef = useRef<number | null>(focusDriver);
  const cameraViewRef = useRef<CameraView>({ x: 0, y: 0, w: SVG_W, h: SVG_H });
  // Map pane width / height: the SVG letterboxes its viewBox, so a wide pane
  // shows extra room either side and a narrow one above and below.
  const [paneAspect, setPaneAspect] = useState(SVG_W / SVG_H);
  const paneObserverRef = useRef<ResizeObserver | null>(null);
  const paneRef = useCallback((el: HTMLDivElement | null) => {
    widgetRootRef.current = el;
    paneObserverRef.current?.disconnect();
    paneObserverRef.current = null;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry?.contentRect ?? { width: 0, height: 0 };
      if (width <= 0 || height <= 0) return;
      setPaneAspect(Math.round((width / height) * 100) / 100);
    });
    observer.observe(el);
    paneObserverRef.current = observer;
  }, [widgetRootRef]);

  useEffect(() => {
    cameraViewRef.current = { x: 0, y: 0, w: SVG_W, h: SVG_H };
  }, [sessionKey]);

  useEffect(() => {
    if (prevFocusDriverRef.current === focusDriver) return;
    prevFocusDriverRef.current = focusDriver;
    if (!motionEnabled()) return;

    const animation = animateMotion(
      svgRef.current,
      tabSwapMotion({
        opacity: [0.65, 1],
        translateY: [8, 0],
        scale: [0.992, 1],
        duration: 260,
      }),
    );

    return () => {
      animation?.revert();
    };
  }, [focusDriver]);

  const finishPatternId = `finish-checker-${sessionKey ?? "na"}`;
  const trackSurfaceGradientId = `track-surface-gradient-${sessionKey ?? "na"}`;
  const zoomStorageKey = useMemo(
    () =>
      `f1-replay:track-zoom:v2:${sessionKey ?? "none"}:${circuitKey ?? "none"}`,
    [sessionKey, circuitKey],
  );

  const persistZoomLevel = useCallback(
    (next: number) => {
      if (typeof window === "undefined") return;
      try {
        window.localStorage.setItem(zoomStorageKey, String(next));
      } catch {
        // Ignore storage errors (private mode / quota).
      }
    },
    [zoomStorageKey],
  );

  const mapBackground = mapBackgroundColor(lightMode);
  const overlayBackground = overlayBackgroundColor(lightMode);

  // Rolling 5-min car_data window for the focused driver — drives the live HUD overlay.
  const chunkIdx = chunkIndexFor(previewTimeMs ?? chunkPlayheadT);
  const { data: hudRawData } = useCarDataWindow(
    sessionKey,
    showFocusedHud ? focusDriver : null,
    sessionStartMs,
    chunkIdx,
    { sharedAllDriverWindow, enabled: telemetryEnabled },
  );

  // Baked official geometry — loaded on demand for this circuit only.
  const { data: circuitGeom, isPending: bakedPending } = useCircuitGeometry(
    circuitKey,
    year,
  );
  const hasBaked = circuitGeom != null;

  // OpenF1 reports flags per marshal post, so the three-sector view shown in the
  // chips, the ribbon and the no-geometry fallback is a projection. The
  // denominator takes the largest count available: baked marshal sectors and
  // marshal lights disagree on some circuits (Silverstone bakes 16 sectors but
  // 17 lights, and its feed uses 17), and circuits with no baked geometry at all
  // rely purely on what the feed mentions.
  const totalMarshalPosts = Math.max(
    circuitGeom?.marshalSectors?.length ?? 0,
    circuitGeom?.marshalLights?.length ?? 0,
    trackFlagState?.maxMarshalSector ?? 0,
  );
  const timingSectorFlags = useMemo(
    () => projectToTimingSectors(trackFlagState, totalMarshalPosts),
    [trackFlagState, totalMarshalPosts],
  );

  // GPS fallback (no baked data): hand the hook the ordered driver list and
  // let it try a bounded number of drivers inside one query. Iterating here
  // with a per-driver query would fire a laps request for every driver.
  const candidateDrivers = useMemo(
    () =>
      hasBaked || bakedPending ? null : drivers.map((d) => d.driver_number),
    [drivers, hasBaked, bakedPending],
  );
  const { data: outline, isPending } = useTrackOutline(
    sessionKey,
    candidateDrivers,
    circuitKey,
    circuitShortName ?? null,
    undefined,
    year,
  );

  const driverByNumber = useMemo(
    () => new Map(drivers.map((d) => [d.driver_number, d])),
    [drivers],
  );

  // Group location points by driver and build a typed-array index per driver.
  // Rebuilds only when locationData or sessionStartMs changes (not on every frame).
  const locationIndexes = useMemo(
    () => buildDriverIndexes(locationData, sessionStartMs),
    [locationData, sessionStartMs],
  );

  const circuitLayout = useMemo(
    () => (circuitShortName ? getCircuitLayout(circuitShortName) : null),
    [circuitShortName],
  );

  // SVG path + coordinate transform — changes once per session, not per frame.
  const trackGeometry = useMemo(
    () => (outline ? buildTrackGeometry(outline) : null),
    [outline],
  );
  const pitLanePath = useMemo(
    () => circuitGeom ? buildPitLanePath(trackGeometry, getPitLane(circuitKey)) : null,
    [circuitGeom, circuitKey, trackGeometry],
  );
  const pitAccessPoints = useMemo(() => {
    const lane = getPitLane(circuitKey);
    if (!pitLanePath || !trackGeometry || !lane) return null;
    const end = lane.x.length - 1;
    return {
      entry: projectToSvg(trackGeometry, lane.x[0]!, lane.y[0]!),
      exit: projectToSvg(trackGeometry, lane.x[end]!, lane.y[end]!),
    };
  }, [pitLanePath, trackGeometry, circuitKey]);
  const pitPlacementModel = useMemo(() => {
    if (!trackGeometry || !outline || outline.source === "layout") return null;
    const pitLane = getPitLane(circuitKey);
    if (!pitLane) return null;
    return buildRingModel({
      geom: trackGeometry,
      circuitGeom: null,
      pitLane,
      totalMarshalPosts: 0,
      toScale: true,
    });
  }, [trackGeometry, outline, circuitKey]);
  const pitPlacementHints = useRef(new Map<number, number>());
  useEffect(() => {
    pitPlacementHints.current.clear();
  }, [pitPlacementModel, sessionKey]);

  const defaultRotationDeg = useMemo(
    () =>
      circuitGeom && Number.isFinite(circuitGeom.rotation)
        ? // The circuit geometry is Cartesian (Y-up), while SVG is Y-down.
          // The Y-axis reflection reverses the supplied rotation direction.
          normalizeDeg(-circuitGeom.rotation)
        : computeTrackAutoRotationDeg(outline?.points ?? [], true),
    [circuitGeom, outline],
  );

  useEffect(() => {
    if (isCompactViewport) {
      // Mobile always starts in fit-to-track mode to avoid cropped views
      // from previously persisted desktop zoom/rotation values.
      setZoomLevel(TRACK_FIT_ZOOM);
      setRotationDeg(defaultRotationDeg);
      return;
    }
    if (typeof window === "undefined") {
      setZoomLevel(TRACK_FIT_ZOOM);
      setRotationDeg(defaultRotationDeg);
      return;
    }
    try {
      const savedZoom = window.localStorage.getItem(zoomStorageKey);
      const parsedZoom = savedZoom === null ? Number.NaN : Number(savedZoom);
      setZoomLevel(
        Number.isFinite(parsedZoom)
          ? Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, parsedZoom))
          : TRACK_FIT_ZOOM,
      );

      setRotationDeg(defaultRotationDeg);
    } catch {
      setZoomLevel(TRACK_FIT_ZOOM);
      setRotationDeg(defaultRotationDeg);
    }
  }, [isCompactViewport, zoomStorageKey, defaultRotationDeg]);

  // Fit the rotated outline to the visible pane: never larger than the default
  // fit zoom, and centred, so broadcast rotations (e.g. Mexico City) don't clip.
  const trackFit = useMemo(() => {
    const visible = visibleViewSize(SVG_W, SVG_H, paneAspect);
    return fitRotatedTrack(
      trackGeometry?.svgPts ?? [],
      rotationDeg,
      SVG_W / 2,
      SVG_H / 2,
      visible.w - TRACK_SVG_PAD * 2,
      visible.h - TRACK_SVG_PAD * 2,
      TRACK_FIT_ZOOM,
    );
  }, [trackGeometry, rotationDeg, paneAspect]);

  const rotateBy = useCallback(
    (direction: "left" | "right") => {
      trackEvent("trackmap_rotation_changed", { direction });
      const step =
        direction === "left" ? -ROTATION_STEP_DEG : ROTATION_STEP_DEG;
      setRotationDeg(normalizeDeg(rotationDeg + step));
    },
    [rotationDeg],
  );
  const rotateLeft = useCallback(() => rotateBy("left"), [rotateBy]);
  const rotateRight = useCallback(() => rotateBy("right"), [rotateBy]);

  const zoomBy = useCallback(
    (delta: number) => {
      const next = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoomLevelRef.current + delta));
      if (next === zoomLevelRef.current) return;
      zoomLevelRef.current = next;
      setZoomLevel(next);
      persistZoomLevel(next);
      trackEvent("trackmap_zoom_changed", { zoom: next });
    },
    [persistZoomLevel],
  );
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (event: WheelEvent) => {
      if (event.deltaY === 0 || !Number.isFinite(event.deltaY)) return;
      event.preventDefault();
      const pixels = event.deltaY * (
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? TRACK_WHEEL_LINE_PIXELS
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? svg.clientHeight
            : 1
      );
      const delta = Math.max(-TRACK_WHEEL_MAX_DELTA, Math.min(TRACK_WHEEL_MAX_DELTA, pixels));
      zoomBy(-delta * TRACK_WHEEL_ZOOM_PER_PIXEL);
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [zoomBy, sessionKey, outline, trackGeometry, isPending]);
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    let lastX = 0;
    let totalDelta = 0;
    let dragging = false;
    const stopDrag = () => {
      if (!dragging) return;
      dragging = false;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("blur", stopDrag);
      if (totalDelta !== 0) {
        trackEvent("trackmap_rotation_changed", { direction: totalDelta < 0 ? "left" : "right" });
      }
    };
    const onMove = (event: MouseEvent) => {
      if ((event.buttons & 2) === 0) {
        stopDrag();
        return;
      }
      const delta = event.clientX - lastX;
      lastX = event.clientX;
      totalDelta += delta;
      if (delta !== 0) {
        setRotationDeg((current) => normalizeDeg(current + delta * TRACK_DRAG_ROTATION_DEG_PER_PIXEL));
      }
    };
    const onUp = (event: MouseEvent) => {
      if (event.button === 2) stopDrag();
    };
    const onDown = (event: MouseEvent) => {
      if (event.button !== 2 || dragging) return;
      event.preventDefault();
      dragging = true;
      lastX = event.clientX;
      totalDelta = 0;
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
      window.addEventListener("blur", stopDrag);
    };
    const onContextMenu = (event: MouseEvent) => event.preventDefault();
    svg.addEventListener("mousedown", onDown);
    svg.addEventListener("contextmenu", onContextMenu);
    return () => {
      stopDrag();
      svg.removeEventListener("mousedown", onDown);
      svg.removeEventListener("contextmenu", onContextMenu);
    };
  }, [sessionKey, outline, trackGeometry, isPending]);
  const zoomOut = useCallback(() => zoomBy(-ZOOM_STEP), [zoomBy]);
  const zoomIn = useCallback(() => zoomBy(ZOOM_STEP), [zoomBy]);
  const zoomReset = useCallback(() => {
    trackEvent("trackmap_zoom_reset");
    zoomLevelRef.current = TRACK_FIT_ZOOM;
    setZoomLevel(TRACK_FIT_ZOOM);
    persistZoomLevel(TRACK_FIT_ZOOM);
  }, [persistZoomLevel]);
  const resetRotation = useCallback(() => {
    trackEvent("trackmap_rotation_reset");
    setRotationDeg(defaultRotationDeg);
  }, [defaultRotationDeg]);
  // Fit = the 3D map's "fit track": fitted zoom and broadcast rotation.
  const resetView = useCallback(() => {
    zoomReset();
    setRotationDeg(defaultRotationDeg);
  }, [zoomReset, defaultRotationDeg]);
  const viewModified =
    Math.abs(zoomLevel - TRACK_FIT_ZOOM) > 1e-6 ||
    Math.abs(normalizeDeg(rotationDeg - defaultRotationDeg)) > 1e-6;
  const hasCars = locationIndexes.size > 0;
  const takeSnapshot = useCallback(() => {
    if (!svgRef.current) return;
    trackEvent("trackmap_snapshot_export", { format: "png" });
    exportTrackSnapshot(svgRef.current);
  }, []);

  // Fetch telemetry for the focused driver's last completed lap (driver
  // heatmap). Only fires when a driver is focused, the heatmap is on and a lap
  // number is known; result is cached forever (staleTime: Infinity) so lap
  // changes cost one extra API call.
  const heatDriver = showHeatmap ? focusDriver : null;
  const heatData = useCarDataForLap(
    sessionKey,
    heatDriver,
    focusDriverLap ?? null,
    { enabled: telemetryEnabled },
  );
  const referenceHeatData = useCarDataForLap(
    sessionKey,
    heatDriver,
    focusDriverLap != null && focusDriverLap > 1 ? focusDriverLap - 1 : null,
    { enabled: telemetryEnabled },
  );

  // Derived overlay data — computed only when its layer is visible.
  const showElevation = mapShowElevation && hasBaked;
  const heatSegments = useMemo(
    () => buildHeatSegments(trackGeometry, heatData.data),
    [trackGeometry, heatData.data],
  );
  const elevationSegments = useMemo(
    () =>
      showElevation
        ? buildElevationSegments(
            trackGeometry,
            locationData,
            focusDriver ?? drivers[0]?.driver_number ?? null,
            lightMode,
          )
        : [],
    [
      showElevation,
      trackGeometry,
      focusDriver,
      drivers,
      locationData,
      lightMode,
    ],
  );
  const deltaSegments = useMemo(
    () => buildDeltaSegments(trackGeometry, heatData.data, referenceHeatData.data),
    [trackGeometry, heatData.data, referenceHeatData.data],
  );
  const brakingHotspots = useMemo(
    () => buildBrakingHotspots(trackGeometry, heatData.data),
    [trackGeometry, heatData.data],
  );
  // Shared by the optional marshal heatmap and the per-post flag segments.
  const marshalHeatmapSegments = useMemo(
    () =>
      buildMarshalHeatmapSegments(trackGeometry, circuitGeom?.marshalSectors),
    [trackGeometry, circuitGeom],
  );

  const pitWindowTrack = useMemo(
    () =>
      outline && trackGeometry
        ? {
            geom: trackGeometry,
            points: outline.points,
            toScale: outline.source !== "layout",
          }
        : null,
    [outline, trackGeometry],
  );
  // Pit rejoin and window for the focused car (shared with the 3D map).
  const pitWindowResult = usePitWindow({
    track: pitWindowTrack,
    circuitGeom,
    circuitKey,
    indexes: locationIndexes,
    focusDriver,
    t,
    gaps: pitRejoinGaps,
    leaderNumber,
    trackVehicles: activeTrackVehicles,
    excluded: retiredDrivers,
  });
  const pitWindow = showPitProjection ? pitWindowResult?.window ?? null : null;
  const pitNow = showPitNowWidget ? pitWindowResult?.window ?? null : null;
  const pitWindowVisualAt = pitWindowResult?.computeVisualAt;

  // Current-moment car telemetry for the focused driver — binary search on the
  // rolling 5-min window (same source as FocusedTelemetry). O(log n) per tick.
  const hudData = useMemo(
    () =>
      focusDriver === null ? null : carDataAt(hudRawData, sessionStartMs + t),
    [hudRawData, sessionStartMs, t, focusDriver],
  );

  const startLights = startLightsState(t, lightsOutMs);
  useStartLightsSound(startLights, mapStartLightsSound && lightsOutMs != null);

  if (!sessionKey) {
    return (
      <div className="flex items-center justify-center w-full h-full text-muted text-sm">
        Select a session to load the track
      </div>
    );
  }

  if (isPending && !outline) {
    return (
      <div className="flex items-center justify-center w-full h-full text-muted text-sm">
        Loading track outline…
      </div>
    );
  }

  if (!outline || !trackGeometry) {
    return (
      <div className="w-full h-full">
        <ErrorMessage
          message="No location data available for this session"
          variant="empty"
        />
      </div>
    );
  }

  const { pathData } = trackGeometry;

  const carPositionsForUi = buildTrackCarPositions({
    locationIndexes,
    retiredDrivers,
    t,
    trackGeometry,
    pitPlacementModel,
    pitSegmentHints: pitPlacementHints.current,
  });

  // Follow-cam (opt-in from the toolbar): smoothly zooms/pans towards the
  // focused driver. If a focused car sample is temporarily missing, keep the
  // previous camera to avoid snap-back.
  const focusedPos =
    focusDriver !== null
      ? carPositionsForUi.find((c) => c.num === focusDriver)
      : undefined;
  let nextViewTarget: CameraView = { x: 0, y: 0, w: SVG_W, h: SVG_H };
  if (focusDriver !== null && followFocused) {
    if (focusedPos) {
      const { sx, sy } = projectToSvg(
        trackGeometry,
        focusedPos.x,
        focusedPos.y,
      );
      nextViewTarget = clampFollowView(
        sx,
        sy,
        SVG_W,
        SVG_H,
        FOLLOW_ZOOM_W,
        FOLLOW_ZOOM_H,
      );
    } else {
      nextViewTarget = cameraViewRef.current;
    }
  }

  const cameraAlpha =
    focusDriver !== null
      ? FOLLOW_CAMERA_FOCUS_ALPHA
      : FOLLOW_CAMERA_RETURN_ALPHA;
  const smoothedView = lerpCameraView(
    cameraViewRef.current,
    nextViewTarget,
    cameraAlpha,
  );
  cameraViewRef.current = smoothedView;

  const { x: viewX, y: viewY, w: viewW, h: viewH } = smoothedView;
  const viewBox = `${viewX.toFixed(1)} ${viewY.toFixed(1)} ${viewW.toFixed(1)} ${viewH.toFixed(1)}`;
  const pivotX = viewX + viewW / 2;
  const pivotY = viewY + viewH / 2;
  // The fit applies to the full view and fades out as the follow-cam zooms in,
  // so following a car keeps it centred at the usual follow zoom.
  const fitWeight = Math.max(
    0,
    Math.min(1, (viewW - FOLLOW_ZOOM_W) / (SVG_W - FOLLOW_ZOOM_W)),
  );
  const fitScale = 1 + (trackFit.scale / TRACK_FIT_ZOOM - 1) * fitWeight;
  const scale = zoomLevel * fitScale;
  const shiftX = trackFit.dx * fitWeight * (zoomLevel / TRACK_FIT_ZOOM);
  const shiftY = trackFit.dy * fitWeight * (zoomLevel / TRACK_FIT_ZOOM);
  const zoomTransform = `translate(${pivotX.toFixed(1)} ${pivotY.toFixed(1)}) scale(${scale.toFixed(3)}) translate(${-pivotX.toFixed(1)} ${-pivotY.toFixed(1)})`;
  const trackTransform = `translate(${shiftX.toFixed(1)} ${shiftY.toFixed(1)}) rotate(${rotationDeg.toFixed(1)} ${pivotX.toFixed(1)} ${pivotY.toFixed(1)}) ${zoomTransform}`;

  const focusColor =
    focusDriver !== null
      ? teamColor(driverByNumber.get(focusDriver)?.team_colour, "#ffffff")
      : "#ffffff";

  const hasTrackConditionDisplay =
    isActiveTrackFlag(trackFlagState?.globalFlag) ||
    timingSectorFlags[1] != null ||
    timingSectorFlags[2] != null ||
    timingSectorFlags[3] != null;

  const statusBadges = buildStatusBadges({
    startLights,
    activeTrackVehicles,
    trackFlagState,
    timingSectorFlags,
    raceLeader: mapShowRaceLeader ? raceLeader : null,
    fiaStewardsMessage: mapShowFiaStewards ? fiaStewardsMessage : null,
    lightMode,
  });

  return (
    <div ref={paneRef} className="relative w-full h-full">
      <MapWidgetGrid layout={widgetLayout} />
      {statusBadges.length > 0 && (
        <div className="absolute top-2 left-1/2 z-20 -translate-x-1/2 pointer-events-none">
          <MapWidget layout={widgetLayout} id="status" label="status">
            <StatusBadges badges={statusBadges} positioned={false} />
          </MapWidget>
        </div>
      )}

      <svg
        ref={svgRef}
        viewBox={viewBox}
        className="w-full h-full"
        style={{ background: mapBackground }}
      >
        <defs>
          <TrackSurfaceGradient id={trackSurfaceGradientId} lightMode={lightMode} />
          <pattern
            id={finishPatternId}
            width="4"
            height="4"
            patternUnits="userSpaceOnUse"
          >
            <rect x="0" y="0" width="4" height="4" fill="#ffffff" />
            <rect x="0" y="0" width="2" height="2" fill="#111111" />
            <rect x="2" y="2" width="2" height="2" fill="#111111" />
          </pattern>
          <SectorClipPaths geom={trackGeometry} circuitLayout={circuitLayout} />
        </defs>
        <MapBackground view={smoothedView} lightMode={lightMode} />
        <RainLayer
          enabled={weatherEffects}
          weather={weather}
          view={smoothedView}
          preview={previewTimeMs !== undefined}
        />
        {/* Paint order matters: ribbon → surface → flags → telemetry →
            circuit markup → markers → cars. */}
        <g transform={trackTransform}>
          <TrackConditionRibbon
            pathData={pathData}
            timingSectorFlags={timingSectorFlags}
            circuitLayout={circuitLayout}
          />
          {showElevation && (
            <TintedSegmentLayer
              segments={elevationSegments}
              keyPrefix="elev-shadow"
              strokeWidth={14}
              opacityScale={0.15}
            />
          )}
          <TrackSurface
            geom={trackGeometry}
            gradientId={trackSurfaceGradientId}
            lightMode={lightMode}
            showKerbs={mapShowKerbs}
          />
          {pitLanePath && (
            <path
              data-testid="pit-lane"
              d={pitLanePath}
              fill="none"
              stroke={pitLaneStatus?.lane === "closed" ? TOKEN_HEX.red : pitLaneStatus?.lane === "open" ? TOKEN_HEX.green : lightMode ? TOKEN_HEX_LIGHT.fg : TOKEN_HEX.fg}
              strokeWidth={pitLaneStatus?.lane === "closed" ? 2.5 : 1.5}
              strokeOpacity={pitLaneStatus?.lane === "unknown" || !pitLaneStatus ? 0.6 : 1}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            />
          )}
          {pitAccessPoints && (["entry", "exit"] as const).map((part) => {
            const state = pitLaneStatus?.[part];
            if (!state || state === "unknown") return null;
            const point = pitAccessPoints[part];
            return (
              <PitAccessLight
                key={part}
                part={part}
                state={state}
                x={point.sx}
                y={point.sy}
                rotationDeg={rotationDeg}
              />
            );
          })}
          {trackFlagState && (
            <TrackFlagColors
              pathData={pathData}
              trackFlagState={trackFlagState}
              timingSectorFlags={timingSectorFlags}
              circuitLayout={circuitLayout}
            />
          )}
          <SpeedHeatLayer segments={heatSegments} />
          <TintedSegmentLayer
            segments={deltaSegments}
            keyPrefix="delta"
            strokeWidth={7.5}
          />
          {showElevation && (
            <TintedSegmentLayer
              segments={elevationSegments}
              keyPrefix="elev-accent"
              strokeWidth={2.2}
            />
          )}
          {mapShowMarshalHeatmap && (
            <MarshalHeatmapLayer
              pathData={pathData}
              segments={marshalHeatmapSegments}
            />
          )}
          <CircuitLayoutOverlays
            geom={trackGeometry}
            circuitLayout={circuitLayout}
            hasBaked={hasBaked}
          />
          {mapShowMarshalHeatmap && (
            <MarshalSectorDots
              geom={trackGeometry}
              circuitGeom={circuitGeom ?? null}
            />
          )}
          {trackFlagState && (
            <SectorFlagTints
              geom={trackGeometry}
              circuitGeom={circuitGeom ?? null}
              circuitLayout={circuitLayout}
              trackFlagState={trackFlagState}
              timingSectorFlags={timingSectorFlags}
            />
          )}
          <MarshalFlagSegments
            pathData={pathData}
            segments={marshalHeatmapSegments}
            trackFlagState={trackFlagState}
          />
          {mapShowCornerNumbers && (
            <CornerNumbers
              geom={trackGeometry}
              circuitGeom={circuitGeom ?? null}
              rotationDeg={rotationDeg}
              lightMode={lightMode}
            />
          )}
          <BrakingHotspots hotspots={brakingHotspots} />
          <StartFinishLine
            geom={trackGeometry}
            patternId={finishPatternId}
            lightMode={lightMode}
          />
          {mapShowSectorMarkers && (
            <SectorBoundaryMarkers
              geom={trackGeometry}
              rotationDeg={rotationDeg}
              lightMode={lightMode}
            />
          )}
          {pitWindow &&
            focusedPos &&
            (carMotionEnabled && pitWindowVisualAt ? (
              <MotionPitWindowLayer
                motionEnabled={carMotionEnabled}
                staticTimeMs={previewTimeMs}
                seedWindow={pitWindow}
                computeVisualAt={pitWindowVisualAt}
                geom={trackGeometry}
                rotationDeg={rotationDeg}
                focusColor={focusColor}
              />
            ) : (
              <>
                <PitWindowBands geom={trackGeometry} window={pitWindow} />
                <PitWindowMarkers
                  geom={trackGeometry}
                  window={pitWindow}
                  rotationDeg={rotationDeg}
                />
                {pitWindow.ghost && (
                  <PitRejoinGhost
                    geom={trackGeometry}
                    ghost={pitWindow.ghost}
                    labelTravel={pitWindow.labelTravel}
                    color={focusColor}
                    position={pitWindow.projection.position}
                    rotationDeg={rotationDeg}
                    inPit={pitWindow.inPit}
                  />
                )}
              </>
            ))}

          <MotionCarLayer
            motionEnabled={carMotionEnabled}
            seedTimeMs={t}
            staticTimeMs={previewTimeMs}
            locationIndexes={locationIndexes}
            retiredDrivers={retiredDrivers}
            pitPlacementModel={pitPlacementModel}
            geom={trackGeometry}
            driverByNumber={driverByNumber}
            focusDriver={focusDriver}
            pulseDrivers={pulseDrivers}
            battlingDrivers={battlingDrivers}
            pitWindowDrivers={pitWindow?.highlight}
            computePitWindowAt={pitWindowVisualAt}
            activeCompounds={activeCompounds}
            safetyCarSirenOn={safetyCarSirenOn}
            rotationDeg={rotationDeg}
            lightMode={lightMode}
            showAcronym={mapShowDriverAcronym}
            showNumberInside={mapShowDriverNumberInside}
            onSelectDriver={onSelectDriver}
          />
        </g>

      </svg>

      {showStartReplayHint && locationIndexes.size === 0 && <StartReplayHint />}

      <TrackControls
        quickSettingsView="2d"
        showTrackControls={showTrackControls}
        onRotateLeft={rotateLeft}
        onRotateRight={rotateRight}
        onZoomOut={zoomOut}
        onZoomIn={zoomIn}
        onResetView={resetView}
        viewModified={viewModified}
        onSnapshot={showTrackScreenshot ? takeSnapshot : undefined}
        snapshotDisabled={!hasCars}
        onOpenSettings={onOpenSettings}
        onEnter3d={onEnter3d}
        onEnterRing={onEnterRing}
        extraButtons={[
          {
            key: "reset-widgets",
            title: "Reset widget positions",
            icon: <RotateCcw size={14} aria-hidden="true" />,
            onPress: widgetLayout.reset,
          },
        ]}
      />

      {focusDriver !== null && heatSegments.length > 0 && heatData.data && (
        <div className="absolute top-2 left-1/2 z-20 -translate-x-1/2 pointer-events-none">
          <MapWidget layout={widgetLayout} id="legend" label="lap speed legend">
            <LapSpeedLegend
              samples={heatData.data}
              metricSystem={metricSystem}
              overlayBackground={overlayBackground}
            />
          </MapWidget>
        </div>
      )}

      {outline.source === "layout" && (
        <div
          className="absolute top-14 right-2 px-2 py-1 text-tiny font-black uppercase tracking-eyebrow text-fg/80 border border-panel"
          style={{
            background: overlayBackground,
            backdropFilter: "blur(4px)",
          }}
          title="Using coarse circuit layout fallback because baked geometry and GPS outline data were unavailable"
        >
          Fallback layout
        </div>
      )}

      {/* Bottom-left overlays: track clock + weather */}
      <div className="absolute bottom-2 left-2 z-20 pointer-events-none flex flex-col gap-1">
        {mapShowClock && (
          <MapWidget layout={widgetLayout} id="clock" label="track clock" className="hidden md:block">
            <TrackClockPanel
              nowMs={sessionStartMs + Math.max(0, t)}
              sessionGmtOffset={sessionGmtOffset}
              raining={(weatherOverlay?.rainfall ?? 0) > 0}
            />
          </MapWidget>
        )}
        {weatherOverlay && (
          <MapWidget layout={widgetLayout} id="weather" label="weather" className="hidden md:block">
            <WeatherPanel
              weather={weatherOverlay}
              metricSystem={metricSystem}
              weatherEntries={weatherEntries}
              sessionStartMs={sessionStartMs}
              sessionTimeMs={t}
            />
          </MapWidget>
        )}
      </div>

      {/* Top-left: focused-driver HUD + pit rejoin projection */}
      {(focusedTelemetryOverlay || (showFocusedHud && hudData) || (pitNow && focusedPos)) && focusDriver !== null && (
        <div className="absolute top-2 left-2 z-20 max-w-[calc(100%-1rem)] pointer-events-none flex flex-col gap-1">
          {focusedTelemetryOverlay && <MapWidget layout={widgetLayout} id="telemetry" label="focused driver telemetry">{focusedTelemetryOverlay}</MapWidget>}
          {showFocusedHud && hudData && (
            <MapWidget layout={widgetLayout} id="driver" label="focused driver">
              <FocusedDriverHud
                sample={hudData}
                driver={driverByNumber.get(focusDriver)}
                metricSystem={metricSystem}
              />
            </MapWidget>
          )}
          {pitNow && focusedPos && (
            <MapWidget layout={widgetLayout} id="pit" label="pit rejoin" className="hidden md:block">
              <PitRejoinPanel
                projection={pitNow.projection}
                lossS={pitNow.lossS}
                pitLoss={circuitGeom?.pitLoss}
                condition={pitNow.condition}
                inPit={pitNow.inPit}
                color={focusColor}
                driverByNumber={driverByNumber}
              />
            </MapWidget>
          )}
        </div>
      )}

      {/* Sector chips + compass (click the compass to restore the rotation). */}
      {hasCars && (
        <div className="absolute bottom-2 right-2 z-20 flex flex-row items-end gap-2">
          {showSectorBox && hasTrackConditionDisplay && (
            <MapWidget layout={widgetLayout} id="sectors" label="sector status">
              <SectorChips
                timingSectorFlags={timingSectorFlags}
                overlayBackground={overlayBackground}
              />
            </MapWidget>
          )}
          {showCompass && <MapWidget layout={widgetLayout} id="compass" label="compass"><Compass rotationDeg={rotationDeg} onReset={resetRotation} /></MapWidget>}
        </div>
      )}
    </div>
  );
}
