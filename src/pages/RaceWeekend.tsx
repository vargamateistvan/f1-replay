import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Coffee, Play } from "lucide-react";
import { QuickTrackSettings } from "@/components/TrackMap/overlays/QuickTrackSettings";
import { DialogHeader } from "@/components/DialogHeader";
import { PlaybackBar } from "@/components/PlaybackBar";
import { TOUR_TARGET } from "@/components/AppTour/targets";
import type { ActiveTrackVehicles } from "@/components/TrackMap/TrackMap";
import { isMap3dAvailable } from "@/components/TrackMap3D/availability";
import { parseCameraMode } from "@/components/TrackMap3D/cameraModes";
import { hasCircuitGeometry } from "@/data/circuitGeometry";
import LiveTiming from "@/components/LiveTiming/LiveTiming";
import { QualifyingBanner } from "@/components/QualifyingBanner";
import {
  LatestRaceControlTicker,
  SessionInfoBar,
} from "@/components/SessionInfoBar";
import { ErrorMessage } from "@/components/ErrorMessage";
import { SessionSimulation } from "@/components/LiveDataNotice/SessionSimulation";
import { FinalClassificationDialog } from "@/components/FinalClassification";
import {
  useDrivers,
  usePositions,
  useIntervals,
  useStints,
  useLaps,
  useRaceControl,
  useWeather,
  useSessions,
  usePits,
  useTeamRadio,
  useStartingGrid,
  useOvertakes,
  useSessionResult,
} from "@/hooks/useSession";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { buttonClass } from "@/components/Button/buttonClass";
import { useTimeline } from "@/timeline/clock";
import {
  battleGaps as labelBattleGaps,
  battlePairs,
  buildDirectorCues,
  buildPositionIndex,
  positionsAt,
  type BattleGap,
  type DirectorData,
} from "@/timeline/director";
import { activeLightsOut, startLightsWindow } from "@/timeline/startLights";
import { useCoarseTime } from "@/hooks/useCoarseTime";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useOpenF1LiveMqtt } from "@/hooks/useOpenF1LiveMqtt";
import { useLiveHistory } from "@/hooks/useLiveHistory";
import {
  chunkIndexFor,
  locationChunkQueryOptions,
  useLocationChunks,
  locationChunkIndexFor,
} from "@/hooks/useLocationChunks";
import {
  allCarDataWindowQueryOptions,
  useAllCarDataWindow,
} from "@/hooks/useAllCarDataWindow";
import { useNumberParam, useStringParam } from "@/hooks/useSearchParamState";
import { useTimelineUrlSync } from "@/hooks/useTimelineUrlSync";
import { useKeyboardShortcuts } from "@/hooks/useKeyboardShortcuts";
import { useReplayWelcome } from "@/hooks/useReplayWelcome";
import { useStandingRestarts } from "@/hooks/useStandingRestarts";
import { useReplayStartup } from "@/hooks/useReplayStartup";
import { replaceHistorySearchParams } from "@/utils/url";
import { buildLapLookup, lapNumberAtMs } from "@/utils/lapLookup";
import {
  lapStartTimes,
  pitTimes,
  flagTimes,
  safetyCarTimes,
  overtakeTimes,
  radioTimes,
  buildToastEvents,
} from "@/timeline/events";
import {
  buildChequeredFlagTimeline,
  buildRaceControlMarkers,
  buildTrackStatusSegments,
  buildIncidentWindows,
  clusterRaceControlMarkers,
  deriveTrackFlagState,
  derivePitLaneStatus,
  normalizeRaceControl,
  summarizeMarkers,
  type TrackFlagState,
} from "@/timeline/raceControl";
import { useEventToasts } from "@/hooks/useEventToasts";
import { useCatchupSummary } from "@/hooks/useCatchupSummary";
import { EventToastStack } from "@/components/EventToast/EventToastStack";
import { RadioAudioHost } from "@/components/RadioAudio";
import { useRadioPlayback } from "@/stores/radioPlayback";
import { CatchupSummary } from "@/components/CatchupSummary/CatchupSummary";
import { ResizeHandle } from "@/components/ResizeHandle";
import { isSessionLive } from "@/utils/live";
import { isAuthError } from "@/api/client";
import {
  DEFAULT_SESSION_MS,
  DEFAULT_YEAR,
  TIMING_TABLE_TICK_MS,
  LIVE_HISTORY_RETENTION_MS,
  FIA_STEWARDS_NOTIFICATION_MS,
  RACE_LEADER_NOTIFICATION_MS,
  START_LIGHTS_SEQUENCE_MS,
} from "@/constants";
import {
  useSettings,
  type MapViewMode,
  type SettingsTabId,
} from "@/stores/settings";
import {
  activeFiaStewardsMessageAt,
  buildFiaStewardsEvents,
} from "@/utils/fiaStewards";
import { mapStatusNotificationMs } from "@/utils/mapStatusNotification";
import { deriveRetiredDrivers } from "@/utils/retirement";
import { battlingFrom, latestIntervalSeconds } from "@/utils/battles";
import { latestIntervalRows } from "@/utils/intervals";
import { latestGapsToLeader } from "@/utils/pitRejoin";
import { weatherAtSessionTime } from "@/utils/weather";
import { buildKeyMoments } from "@/components/CommentaryPanels/keyMoments";
import {
  getSafetyControlPhase,
  isGlobalTrackClearSignal,
} from "@/utils/raceControlFlags";
import {
  isPracticeSession,
  isTimedSession,
  isQualiSession,
  detectQualiPhase,
  qualiClockRemainingMs,
  raceLapCount,
} from "@/utils/session";
import {
  lastAtOrBefore,
  upperBoundByValue,
  windowBoundsByValue,
} from "@/utils/sortedTime";
import { neutralisedWindows } from "@/utils/racePace";
import { detectPitBattles, type PitBattle } from "@/utils/undercut";
import { buildDriverTimeIndex } from "@/utils/driverTimeIndex";
import { trackEvent } from "@/lib/analytics";
import {
  animateMotion,
  fadeUpMotion,
  motionEnabled,
  tabSwapMotion,
  staggerFadeUpMotion,
} from "@/lib/motion";
import type { MainView } from "@/components/Nav";
import type {
  Stint,
  CarData,
  Lap,
  RaceControl,
  Overtake,
  TeamRadio,
} from "@/api/types";
import type { CommentaryTab } from "@/components/CommentaryPanels/CommentaryPanels";

// Sub-tab options per view
type TrackerTab = "timing" | "chart" | "gap" | "map" | "strategy" | "deg";
type CommentaryTimeMode = "elapsed" | "all";
const VALID_MAIN_VIEWS = new Set<MainView>([
  "leaderboard",
  "tracker",
  "commentary",
]);
const VALID_TRACKER_TABS = new Set<TrackerTab>([
  "timing",
  "chart",
  "gap",
  "map",
  "strategy",
  "deg",
]);
const VALID_COMMENTARY_TABS = new Set<CommentaryTab>([
  "rc",
  "radio",
  "pits",
  "passes",
  "moments",
  "chapters",
  "weather",
]);

const OVERTAKE_PULSE_MS = 4_000;
const SAFETY_CAR_SIREN_LEAVING_MS = 45_000;
const SAFETY_CAR_SIREN_RETURN_MS = 90_000;
const TRACKER_DESKTOP_PANEL_WIDTH_STORAGE_KEY =
  "f1-replay.tracker.desktopPanelWidth";
const TRACKER_DESKTOP_PANEL_MIN_WIDTH = 420;
const TRACKER_DESKTOP_MAP_MIN_WIDTH = 320;

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function defaultTrackerDesktopPanelWidth() {
  if (typeof window === "undefined") return 905;
  return window.innerWidth >= 1024 ? 905 : 745;
}

type TimedRow<T> = { row: T; absMs: number; relMs: number };
type TimedRaceControlSignal = {
  row: RaceControl;
  absMs: number;
  relMs: number;
  phase: ReturnType<typeof getSafetyControlPhase>;
  messageUpper: string;
  clearsTrack: boolean;
};

type TrackVehicleStatePoint = {
  absMs: number;
  safetyCar: boolean;
  vsc: boolean;
  medicalCar: boolean;
};

type CompletedLapPoint = {
  endMs: number;
  lapNumber: number;
};

const NO_PIT_BATTLES: PitBattle[] = [];

type ClosedIncidentWindow = ReturnType<typeof buildIncidentWindows>[number] & {
  endMs: number;
};

function isClosedIncidentWindow(
  window: ReturnType<typeof buildIncidentWindows>[number],
): window is ClosedIncidentWindow {
  return window.endMs !== null;
}

const TrackMap = lazy(() =>
  import("@/components/TrackMap/TrackMap").then((m) => ({
    default: m.TrackMap,
  })),
);

const TrackRing = lazy(() =>
  import("@/components/TrackRing/TrackRing").then((m) => ({
    default: m.TrackRing,
  })),
);

const TrackMap3D = lazy(() =>
  import("@/components/TrackMap3D/TrackMap3D").then((m) => ({
    default: m.TrackMap3D,
  })),
);

const FocusedTelemetry = lazy(() =>
  import("@/components/FocusedTelemetry/FocusedTelemetry").then((m) => ({
    default: m.FocusedTelemetry,
  })),
);
const StrategyBar = lazy(() =>
  import("@/components/Strategy/StrategyBar").then((m) => ({
    default: m.StrategyBar,
  })),
);
const TyreDeg = lazy(() =>
  import("@/components/TyreDeg/TyreDeg").then((m) => ({
    default: m.TyreDeg,
  })),
);
const LapChart = lazy(() =>
  import("@/components/LapChart/LapChart").then((m) => ({
    default: m.LapChart,
  })),
);
const GapChart = lazy(() =>
  import("@/components/GapChart/GapChart").then((m) => ({
    default: m.GapChart,
  })),
);
const CommentaryPanels = lazy(() =>
  import("@/components/CommentaryPanels/CommentaryPanels").then((m) => ({
    default: m.CommentaryPanels,
  })),
);
const AppTour = lazy(() =>
  import("@/components/AppTour/AppTour").then((m) => ({
    default: m.AppTour,
  })),
);

function PanelFallback() {
  return (
    <div className="flex h-full min-h-[120px] items-center justify-center text-caption font-bold uppercase tracking-caps text-muted">
      Loading Panel
    </div>
  );
}

export default function RaceWeekend() {
  const leaderboardViewRef = useRef<HTMLDivElement | null>(null);
  const trackerViewRef = useRef<HTMLDivElement | null>(null);
  const mobileTrackerHeaderRef = useRef<HTMLDivElement | null>(null);
  const commentaryViewRef = useRef<HTMLDivElement | null>(null);
  const trackerDesktopSplitRef = useRef<HTMLDivElement | null>(null);
  const trackerDesktopDragRef = useRef<{
    startX: number;
    startWidth: number;
  } | null>(null);
  // Session selection is driven by the URL — Nav writes these, we just read them
  const [yearParam] = useNumberParam("year", DEFAULT_YEAR);
  const [meetingKey] = useNumberParam("meeting", null);
  const [sessionKey] = useNumberParam("session", null);
  const initialTimedLinkRef = useRef(new URLSearchParams(window.location.search).has("t"));
  const liveJoinRef = useRef<{
    sessionKey: number | null;
    firstSelection: boolean;
    attempted: boolean;
    cutoff: number | null;
    summarized: boolean;
  }>({ sessionKey: null, firstSelection: true, attempted: false, cutoff: null, summarized: false });

  // Main view driven by the Nav's view tab buttons.
  // Clamp to valid values so old `?view=map` deep links fall back gracefully.
  const [view, setView] = useStringParam<MainView>("view", "tracker");
  const currentView: MainView = VALID_MAIN_VIEWS.has(view as MainView)
    ? (view as MainView)
    : "tracker";

  const isCompactViewport = useMediaQuery("(max-width: 767px)");
  // Keep explicit tab choices in the URL even when they match a viewport's default.
  const [trackerTab, setTrackerTab] = useStringParam<string>("ttab", "");
  const [commentaryTab, setCommentaryTab] = useStringParam<CommentaryTab>(
    "ctab",
    "rc",
  );
  const [commentaryTimeMode, setCommentaryTimeMode] =
    useStringParam<CommentaryTimeMode>("cmode", "elapsed");
  const trackerTabFromUrl: TrackerTab = VALID_TRACKER_TABS.has(
    trackerTab as TrackerTab,
  )
    ? (trackerTab as TrackerTab)
    : isCompactViewport
      ? "map"
      : "timing";
  // Desktop always shows the map beside the data panel — `ttab=map` is phone-only.
  const activeTrackerTab: TrackerTab =
    !isCompactViewport && trackerTabFromUrl === "map"
      ? "timing"
      : trackerTabFromUrl;
  const activeCommentaryTab: CommentaryTab = VALID_COMMENTARY_TABS.has(
    commentaryTab as CommentaryTab,
  )
    ? (commentaryTab as CommentaryTab)
    : "rc";

  const [focusDriver] = useNumberParam("focus", null);
  // 3D camera mode, so a shared link opens the same view (with ?focus= and ?t=).
  const [camParam, setCamParam] = useStringParam<string>("cam", "follow");
  const [compareDriver] = useNumberParam("compare", null);
  const [, setSearchParams] = useSearchParams();

  const navigate = useNavigate();
  const openSettingsModal = useSettings((s) => s.openModal);
  const timingPitHistoryEnabled = useSettings((s) => s.timingPitHistoryEnabled);
  const timingDriverHistoryEnabled = useSettings((s) => s.timingDriverHistoryEnabled);
  // Phones use the full-page settings route (like the bottom nav); desktop
  // opens the modal over the replay.
  const openSettingsTab = useCallback(
    (tab: SettingsTabId) => {
      trackEvent("raceweekend_settings_opened", {
        tab,
        source: isCompactViewport ? "mobile" : "desktop",
      });
      if (isCompactViewport) navigate(`/settings?tab=${tab}`);
      else openSettingsModal(tab);
    },
    [isCompactViewport, navigate, openSettingsModal],
  );
  const [isResultsDialogOpen, setIsResultsDialogOpen] = useState(false);
  const [isQualiEliminationsDialogOpen, setIsQualiEliminationsDialogOpen] =
    useState(false);
  const [trackerDesktopPanelWidth, setTrackerDesktopPanelWidth] = useState(
    () => {
      if (typeof window === "undefined") {
        return defaultTrackerDesktopPanelWidth();
      }
      const stored = window.localStorage.getItem(
        TRACKER_DESKTOP_PANEL_WIDTH_STORAGE_KEY,
      );
      const parsed = stored ? Number.parseFloat(stored) : Number.NaN;
      return Number.isFinite(parsed)
        ? parsed
        : defaultTrackerDesktopPanelWidth();
    },
  );
  const [incidentReplayEndMs, setIncidentReplayEndMs] = useState<number | null>(
    null,
  );
  const [incidentReplayHint, setIncidentReplayHint] = useState<string | null>(
    null,
  );
  const prevSelectionKeyRef = useRef<string | null>(null);
  const hasAutoShownResultsRef = useRef(false);

  const sessions = useSessions(meetingKey);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(
      TRACKER_DESKTOP_PANEL_WIDTH_STORAGE_KEY,
      String(Math.round(trackerDesktopPanelWidth)),
    );
  }, [trackerDesktopPanelWidth]);

  useEffect(() => {
    function clampTrackerDesktopPanelWidth() {
      const splitWidth = trackerDesktopSplitRef.current?.clientWidth ?? 0;
      if (splitWidth <= 0) return;
      const maxWidth = Math.max(
        TRACKER_DESKTOP_PANEL_MIN_WIDTH,
        splitWidth - TRACKER_DESKTOP_MAP_MIN_WIDTH,
      );
      const minWidth = Math.min(TRACKER_DESKTOP_PANEL_MIN_WIDTH, maxWidth);
      setTrackerDesktopPanelWidth((currentWidth) =>
        clamp(currentWidth, minWidth, maxWidth),
      );
    }

    clampTrackerDesktopPanelWidth();
    window.addEventListener("resize", clampTrackerDesktopPanelWidth);
    return () =>
      window.removeEventListener("resize", clampTrackerDesktopPanelWidth);
  }, []);

  useEffect(() => {
    function updateTrackerDesktopPanelWidth(clientX: number) {
      const drag = trackerDesktopDragRef.current;
      const splitWidth = trackerDesktopSplitRef.current?.clientWidth ?? 0;
      if (!drag || splitWidth <= 0) return;
      const maxWidth = Math.max(
        TRACKER_DESKTOP_PANEL_MIN_WIDTH,
        splitWidth - TRACKER_DESKTOP_MAP_MIN_WIDTH,
      );
      const minWidth = Math.min(TRACKER_DESKTOP_PANEL_MIN_WIDTH, maxWidth);
      setTrackerDesktopPanelWidth(
        clamp(drag.startWidth + (clientX - drag.startX), minWidth, maxWidth),
      );
    }

    function stopTrackerDesktopPanelDrag() {
      trackerDesktopDragRef.current = null;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    }

    function onMouseMove(event: MouseEvent) {
      updateTrackerDesktopPanelWidth(event.clientX);
    }

    function onTouchMove(event: TouchEvent) {
      if (!trackerDesktopDragRef.current) return;
      const touch = event.touches[0];
      if (!touch) return;
      event.preventDefault();
      updateTrackerDesktopPanelWidth(touch.clientX);
    }

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", stopTrackerDesktopPanelDrag);
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("touchend", stopTrackerDesktopPanelDrag);

    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", stopTrackerDesktopPanelDrag);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", stopTrackerDesktopPanelDrag);
    };
  }, []);

  function startTrackerDesktopPanelDrag(clientX: number) {
    trackerDesktopDragRef.current = {
      startX: clientX,
      startWidth: trackerDesktopPanelWidth,
    };
    document.body.style.cursor = "ew-resize";
    document.body.style.userSelect = "none";
  }

  const trackerDesktopResizeHandleProps = {
    onMouseDown(event: { preventDefault: () => void; clientX: number }) {
      event.preventDefault();
      startTrackerDesktopPanelDrag(event.clientX);
    },
    onTouchStart(event: { touches: ArrayLike<{ clientX: number }> }) {
      const touch = event.touches[0];
      if (!touch) return;
      startTrackerDesktopPanelDrag(touch.clientX);
    },
    onDoubleClick() {
      setTrackerDesktopPanelWidth(defaultTrackerDesktopPanelWidth());
    },
  };
  const session = sessions.data?.find((s) => s.session_key === sessionKey);
  const live = isSessionLive(session);
  useOpenF1LiveMqtt(sessionKey, live);
  const liveHistory = useLiveHistory(sessionKey, session !== undefined && (
    live || (Date.now() >= Date.parse(session.date_end) &&
      Date.now() <= Date.parse(session.date_end) + LIVE_HISTORY_RETENTION_MS)
  ));

  const setSessionStart = useTimeline((s) => s.setSessionStart);
  const setTimelineT = useTimeline((s) => s.setT);
  const setTimelinePlaying = useTimeline((s) => s.setPlaying);
  const timelinePlaying = useTimeline((s) => s.playing);
  const playbackSpeed = useTimeline((s) => s.speed);
  const t = useCoarseTime();
  const tTiming = useCoarseTime(TIMING_TABLE_TICK_MS);
  const tSlow = useCoarseTime(500);
  const sessionStartMs = session ? new Date(session.date_start).getTime() : 0;
  const sessionEndMs = session ? new Date(session.date_end).getTime() : 0;
  const durationMs = sessionEndMs - sessionStartMs;
  const locationChunkIdx = locationChunkIndexFor(t);
  const telemetryChunkIdx = chunkIndexFor(t);
  const isMapVisible =
    currentView === "tracker" &&
    (!isCompactViewport || activeTrackerTab === "map");
  const shouldPrefetchMapChunks =
    !isCompactViewport && isMapVisible && playbackSpeed >= 4;

  const drivers = useDrivers(sessionKey);
  // Subscribe to the visible GPS window before background feeds join the FIFO queue.
  const location = useLocationChunks(
    isMapVisible ? sessionKey : null,
    isMapVisible ? sessionStartMs || null : null,
    locationChunkIdx,
    isMapVisible ? t : undefined,
    {
      includeNextChunk: !isCompactViewport,
      prefetchChunks: shouldPrefetchMapChunks,
      playbackSpeed,
    },
  );
  const positions = usePositions(sessionKey, live);
  const intervals = useIntervals(sessionKey, live);
  const laps = useLaps(sessionKey, undefined, live);
  const raceControl = useRaceControl(sessionKey, live);
  const coreQueries = [
    sessions,
    drivers,
    positions,
    intervals,
    laps,
    raceControl,
  ];
  const coreSettled = coreQueries.every((query) => !query.isPending);
  const accessDenied =
    (!session && isAuthError(sessions.error)) ||
    [drivers, positions, intervals, laps, raceControl].some((query) =>
      isAuthError(query.error),
    );
  const replayUnavailable =
    accessDenied && (!drivers.data?.length || !positions.data?.length);
  const timingReady =
    Boolean(session) &&
    drivers.isSuccess &&
    drivers.data.length > 0 &&
    positions.isSuccess &&
    positions.data.length > 0 &&
    laps.isSuccess &&
    raceControl.isSuccess;
  const secondaryEnabled = useReplayStartup({
    sessionKey,
    sessionReady: Boolean(session),
    timingReady,
    coreSettled,
    needsLocation: isMapVisible && sessionStartMs > 0,
    locationSettled: location.isSuccess || location.isError,
    locationReady: location.isSuccess && location.data.length > 0,
    live,
  });
  const secondaryOptions = { enabled: secondaryEnabled && !accessDenied };
  const stints = useStints(sessionKey, live, secondaryOptions);
  const pits = usePits(sessionKey, live, secondaryOptions);
  // The URL meeting key is known up front; keying on session?.meeting_key
  // would change the query key once sessions load and fetch the grid twice.
  const grid = useStartingGrid(sessionKey, meetingKey, secondaryOptions);
  const sessionResult = useSessionResult(sessionKey, secondaryOptions);
  const overtakes = useOvertakes(sessionKey, live, secondaryOptions);
  const teamRadio = useTeamRadio(sessionKey, live, secondaryOptions);
  const weather = useWeather(sessionKey, live, secondaryOptions);
  const failedQueries = [
    ...coreQueries,
    stints,
    pits,
    grid,
    sessionResult,
    overtakes,
    teamRadio,
    weather,
    ...(isMapVisible ? [location] : []),
  ].filter((query) => query.isError && !isAuthError(query.error));

  useEffect(() => {
    if (replayUnavailable) setTimelinePlaying(false);
  }, [replayUnavailable, setTimelinePlaying]);

  const timedLaps = useMemo((): TimedRow<Lap>[] => {
    if (!sessionStartMs || !laps.data?.length) return [];
    return laps.data
      .filter((lap) => Boolean(lap.date_start))
      .map((lap) => {
        const absMs = new Date(lap.date_start as string).getTime();
        return { row: lap, absMs, relMs: absMs - sessionStartMs };
      })
      .sort((a, b) => a.absMs - b.absMs);
  }, [laps.data, sessionStartMs]);

  const timedRaceControl = useMemo((): TimedRow<RaceControl>[] => {
    if (!sessionStartMs || !raceControl.data?.length) return [];
    return raceControl.data
      .map((entry) => {
        const absMs = new Date(entry.date).getTime();
        return { row: entry, absMs, relMs: absMs - sessionStartMs };
      })
      .sort((a, b) => a.absMs - b.absMs);
  }, [raceControl.data, sessionStartMs]);

  const timedRaceControlSignals = useMemo((): TimedRaceControlSignal[] => {
    if (!timedRaceControl.length) return [];
    return timedRaceControl.map(({ row, absMs, relMs }) => ({
      row,
      absMs,
      relMs,
      phase: getSafetyControlPhase(row),
      messageUpper: (row.message ?? "").toUpperCase(),
      clearsTrack: isGlobalTrackClearSignal(row),
    }));
  }, [timedRaceControl]);

  const trackVehicleStateTimeline = useMemo((): TrackVehicleStatePoint[] => {
    if (!timedRaceControlSignals.length) return [];

    let safetyCar = false;
    let vsc = false;
    let medicalCar = false;
    const timeline: TrackVehicleStatePoint[] = [];

    for (const signal of timedRaceControlSignals) {
      const { absMs, phase, messageUpper, clearsTrack } = signal;

      if (clearsTrack) {
        safetyCar = false;
        vsc = false;
        medicalCar = false;
      }

      if (phase === "safety_car_start") {
        safetyCar = true;
        vsc = false;
      } else if (phase === "safety_car_end") {
        safetyCar = false;
      }

      if (phase === "vsc_start") {
        vsc = true;
        safetyCar = false;
      } else if (phase === "vsc_end") {
        vsc = false;
      }

      if (messageUpper.includes("MEDICAL CAR")) {
        if (
          messageUpper.includes("IN THIS LAP") ||
          messageUpper.includes("ENDING") ||
          messageUpper.includes("HAS ENDED") ||
          messageUpper.includes("RETURN") ||
          messageUpper.includes("WITHDRAW")
        ) {
          medicalCar = false;
        } else {
          medicalCar = true;
        }
      }

      timeline.push({ absMs, safetyCar, vsc, medicalCar });
    }

    return timeline;
  }, [timedRaceControlSignals]);

  const chequeredFlagTimeline = useMemo(
    () => buildChequeredFlagTimeline(raceControl.data ?? []),
    [raceControl.data],
  );

  const timedOvertakes = useMemo((): TimedRow<Overtake>[] => {
    if (!sessionStartMs || !overtakes.data?.length) return [];
    return overtakes.data
      .map((entry) => {
        const absMs = new Date(entry.date).getTime();
        return { row: entry, absMs, relMs: absMs - sessionStartMs };
      })
      .sort((a, b) => a.absMs - b.absMs);
  }, [overtakes.data, sessionStartMs]);

  const timedTeamRadio = useMemo((): TimedRow<TeamRadio>[] => {
    if (!sessionStartMs || !teamRadio.data?.length) return [];
    return teamRadio.data
      .map((entry) => {
        const absMs = new Date(entry.date).getTime();
        return { row: entry, absMs, relMs: absMs - sessionStartMs };
      })
      .sort((a, b) => a.absMs - b.absMs);
  }, [teamRadio.data, sessionStartMs]);

  useEffect(() => {
    if (sessionStartMs) setSessionStart(sessionStartMs);
  }, [sessionStartMs, setSessionStart]);

  useEffect(() => {
    if (incidentReplayEndMs === null) return;
    if (t < incidentReplayEndMs) return;
    setTimelinePlaying(false);
    setIncidentReplayEndMs(null);
  }, [incidentReplayEndMs, setTimelinePlaying, t]);

  useEffect(() => {
    setIncidentReplayEndMs(null);
    setIncidentReplayHint(null);
  }, [sessionKey]);

  useEffect(() => {
    const selectionKey = `${yearParam ?? "unknown"}:${meetingKey ?? "none"}:${sessionKey ?? "none"}`;
    if (
      prevSelectionKeyRef.current !== null &&
      prevSelectionKeyRef.current !== selectionKey
    ) {
      useTimeline.getState().reset();
    }
    prevSelectionKeyRef.current = selectionKey;
  }, [yearParam, meetingKey, sessionKey]);

  useEffect(() => {
    if (!incidentReplayHint) return;
    const id = window.setTimeout(() => setIncidentReplayHint(null), 2200);
    return () => window.clearTimeout(id);
  }, [incidentReplayHint]);

  useTimelineUrlSync(sessionKey, sessionStartMs > 0);

  useEffect(() => {
    if (!motionEnabled()) return;
    const root =
      currentView === "leaderboard"
        ? leaderboardViewRef.current
        : currentView === "tracker"
          ? trackerViewRef.current
          : commentaryViewRef.current;
    if (!root) return;

    const animations = [
      animateMotion(
        root,
        fadeUpMotion({
          opacity: [0, 1],
          translateY: [26, 0],
          duration: 520,
        }),
      ),
    ].filter(
      (animation): animation is NonNullable<typeof animation> =>
        animation !== null,
    );

    const cards = root.querySelectorAll("[data-motion-card]");
    if (cards.length > 0) {
      const cardsAnimation = animateMotion(
        cards,
        staggerFadeUpMotion({
          opacity: [0, 1],
          translateY: [18, 0],
          duration: 420,
        }),
      );
      if (cardsAnimation) animations.push(cardsAnimation);
    }

    const tabStrips = root.querySelectorAll("[data-motion-tab-strip]");
    if (tabStrips.length > 0) {
      const tabStripAnimation = animateMotion(
        tabStrips,
        fadeUpMotion({
          opacity: [0.4, 1],
          translateY: [12, 0],
          duration: 300,
        }),
      );
      if (tabStripAnimation) animations.push(tabStripAnimation);
    }

    const tabPanels = root.querySelectorAll("[data-motion-tab-panel]");
    if (tabPanels.length > 0) {
      const tabPanelAnimation = animateMotion(
        tabPanels,
        tabSwapMotion({
          opacity: [0, 1],
          translateY: [24, 0],
          scale: [0.985, 1],
          duration: 460,
        }),
      );
      if (tabPanelAnimation) animations.push(tabPanelAnimation);
    }

    return () => {
      animations.forEach((animation) => animation.revert());
    };
  }, [currentView, sessionKey]);

  useEffect(() => {
    if (!motionEnabled()) return;
    const root =
      currentView === "leaderboard"
        ? leaderboardViewRef.current
        : currentView === "tracker"
          ? trackerViewRef.current
          : commentaryViewRef.current;
    if (!root) return;

    const animations: Array<NonNullable<ReturnType<typeof animateMotion>>> = [];

    const tabStrips = root.querySelectorAll("[data-motion-tab-strip]");
    if (tabStrips.length > 0) {
      const tabStripAnimation = animateMotion(
        tabStrips,
        fadeUpMotion({
          opacity: [0.7, 1],
          translateY: [6, 0],
          duration: 220,
        }),
      );
      if (tabStripAnimation) animations.push(tabStripAnimation);
    }

    const tabPanels = root.querySelectorAll("[data-motion-tab-panel]");
    if (tabPanels.length > 0) {
      const tabPanelAnimation = animateMotion(
        tabPanels,
        tabSwapMotion({
          opacity: [0.75, 1],
          translateY: [8, 0],
          scale: [0.995, 1],
          duration: 260,
        }),
      );
      if (tabPanelAnimation) animations.push(tabPanelAnimation);
    }

    if (animations.length === 0) return;
    return () => {
      animations.forEach((animation) => animation.revert());
    };
  }, [currentView, activeTrackerTab, activeCommentaryTab, sessionKey]);

  const isLoadingSessionData = sessionKey !== null && !coreSettled;
  const isLoadingEventSession =
    !accessDenied &&
    meetingKey !== null &&
    (sessions.isPending || isLoadingSessionData);
  const queryClient = useQueryClient();

  const shouldTrackToasts = currentView === "tracker";
  const shouldBuildCommentaryMoments = currentView === "commentary";
  const shouldBuildToastEvents =
    shouldTrackToasts || shouldBuildCommentaryMoments || live;
  const lapLookup = useMemo(
    () => buildLapLookup(laps.data, sessionStartMs),
    [laps.data, sessionStartMs],
  );
  const lapMarks = useMemo(
    () => lapStartTimes(laps.data ?? [], sessionStartMs),
    [laps.data, sessionStartMs],
  );

  const currentLap = useMemo(() => {
    return lapNumberAtMs(lapLookup, t) ?? 0;
  }, [lapLookup, t]);

  const isRaceSession = useMemo(() => {
    const type = session?.session_type ?? "";
    return type === "Race" || type === "Sprint";
  }, [session?.session_type]);

  // Session-relative ms of lights out = earliest lap-1 start across all drivers.
  const lightsOutMs = useMemo(() => {
    if (!timedLaps.length) return null;
    let min = Infinity;
    for (const { row: l, relMs: ms } of timedLaps) {
      if (l.lap_number !== 1 || !l.date_start) continue;
      if (ms < min) min = ms;
    }
    return min === Infinity ? null : min;
  }, [timedLaps]);
  const restartLightsOutAbsMs = useStandingRestarts(
    sessionKey,
    raceControl.data,
    positions.data,
    {
      enabled: isRaceSession && secondaryEnabled && !accessDenied,
      isLive: live,
    },
  );
  // Session-relative lights out of standing restarts after a red flag.
  const restartLightsOutMs = useMemo(
    () =>
      sessionStartMs
        ? restartLightsOutAbsMs.map((ms) => ms - sessionStartMs)
        : [],
    [restartLightsOutAbsMs, sessionStartMs],
  );
  const raceStartsMs = useMemo(() => {
    if (!isRaceSession) return [];
    const starts = [...restartLightsOutMs];
    if (lightsOutMs !== null) starts.push(lightsOutMs);
    return starts.sort((a, b) => a - b);
  }, [isRaceSession, lightsOutMs, restartLightsOutMs]);
  // The start whose lights the maps show (race start, then any restart).
  const activeStartLightsOutMs = activeLightsOut(raceStartsMs, t);
  const pitMarks = useMemo(
    () => pitTimes(pits.data ?? [], sessionStartMs),
    [pits.data, sessionStartMs],
  );
  const flagMarks = useMemo(
    () => flagTimes(raceControl.data ?? [], sessionStartMs),
    [raceControl.data, sessionStartMs],
  );
  const safetyCarMarks = useMemo(
    () => safetyCarTimes(raceControl.data ?? [], sessionStartMs),
    [raceControl.data, sessionStartMs],
  );
  const overtakeMarks = useMemo(
    () => overtakeTimes(overtakes.data ?? [], sessionStartMs),
    [overtakes.data, sessionStartMs],
  );

  const radioMarks = useMemo(
    () => radioTimes(teamRadio.data ?? [], sessionStartMs),
    [teamRadio.data, sessionStartMs],
  );

  const keyMomentMarks = useMemo(() => {
    return [
      ...new Set([...flagMarks, ...pitMarks, ...overtakeMarks, ...radioMarks]),
    ]
      .filter((ms) => ms >= 0)
      .sort((a, b) => a - b);
  }, [flagMarks, pitMarks, overtakeMarks, radioMarks]);

  // ── Race control state markers + incident windows ───────────────────────────
  const normalizedRcEvents = useMemo(
    () => normalizeRaceControl(raceControl.data ?? [], sessionStartMs),
    [raceControl.data, sessionStartMs],
  );

  const raceControlMarkers = useMemo(() => {
    // Races show the chequered flag as its own playback-bar landmark.
    const events = isRaceSession
      ? normalizedRcEvents.filter((event) => event.flag !== "CHEQUERED")
      : normalizedRcEvents;
    return clusterRaceControlMarkers(buildRaceControlMarkers(events));
  }, [normalizedRcEvents, isRaceSession]);

  const markerSummary = useMemo(
    () => summarizeMarkers(raceControlMarkers),
    [raceControlMarkers],
  );

  const incidentWindows = useMemo(
    () => buildIncidentWindows(normalizedRcEvents),
    [normalizedRcEvents],
  );

  const raceNeutralised = useMemo(
    () => neutralisedWindows(incidentWindows),
    [incidentWindows],
  );

  const intervalIndex = useMemo(
    () =>
      buildDriverTimeIndex(intervals.data ?? [], (row) => Date.parse(row.date)),
    [intervals.data],
  );

  // Undercut / overcut battles (races only). Toasts fire as each one resolves,
  // so they're built from the whole session; the pit feed only knows the past
  // unless the commentary shows everything.
  const pitBattlesFor = useCallback(
    (cutoffMs: number) =>
      isRaceSession && sessionStartMs
        ? detectPitBattles({
            pits: pits.data ?? [],
            laps: laps.data ?? [],
            intervals: intervalIndex,
            neutralised: raceNeutralised,
            sessionStartMs,
            cutoffMs,
          })
        : [],
    [
      isRaceSession,
      sessionStartMs,
      pits.data,
      laps.data,
      intervalIndex,
      raceNeutralised,
    ],
  );
  const sessionPitBattles = useMemo(
    () => pitBattlesFor(Number.POSITIVE_INFINITY),
    [pitBattlesFor],
  );
  const showAllCommentary = commentaryTimeMode === "all";
  const showsPitFeed = activeCommentaryTab === "pits";
  const elapsedPitBattles = useMemo(
    () => timingPitHistoryEnabled || timingDriverHistoryEnabled || (showsPitFeed && !showAllCommentary)
      ? pitBattlesFor(tSlow)
      : NO_PIT_BATTLES,
    [timingPitHistoryEnabled, timingDriverHistoryEnabled, showsPitFeed, showAllCommentary, pitBattlesFor, tSlow],
  );
  const feedPitBattles = useMemo(
    () =>
      !showsPitFeed
        ? NO_PIT_BATTLES
        : showAllCommentary
          ? sessionPitBattles
          : elapsedPitBattles,
    [showsPitFeed, showAllCommentary, sessionPitBattles, elapsedPitBattles],
  );

  const closedIncidentWindows = useMemo(
    () => incidentWindows.filter(isClosedIncidentWindow),
    [incidentWindows],
  );

  const chequeredMs = useMemo(() => {
    if (!timedRaceControl.length) return null;
    let lastChequered: number | null = null;
    for (const { row: entry, relMs } of timedRaceControl) {
      if (entry.flag !== "CHEQUERED") continue;
      lastChequered = relMs;
    }
    return lastChequered;
  }, [timedRaceControl]);

  const nextReplayIncident = useMemo(() => {
    const MIN_AHEAD_MS = 250;
    const nextIdx = upperBoundByValue(
      closedIncidentWindows,
      tSlow + MIN_AHEAD_MS,
      (window) => window.startMs,
    );
    return closedIncidentWindows[nextIdx];
  }, [closedIncidentWindows, tSlow]);

  const currentReplayIncident = useMemo(() => {
    const currentWindow = lastAtOrBefore(
      closedIncidentWindows,
      tSlow,
      (window) => window.startMs,
    );
    if (!currentWindow) return undefined;
    return currentWindow.endMs >= tSlow ? currentWindow : undefined;
  }, [closedIncidentWindows, tSlow]);

  const firstReplayIncident = useMemo(
    () => closedIncidentWindows[0],
    [closedIncidentWindows],
  );

  const replayCurrentIncident = () => {
    const chosen = currentReplayIncident;
    if (!chosen || chosen.endMs === null) return;
    setIncidentReplayHint("Replaying current incident");
    prefetchPlaybackWindows(chosen.startMs);
    setTimelineT(chosen.startMs);
    setIncidentReplayEndMs(chosen.endMs);
    setTimelinePlaying(true);
  };

  const replayNextIncident = () => {
    const chosen = nextReplayIncident ?? firstReplayIncident;
    if (!chosen || chosen.endMs === null) return;
    if (!nextReplayIncident && firstReplayIncident) {
      setIncidentReplayHint("Wrapped to first incident");
    }
    prefetchPlaybackWindows(chosen.startMs);
    setTimelineT(chosen.startMs);
    setIncidentReplayEndMs(chosen.endMs);
    setTimelinePlaying(true);
  };

  const pulseDrivers = useMemo(() => {
    if (!isMapVisible) return [];
    const { startIndex, endIndex } = windowBoundsByValue(
      timedOvertakes,
      tSlow - OVERTAKE_PULSE_MS,
      tSlow,
      (overtake) => overtake.relMs,
    );
    const out: number[] = [];
    for (let idx = startIndex; idx < endIndex; idx++) {
      const overtake = timedOvertakes[idx];
      if (!overtake) continue;
      out.push(
        overtake.row.overtaking_driver_number,
        overtake.row.overtaken_driver_number,
      );
    }
    return out;
  }, [timedOvertakes, tSlow, isMapVisible]);

  const completedLapsByDriver = useMemo(() => {
    const byDriver = new Map<number, CompletedLapPoint[]>();
    for (const { row: lap, relMs: lapStart } of timedLaps) {
      if (lap.lap_duration === null) continue;
      const endMs = lapStart + lap.lap_duration * 1000;
      let lapsForDriver = byDriver.get(lap.driver_number);
      if (!lapsForDriver) {
        lapsForDriver = [];
        byDriver.set(lap.driver_number, lapsForDriver);
      }
      lapsForDriver.push({ endMs, lapNumber: lap.lap_number });
    }
    for (const lapsForDriver of byDriver.values()) {
      lapsForDriver.sort((a, b) => a.endMs - b.endMs);
    }
    return byDriver;
  }, [timedLaps]);

  // Last completed lap number for the focused driver — used to load heat overlay data.
  // Use the latest lap with a valid duration whose end time is at/before the playhead.
  const focusDriverLap = useMemo(() => {
    if (!isMapVisible) return null;
    if (focusDriver === null) return null;
    return (
      lastAtOrBefore(
        completedLapsByDriver.get(focusDriver) ?? [],
        tSlow,
        (lap) => lap.endMs,
      )?.lapNumber ?? null
    );
  }, [completedLapsByDriver, focusDriver, tSlow, isMapVisible]);

  const compareDriverLap = useMemo(() => {
    if (!isMapVisible) return null;
    if (compareDriver === null) return null;
    return (
      lastAtOrBefore(
        completedLapsByDriver.get(compareDriver) ?? [],
        tSlow,
        (lap) => lap.endMs,
      )?.lapNumber ?? null
    );
  }, [completedLapsByDriver, compareDriver, tSlow, isMapVisible]);

  // Current tyre compound + age per driver at the playhead.
  // Rebuilds when lap/stint data arrives or when the coarse time crosses a lap boundary.
  const activeCompounds = useMemo(() => {
    const result = new Map<
      number,
      { compound: Stint["compound"]; age: number }
    >();
    if (!isMapVisible) return result;
    if (!timedLaps.length || !stints.data?.length) return result;
    const currentLapByDriver = new Map<number, number>();
    for (const { row: lap, relMs: lapRelMs } of timedLaps) {
      if (lapRelMs > tSlow) continue;
      const prev = currentLapByDriver.get(lap.driver_number);
      if (prev === undefined || lap.lap_number > prev)
        currentLapByDriver.set(lap.driver_number, lap.lap_number);
    }
    for (const [driverNum, currentLap] of currentLapByDriver) {
      const stint = stints.data.find(
        (s) =>
          s.driver_number === driverNum &&
          s.lap_start <= currentLap &&
          s.lap_end >= currentLap,
      );
      if (stint)
        result.set(driverNum, {
          compound: stint.compound,
          age: currentLap - stint.lap_start + stint.tyre_age_at_start,
        });
    }
    return result;
  }, [timedLaps, stints.data, tSlow, isMapVisible]);

  // Each car's latest interval to the car ahead (s), parsed once for the
  // battle rings and the 3D gap ribbons.
  const intervalSeconds = useMemo(() => {
    if (!isMapVisible || !intervals.data?.length || !sessionStartMs)
      return null;
    return latestIntervalSeconds(intervals.data, sessionStartMs + tSlow);
  }, [intervals.data, sessionStartMs, tSlow, isMapVisible]);
  // Highlight cars within 1.0 s of the car ahead, not detection-point eligibility.
  const battlingDrivers = useMemo(
    () =>
      intervalSeconds ? battlingFrom(intervalSeconds, 1.0) : new Set<number>(),
    [intervalSeconds],
  );

  // TV camera inputs for the 3D map (races only).
  const directorBase = useMemo(() => {
    if (!isRaceSession || !sessionStartMs) return null;
    return {
      cues: buildDirectorCues(
        overtakes.data ?? [],
        pits.data ?? [],
        sessionStartMs,
      ),
      positions: buildPositionIndex(positions.data ?? []),
    };
  }, [
    isRaceSession,
    sessionStartMs,
    overtakes.data,
    pits.data,
    positions.data,
  ]);
  const director = useMemo(
    (): DirectorData | null =>
      directorBase && directorBase.positions.size > 0
        ? { ...directorBase, battling: battlingDrivers }
        : null,
    [directorBase, battlingDrivers],
  );

  const retiredDrivers = useMemo((): ReadonlySet<number> => {
    return deriveRetiredDrivers({
      positions: positions.data ?? [],
      laps: laps.data ?? [],
      raceControl: raceControl.data ?? [],
      currentT: sessionStartMs + tSlow,
      isRaceSession,
    });
  }, [
    positions.data,
    laps.data,
    raceControl.data,
    sessionStartMs,
    tSlow,
    isRaceSession,
  ]);

  // Tyre Deg table rows follow the race order at the playhead.
  const tyreDegPositions = useMemo(
    () =>
      activeTrackerTab === "deg" && director
        ? positionsAt(director.positions, sessionStartMs + tSlow)
        : null,
    [activeTrackerTab, director, sessionStartMs, tSlow],
  );

  // Tyre Strategy rows follow the current order at the playhead (any session type).
  const strategyPositionIndex = useMemo(
    () =>
      activeTrackerTab === "strategy"
        ? (directorBase?.positions ?? buildPositionIndex(positions.data ?? []))
        : null,
    [activeTrackerTab, directorBase, positions.data],
  );
  const strategyPositions = useMemo(
    () =>
      strategyPositionIndex && strategyPositionIndex.size > 0
        ? positionsAt(strategyPositionIndex, sessionStartMs + tSlow)
        : null,
    [strategyPositionIndex, sessionStartMs, tSlow],
  );

  // 3D gap ribbons: who each battling car is chasing, and by how much.
  const battleGaps = useMemo((): BattleGap[] | null => {
    if (!director || !intervalSeconds) return null;
    const pairs = battlePairs(
      positionsAt(director.positions, sessionStartMs + tSlow),
      battlingDrivers,
      retiredDrivers,
    );
    return labelBattleGaps(pairs, intervalSeconds);
  }, [
    director,
    intervalSeconds,
    battlingDrivers,
    retiredDrivers,
    sessionStartMs,
    tSlow,
  ]);

  // Track all race leader (P1) transition events.
  const raceLeaderEvents = useMemo(() => {
    if (!sessionStartMs || !positions.data?.length) return [];
    const sorted = [...positions.data]
      .map((p) => ({
        ms: new Date(p.date).getTime() - sessionStartMs,
        driverNumber: p.driver_number,
        position: p.position,
      }))
      .filter((p) => p.ms >= 0 && p.position === 1)
      .sort((a, b) => a.ms - b.ms);

    const events: Array<{ ms: number; driverNumber: number }> = [];
    let lastLeader: number | null = null;
    for (const p of sorted) {
      if (p.driverNumber !== lastLeader) {
        events.push({ ms: p.ms, driverNumber: p.driverNumber });
        lastLeader = p.driverNumber;
      }
    }
    return events;
  }, [positions.data, sessionStartMs]);

  // Who leads at the playhead (ring view's LEAD label; OpenF1 can report
  // several cars at 0 s to the leader during a pit cycle).
  const currentLeaderNumber = useMemo(() => {
    let leader: number | null = null;
    for (const ev of raceLeaderEvents) {
      if (ev.ms > tSlow) break;
      leader = ev.driverNumber;
    }
    return leader;
  }, [raceLeaderEvents, tSlow]);

  const mapStatusNotificationDurationMs = useMemo(
    () => mapStatusNotificationMs(RACE_LEADER_NOTIFICATION_MS, playbackSpeed),
    [playbackSpeed],
  );

  const raceLeaderDriver = useMemo(() => {
    if (
      !isMapVisible ||
      !sessionStartMs ||
      !raceLeaderEvents.length ||
      !drivers.data?.length
    ) {
      return null;
    }
    const currentT = tSlow;
    let activeLeaderNum: number | null = null;
    for (const ev of raceLeaderEvents) {
      if (ev.ms > currentT) break;
      if (
        currentT >= ev.ms &&
        currentT < ev.ms + mapStatusNotificationDurationMs
      ) {
        activeLeaderNum = ev.driverNumber;
      }
    }
    if (activeLeaderNum === null) return null;
    return (
      drivers.data.find((d) => d.driver_number === activeLeaderNum) ?? null
    );
  }, [
    raceLeaderEvents,
    drivers.data,
    sessionStartMs,
    tSlow,
    isMapVisible,
    mapStatusNotificationDurationMs,
  ]);

  const fiaStewardsEvents = useMemo(
    () =>
      sessionStartMs && raceControl.data?.length
        ? buildFiaStewardsEvents(raceControl.data, sessionStartMs)
        : [],
    [raceControl.data, sessionStartMs],
  );

  const fiaStewardsBanner = useMemo(() => {
    if (!isMapVisible || !fiaStewardsEvents.length) return null;
    return activeFiaStewardsMessageAt(
      fiaStewardsEvents,
      tSlow,
      mapStatusNotificationMs(
        FIA_STEWARDS_NOTIFICATION_MS,
        playbackSpeed,
      ),
    );
  }, [fiaStewardsEvents, tSlow, isMapVisible, playbackSpeed]);

  // Current session global/sector track flag state at playhead.
  const trackFlagState = useMemo<TrackFlagState | null>(() => {
    if (!isMapVisible) return null;
    if (!sessionStartMs) return null;
    return deriveTrackFlagState(
      raceControl.data ?? [],
      sessionStartMs,
      sessionStartMs + tSlow,
    );
  }, [raceControl.data, sessionStartMs, tSlow, isMapVisible]);

  const activeTrackVehicles = useMemo<ActiveTrackVehicles | null>(() => {
    if (!isMapVisible) return null;
    if (!sessionStartMs) return null;
    const formationLap =
      isRaceSession &&
      lightsOutMs != null &&
      tSlow >= 0 &&
      tSlow < Math.max(0, lightsOutMs - START_LIGHTS_SEQUENCE_MS);
    const cutoff = sessionStartMs + tSlow;

    const state =
      lastAtOrBefore(
        trackVehicleStateTimeline,
        cutoff,
        (point) => point.absMs,
      ) ?? null;
    const safetyCar = state?.safetyCar ?? false;
    const vsc = state?.vsc ?? false;
    const medicalCar = state?.medicalCar ?? false;
    const chequeredFlag =
      lastAtOrBefore(chequeredFlagTimeline, cutoff, (point) => point.absMs)
        ?.shown ?? false;

    if (!safetyCar && !vsc && !medicalCar && !formationLap && !chequeredFlag)
      return null;
    return { safetyCar, vsc, medicalCar, formationLap, chequeredFlag };
  }, [
    trackVehicleStateTimeline,
    chequeredFlagTimeline,
    sessionStartMs,
    tSlow,
    isRaceSession,
    lightsOutMs,
    isMapVisible,
  ]);

  const safetyCarSirenOn = useMemo(() => {
    if (!isMapVisible || !sessionStartMs) return false;
    const cutoff = sessionStartMs + tSlow;
    const safetyCarStarts = timedRaceControlSignals.filter(
      (signal) => signal.phase === "safety_car_start",
    );
    const safetyCarEnds = timedRaceControlSignals.filter(
      (signal) => signal.phase === "safety_car_end",
    );

    const lastSafetyCarStart = lastAtOrBefore(
      safetyCarStarts,
      cutoff,
      (signal) => signal.absMs,
    );
    const lastSafetyCarEnd = lastAtOrBefore(
      safetyCarEnds,
      cutoff,
      (signal) => signal.absMs,
    );

    // Siren ON when leaving the pit lane at deployment and while returning in.
    if (
      lastSafetyCarEnd &&
      cutoff - lastSafetyCarEnd.absMs <= SAFETY_CAR_SIREN_RETURN_MS
    ) {
      return true;
    }

    const safetyCarDeployed = activeTrackVehicles?.safetyCar ?? false;
    if (
      safetyCarDeployed &&
      lastSafetyCarStart &&
      cutoff - lastSafetyCarStart.absMs <= SAFETY_CAR_SIREN_LEAVING_MS
    ) {
      return true;
    }

    return false;
  }, [
    timedRaceControlSignals,
    sessionStartMs,
    tSlow,
    isMapVisible,
    activeTrackVehicles,
  ]);

  const {
    toastsEnabled,
    toastRadio: settingToastRadio,
    toastRadioAutoplay: settingToastRadioAutoplay,
    toastSoundsEnabled,
    toastFlag: settingToastFlag,
    toastInvestigation: settingToastInvestigation,
    toastPenalty: settingToastPenalty,
    toastOvertake: settingToastOvertake,
    toastPit: settingToastPit,
    toastFastestLap: settingToastFastestLap,
    toastUndercut: settingToastUndercut,
    notificationMaxVisible,
    mapShowCompoundBadges,
    mapShowBattleRings,
    mapShowDriverHud,
    mapShowPitRejoin,
    mapShowPitNowWidget,
    mapRingShowPitWindowOutcomes,
    mapShowPitLaneStatus,
    mapShowSectorFlags,
    mapShowRaceLeader,
    mapShowFiaStewards,
    mapShowSectorBox,
    mapShowTrackControls,
    mapShowCompass,
    mapShowWeather,
    mapViewMode,
    leaderboardTelemetry,
    timingShowMinisectors,
    trackerTimingTelemetry,
    trackerTimingCompactColumn,
    trackerTimingMobileCarData,
    trackerTimingShowPosition,
    trackerTimingShowDriver,
    trackerTimingShowAlerts,
    trackerTimingShowBestLap,
    trackerTimingShowLastLap,
    trackerTimingShowGap,
    trackerTimingShowInterval,
    trackerTimingShowS1,
    trackerTimingShowS2,
    trackerTimingShowS3,
    trackerTimingShowPosDelta,
    trackerTimingShowTyre,
    trackerTimingShowPit,
    trackerTimingShowLap,
    trackerTimingShowSpeed,
    trackerTimingShowGear,
    trackerTimingShowRpm,
    trackerTimingShowThrBrk,
    trackerTimingShowDrs,
    timingMobileShowPosition,
    timingMobileShowDriver,
    timingMobileShowAlerts,
    timingMobileShowBestLap,
    timingMobileShowLastLap,
    timingMobileShowGap,
    timingMobileShowS1,
    timingMobileShowS2,
    timingMobileShowS3,
    timingMobileShowPosDelta,
    timingMobileShowTyre,
    timingMobileShowPitCount,
    timingMobileShowInterval,
    timingMobileShowLap,
    trackScreenshotPngEnabled,
    defaultSpeed,
    showPlaybackSpeedControls,
    showPlaybackEventChips,
    catchupSummaryEnabled,
    isHelpOpen,
    isOpen: isSettingsOpen,
    isTourOpen,
    openHelp,
    setSetting,
  } = useSettings();

  const pitLaneStatus = useMemo(
    () =>
      mapShowPitLaneStatus && isMapVisible && sessionStartMs
        ? derivePitLaneStatus(raceControl.data ?? [], sessionStartMs + tSlow)
        : null,
    [
      mapShowPitLaneStatus,
      raceControl.data,
      sessionStartMs,
      tSlow,
      isMapVisible,
    ],
  );

  const ringPositions = useMemo(() => {
    if (
      !isMapVisible ||
      mapViewMode !== "ring" ||
      !directorBase ||
      !sessionStartMs
    )
      return null;
    return positionsAt(directorBase.positions, sessionStartMs + tSlow);
  }, [isMapVisible, mapViewMode, directorBase, sessionStartMs, tSlow]);

  // Ring view gap labels: each car's latest interval row (races only).
  const ringIntervalRows = useMemo(() => {
    if (!isMapVisible || mapViewMode !== "ring" || !isRaceSession) return null;
    if (!intervals.data?.length || !sessionStartMs) return null;
    return latestIntervalRows(intervals.data, sessionStartMs + tSlow);
  }, [
    isMapVisible,
    mapViewMode,
    isRaceSession,
    intervals.data,
    sessionStartMs,
    tSlow,
  ]);
  // Gap-to-leader snapshot for the focused driver's pit rejoin projection.
  const pitRejoinGaps = useMemo(() => {
    if (!isMapVisible || !isRaceSession ||
      !(mapShowPitRejoin || mapShowPitNowWidget ||
        (mapViewMode === "ring" && mapRingShowPitWindowOutcomes))) return null;
    if (focusDriver === null || !sessionStartMs) return null;
    if (!intervals.data?.length) return null;
    return latestGapsToLeader(intervals.data, sessionStartMs + tSlow);
  }, [
    isMapVisible,
    mapShowPitRejoin,
    mapShowPitNowWidget,
    mapViewMode,
    mapRingShowPitWindowOutcomes,
    isRaceSession,
    focusDriver,
    sessionStartMs,
    intervals.data,
    tSlow,
  ]);

  // ── Live car telemetry for the leaderboard (all drivers) ────────────────────
  // Fetched only when the leaderboard view is active AND the setting is on — it's
  // a ~22k-row window per chunk, so we don't pay for it on other views.
  const trackerTimingDesktopTelemetryEnabled =
    trackerTimingTelemetry &&
    (trackerTimingShowSpeed ||
      trackerTimingShowGear ||
      trackerTimingShowRpm ||
      trackerTimingShowThrBrk ||
      trackerTimingShowDrs);
  const trackerTimingTelemetryEnabled =
    (trackerTimingDesktopTelemetryEnabled || trackerTimingMobileCarData) &&
    currentView === "tracker" &&
    (activeTrackerTab === "timing" ||
      (isCompactViewport && activeTrackerTab === "map"));
  const telemetryEnabled =
    (leaderboardTelemetry && currentView === "leaderboard") ||
    trackerTimingTelemetryEnabled;

  const timingColumnVisibility = useMemo(
    () => ({
      position: trackerTimingShowPosition,
      driver: trackerTimingShowDriver,
      alerts: trackerTimingShowAlerts,
      bestLap: trackerTimingShowBestLap,
      lastLap: trackerTimingShowLastLap,
      gap: trackerTimingShowGap,
      interval: trackerTimingShowInterval,
      s1: trackerTimingShowS1,
      s2: trackerTimingShowS2,
      s3: trackerTimingShowS3,
      posDelta: trackerTimingShowPosDelta,
      tyre: trackerTimingShowTyre,
      pit: trackerTimingShowPit,
      currentLap: trackerTimingShowLap,
      speed: trackerTimingShowSpeed,
      gear: trackerTimingShowGear,
      rpm: trackerTimingShowRpm,
      thrBrk: trackerTimingShowThrBrk,
      drs: trackerTimingShowDrs,
    }),
    [
      trackerTimingShowPosition,
      trackerTimingShowDriver,
      trackerTimingShowAlerts,
      trackerTimingShowBestLap,
      trackerTimingShowLastLap,
      trackerTimingShowGap,
      trackerTimingShowInterval,
      trackerTimingShowS1,
      trackerTimingShowS2,
      trackerTimingShowS3,
      trackerTimingShowPosDelta,
      trackerTimingShowTyre,
      trackerTimingShowPit,
      trackerTimingShowLap,
      trackerTimingShowSpeed,
      trackerTimingShowGear,
      trackerTimingShowRpm,
      trackerTimingShowThrBrk,
      trackerTimingShowDrs,
    ],
  );
  const allCarData = useAllCarDataWindow(
    sessionKey,
    sessionStartMs,
    telemetryChunkIdx,
    telemetryEnabled && secondaryEnabled,
    {
      includePreviousChunk: false,
      includeNextChunk: false,
    },
  );

  // PlaybackBar seeks can skip directly to distant laps or incidents. Start the
  // exact session-aligned requests the destination view will subscribe to, so
  // warmed proxy entries are reused rather than requesting arbitrary ranges.
  const prefetchPlaybackWindows = useCallback(
    (targetMs: number) => {
      if (sessionKey === null || sessionStartMs <= 0) return;

      if (isMapVisible) {
        const locationIdx = locationChunkIndexFor(targetMs);
        void queryClient.prefetchQuery(
          locationChunkQueryOptions(sessionKey, sessionStartMs, locationIdx),
        );
      }

      if (telemetryEnabled) {
        void queryClient.prefetchQuery(
          allCarDataWindowQueryOptions(
            sessionKey,
            sessionStartMs,
            chunkIndexFor(targetMs),
          ),
        );
      }
    },
    [isMapVisible, queryClient, sessionKey, sessionStartMs, telemetryEnabled],
  );

  // Group samples per driver, sorted by session-relative ms. Rebuilds only when
  // the fetched window changes (every ~5 min of session time), not every tick.
  const carSamplesByDriver = useMemo(() => {
    const m = new Map<number, { ms: number; d: CarData }[]>();
    if (!sessionStartMs) return m;
    for (const d of allCarData.data) {
      const ms = new Date(d.date).getTime() - sessionStartMs;
      let arr = m.get(d.driver_number);
      if (!arr) {
        arr = [];
        m.set(d.driver_number, arr);
      }
      arr.push({ ms, d });
    }
    for (const arr of m.values()) arr.sort((a, b) => a.ms - b.ms);
    return m;
  }, [allCarData.data, sessionStartMs]);

  // Latest car-data sample per driver at the playhead (binary search per driver).
  const carDataAtT = useMemo((): ReadonlyMap<number, CarData> => {
    const m = new Map<number, CarData>();
    for (const [num, arr] of carSamplesByDriver) {
      const s = lastAtOrBefore(arr, tSlow, (sample) => sample.ms)?.d;
      if (s) m.set(num, s);
    }
    return m;
  }, [carSamplesByDriver, tSlow]);

  // Latest weather sample at or before the playhead.
  const weatherAtT = useMemo(() => {
    return weatherAtSessionTime(weather.data ?? [], sessionStartMs, t);
  }, [weather.data, sessionStartMs, t]);

  // Apply default speed when a new session loads.
  useEffect(() => {
    if (!sessionKey) return;
    useTimeline.getState().setSpeed(defaultSpeed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionKey]);

  // The start-light sequence always plays at 1x, whatever the playback speed.
  useEffect(() => {
    const { setRealTimeWindows } = useTimeline.getState();
    setRealTimeWindows(raceStartsMs.map(startLightsWindow));
    return () => setRealTimeWindows([]);
  }, [raceStartsMs]);

  const toastEvents = useMemo(() => {
    if (!shouldBuildToastEvents || !sessionStartMs) return [];
    return buildToastEvents(
      teamRadio.data ?? [],
      raceControl.data ?? [],
      overtakes.data ?? [],
      pits.data ?? [],
      sessionStartMs,
      laps.data ?? [],
      stints.data ?? [],
      sessionPitBattles,
    );
  }, [
    teamRadio.data,
    raceControl.data,
    overtakes.data,
    pits.data,
    sessionStartMs,
    laps.data,
    stints.data,
    sessionPitBattles,
    shouldBuildToastEvents,
  ]);

  const filteredToastEvents = useMemo(() => {
    if (!shouldTrackToasts || !toastsEnabled) return [];
    return toastEvents.filter((ev) => {
      if (ev.kind === "radio") return settingToastRadio;
      if (ev.kind === "flag") return settingToastFlag;
      if (ev.kind === "investigation") return settingToastInvestigation;
      if (ev.kind === "penalty") return settingToastPenalty;
      if (ev.kind === "overtake") return settingToastOvertake;
      if (ev.kind === "pit") return settingToastPit;
      if (ev.kind === "fastest_lap") return settingToastFastestLap;
      if (ev.kind === "undercut") return settingToastUndercut;
      return true;
    });
  }, [
    toastEvents,
    shouldTrackToasts,
    toastsEnabled,
    settingToastRadio,
    settingToastFlag,
    settingToastInvestigation,
    settingToastPenalty,
    settingToastOvertake,
    settingToastPit,
    settingToastFastestLap,
    settingToastUndercut,
  ]);

  const { toasts, dismiss } = useEventToasts(
    filteredToastEvents,
    t,
    notificationMaxVisible,
  );
  const playheadForRadioRef = useRef(t);
  useEffect(() => {
    if (t < playheadForRadioRef.current) {
      const { activeId, end } = useRadioPlayback.getState();
      if (activeId) end(activeId);
    }
    playheadForRadioRef.current = t;
  }, [t]);
  useEffect(() => {
    const { activeId, end } = useRadioPlayback.getState();
    if (activeId) end(activeId);
  }, [sessionKey]);
  const {
    summary: catchupSummary,
    dismiss: dismissCatchup,
    skipNextSeek: skipWelcomeCatchup,
    showEarlierEvents,
  } = useCatchupSummary(filteredToastEvents, t);

  useEffect(() => {
    const join = liveJoinRef.current;
    if (join.sessionKey !== sessionKey) {
      const firstSelection = join.sessionKey === null && join.firstSelection;
      liveJoinRef.current = {
        sessionKey,
        firstSelection,
        attempted: false,
        cutoff: null,
        summarized: false,
      };
      dismissCatchup();
    }
    const current = liveJoinRef.current;
    if (sessionKey === null || !session || current.attempted) return;
    current.attempted = true;
    const now = Date.now();
    const timeline = useTimeline.getState();
    if (current.firstSelection && initialTimedLinkRef.current) {
      if (timeline.t !== t) skipWelcomeCatchup();
      return;
    }
    if (
      !live || now <= sessionStartMs || now >= sessionEndMs || replayUnavailable ||
      timeline.t !== 0 || timeline.playing
    ) return;
    current.cutoff = now - sessionStartMs;
    skipWelcomeCatchup();
    timeline.setSpeed(1);
    timeline.setT(current.cutoff);
    timeline.setPlaying(true);
  }, [sessionKey, session, live, sessionStartMs, sessionEndMs, replayUnavailable, dismissCatchup, skipWelcomeCatchup, t]);

  useEffect(() => {
    const join = liveJoinRef.current;
    if (join.sessionKey !== sessionKey || join.cutoff === null || join.summarized ||
        liveHistory === "loading" || !coreSettled ||
        (!accessDenied && (!secondaryEnabled ||
          [stints, pits, overtakes, teamRadio].some((query) => query.isPending || query.isFetching)))) return;
    join.summarized = true;
    if (catchupSummaryEnabled) {
      const notice = liveHistory === "incomplete" || liveHistory === "unavailable" || liveHistory === "disabled"
        ? "Shared live event history may be incomplete; some earlier events may be missing."
        : undefined;
      showEarlierEvents(toastEvents, join.cutoff, notice);
    }
  }, [sessionKey, liveHistory, coreSettled, accessDenied, secondaryEnabled, stints, pits,
    overtakes, teamRadio, catchupSummaryEnabled, showEarlierEvents, toastEvents]);

  const effectiveDuration = durationMs || DEFAULT_SESSION_MS;

  // Latest session-relative timestamp across all telemetry/timing feeds —
  // used so non-race sessions (qualifying, practice) play back for as long
  // as there is actual data, instead of stopping at the nominal scheduled
  // session duration.
  const latestDataMs = useMemo(() => {
    if (!sessionStartMs) return null;
    let latest: number | null = null;
    const consider = (dateStr: string | null | undefined) => {
      if (!dateStr) return;
      const ms = new Date(dateStr).getTime() - sessionStartMs;
      if (Number.isFinite(ms))
        latest = latest === null ? ms : Math.max(latest, ms);
    };
    for (const { row: lap, relMs: lapStartMs } of timedLaps) {
      if (lap.date_start && lap.lap_duration && lap.lap_duration > 0) {
        latest = Math.max(latest ?? 0, lapStartMs + lap.lap_duration * 1000);
      } else {
        latest = latest === null ? lapStartMs : Math.max(latest, lapStartMs);
      }
    }
    for (const entry of positions.data ?? []) consider(entry.date);
    for (const entry of intervals.data ?? []) consider(entry.date);
    for (const entry of weather.data ?? []) consider(entry.date);
    for (const entry of teamRadio.data ?? []) consider(entry.date);
    for (const entry of raceControl.data ?? []) consider(entry.date);
    for (const entry of overtakes.data ?? []) consider(entry.date);
    for (const entry of pits.data ?? []) consider(entry.date);
    return latest;
  }, [
    sessionStartMs,
    timedLaps,
    positions.data,
    intervals.data,
    weather.data,
    teamRadio.data,
    raceControl.data,
    overtakes.data,
    pits.data,
  ]);

  // Calculate extended duration to include post-race laps and radios (outlap + post-race comms)
  const postRaceDurationMs = useMemo(() => {
    if (!isRaceSession || chequeredMs === null || !sessionStartMs) return null;

    let latestMs = chequeredMs;

    // Check for post-race laps (outlaps)
    if (timedLaps.length) {
      for (const { row: lap, relMs: lapStartMs } of timedLaps) {
        if (lap.date_start && lap.lap_duration && lap.lap_duration > 0) {
          const lapEndMs = lapStartMs + lap.lap_duration * 1000;
          if (lapEndMs > chequeredMs) {
            latestMs = Math.max(latestMs, lapEndMs);
          }
        }
      }
    }

    // Check for post-race radio messages
    if (timedTeamRadio.length) {
      for (const { relMs: radioMs } of timedTeamRadio) {
        if (radioMs > chequeredMs) {
          latestMs = Math.max(latestMs, radioMs);
        }
      }
    }

    return latestMs > chequeredMs ? latestMs : null;
  }, [isRaceSession, chequeredMs, sessionStartMs, timedLaps, timedTeamRadio]);

  const recordedDurationMs: number =
    isRaceSession && chequeredMs !== null && postRaceDurationMs !== null
      ? postRaceDurationMs
      : isRaceSession && chequeredMs !== null
        ? chequeredMs
        : !isRaceSession && latestDataMs !== null
          ? Math.max(latestDataMs, effectiveDuration)
          : effectiveDuration;
  const playbackDurationMs = live && Date.now() < sessionEndMs
    ? Math.max(recordedDurationMs, effectiveDuration)
    : recordedDurationMs;
  const trackStatusSegments = useMemo(
    () => buildTrackStatusSegments(raceControl.data ?? [], sessionStartMs, playbackDurationMs),
    [raceControl.data, sessionStartMs, playbackDurationMs],
  );
  // The "show results" button becomes available as soon as the chequered
  // flag falls (races) — no need to wait for post-race outlaps/radio. Non-race
  // sessions have no chequered flag, so they use the same "all data played
  // back" trigger as before.
  const resultsAvailableMs: number | null =
    chequeredMs ??
    (!isRaceSession ? latestDataMs : null) ??
    (durationMs > 0 ? durationMs : null);
  const canShowResultsButton =
    resultsAvailableMs !== null && t >= resultsAvailableMs;
  // The dialog itself only auto-opens once the session has actually ended
  // (including any post-race outlaps/radio for races, or all available data
  // for non-race sessions) — see playbackDurationMs above.
  const showFinalClassification =
    t >= playbackDurationMs && (sessionResult.data?.length ?? 0) > 0;
  const totalLapCount = useMemo(() => {
    if (!isRaceSession) return null;
    return raceLapCount(laps.data ?? [], sessionResult.data ?? []);
  }, [isRaceSession, laps.data, sessionResult.data]);

  const commentaryLapLabel = useMemo(() => {
    if (currentLap <= 0) return "—";
    if (totalLapCount === null) return String(currentLap);
    return `${Math.min(currentLap, totalLapCount)}/${totalLapCount}`;
  }, [currentLap, totalLapCount]);
  const isPracticeCommentarySession = useMemo(
    () => isPracticeSession(session?.session_name ?? ""),
    [session?.session_name],
  );

  const commentaryTimedPositions = useMemo(() => {
    if (!sessionStartMs || !positions.data?.length) return [];
    return positions.data
      .map((entry) => ({
        ms: new Date(entry.date).getTime() - sessionStartMs,
        num: entry.driver_number,
        position: entry.position,
      }))
      .sort((a, b) => a.ms - b.ms);
  }, [positions.data, sessionStartMs]);

  const commentaryKeyMoments = useMemo(() => {
    if (!sessionStartMs) return [];
    return buildKeyMoments(
      commentaryTimedPositions,
      toastEvents,
      raceControl.data ?? [],
      drivers.data ?? [],
      sessionStartMs,
    );
  }, [
    commentaryTimedPositions,
    toastEvents,
    raceControl.data,
    drivers.data,
    sessionStartMs,
  ]);

  const commentaryKeyMomentsCount = useMemo(() => {
    if (commentaryTimeMode === "all") return commentaryKeyMoments.length;
    return commentaryKeyMoments.filter((moment) => moment.ms <= t).length;
  }, [commentaryKeyMoments, commentaryTimeMode, t]);

  const commentaryTabs = useMemo(
    () =>
      [
        ["rc", "Race Control", "RC", raceControl.data?.length ?? 0, "entries"],
        ["radio", "Team Radio", "Radio", teamRadio.data?.length ?? 0, "clips"],
        ["pits", "Pit Stops", "Pits", pits.data?.length ?? 0, "stops"],
        ["passes", "Overtakes", "Passes", overtakes.data?.length ?? 0, "moves"],
        [
          "moments",
          "Key Moments",
          "Moments",
          commentaryKeyMomentsCount,
          "beats",
        ],
        ["chapters", "Chapters", "Chptrs", incidentWindows.length, "windows"],
        ["weather", "Weather", "WX", weather.data?.length ?? 0, "readings"],
      ] as const,
    [
      commentaryKeyMomentsCount,
      incidentWindows.length,
      overtakes.data?.length,
      pits.data?.length,
      raceControl.data?.length,
      teamRadio.data?.length,
      weather.data?.length,
    ],
  );

  // ── Session countdown (practice / qualifying) ────────────────────────────
  const sessionName = session?.session_name ?? "";
  const qualiPhase = isQualiSession(sessionName)
    ? detectQualiPhase(raceControl.data ?? [], sessionStartMs, t)
    : null;
  const commentaryStatusLabel = useMemo(() => {
    if (isPracticeCommentarySession) return sessionName || "Practice";
    if (isQualiSession(sessionName)) return sessionName || "Qualifying";
    return `Lap ${commentaryLapLabel}`;
  }, [isPracticeCommentarySession, commentaryLapLabel, sessionName]);

  const qualiPhaseStartTimes = useMemo(() => {
    if (!sessionStartMs || !isQualiSession(sessionName)) {
      return {
        q1StartMs: null as number | null,
        q2StartMs: null as number | null,
        q3StartMs: null as number | null,
        q1EndMs: null as number | null,
        q2EndMs: null as number | null,
        q3EndMs: null as number | null,
      };
    }

    const actualStart = (phase: number) =>
      timedRaceControl.find(
        ({ row, relMs }) =>
          relMs >= 0 &&
          row.qualifying_phase === phase &&
          /^SESSION STARTED\b/i.test(row.message ?? ""),
      )?.relMs ?? null;
    let q1StartMs: number | null = actualStart(1);
    let q2StartMs: number | null = actualStart(2);
    let q3StartMs: number | null = actualStart(3);
    let q1EndMs: number | null = null;
    let q2EndMs: number | null = null;
    let q3EndMs: number | null = null;
    let firstSessionStartMs: number | null = null;
    for (const { row: entry, relMs } of timedRaceControl) {
      if (relMs < 0) continue;
      const msg = (entry.message ?? "").toUpperCase();

      // Prefer explicit phase markers from the API when present.
      if (q1StartMs === null && entry.qualifying_phase === 1) q1StartMs = relMs;
      if (q2StartMs === null && entry.qualifying_phase === 2) q2StartMs = relMs;
      if (q3StartMs === null && entry.qualifying_phase === 3) q3StartMs = relMs;

      if (firstSessionStartMs === null && /\bSESSION STARTED\b/.test(msg)) {
        firstSessionStartMs = relMs;
      }

      // Fallback for sessions where qualifying_phase is missing.
      if (
        q1StartMs === null &&
        /\bQ1\b/.test(msg) &&
        /(STARTED|START|GREEN|WILL START|SESSION START)/.test(msg)
      ) {
        q1StartMs = relMs;
      }
      if (
        q2StartMs === null &&
        /\bQ2\b/.test(msg) &&
        /(STARTED|START|GREEN|WILL START|SESSION START)/.test(msg)
      ) {
        q2StartMs = relMs;
      }
      if (
        q3StartMs === null &&
        /\bQ3\b/.test(msg) &&
        /(STARTED|START|GREEN|WILL START|SESSION START)/.test(msg)
      ) {
        q3StartMs = relMs;
      }

      if (
        q1EndMs === null &&
        /\bQ1\b/.test(msg) &&
        /(END|ENDED|ELIMINAT|CHEQUERED|OVER|WILL NOT BE RESUMED)/.test(msg)
      ) {
        q1EndMs = relMs;
      }
      if (
        q2EndMs === null &&
        /\bQ2\b/.test(msg) &&
        /(END|ENDED|ELIMINAT|CHEQUERED|OVER|WILL NOT BE RESUMED)/.test(msg)
      ) {
        q2EndMs = relMs;
      }
      if (
        q3EndMs === null &&
        /\bQ3\b/.test(msg) &&
        /(END|ENDED|ELIMINAT|CHEQUERED|OVER|WILL NOT BE RESUMED)/.test(msg)
      ) {
        q3EndMs = relMs;
      }

      if (
        q1StartMs !== null &&
        q2StartMs !== null &&
        q3StartMs !== null &&
        q1EndMs !== null &&
        q2EndMs !== null &&
        q3EndMs !== null
      ) {
        break;
      }
    }

    // Untagged feeds: Q1 is the first "SESSION STARTED" before Q2 begins.
    if (
      q1StartMs === null &&
      firstSessionStartMs !== null &&
      (q2StartMs === null || firstSessionStartMs < q2StartMs)
    ) {
      q1StartMs = firstSessionStartMs;
    }

    return { q1StartMs, q2StartMs, q3StartMs, q1EndMs, q2EndMs, q3EndMs };
  }, [timedRaceControl, sessionName, sessionStartMs]);

  const countdownMs = useMemo(() => {
    if (!isTimedSession(sessionName) || effectiveDuration <= 0) return null;

    if (isQualiSession(sessionName) && sessionStartMs) {
      const remaining = qualiClockRemainingMs(
        raceControl.data ?? [],
        sessionStartMs,
        t,
        sessionName,
      );
      if (remaining !== null) return remaining;
    }

    return Math.max(0, effectiveDuration - t);
  }, [effectiveDuration, raceControl.data, sessionName, sessionStartMs, t]);

  function openResultsDialog() {
    setIsResultsDialogOpen(true);
  }

  function closeResultsDialog() {
    setIsResultsDialogOpen(false);
  }

  useEffect(() => {
    if (!showFinalClassification) {
      setIsResultsDialogOpen(false);
      hasAutoShownResultsRef.current = false;
      return;
    }

    if (!sessionResult.isError && !hasAutoShownResultsRef.current) {
      hasAutoShownResultsRef.current = true;
      setIsResultsDialogOpen(true);
    }
  }, [sessionResult.isError, showFinalClassification]);

  useEffect(() => {
    if (!isQualiSession(sessionName) || !qualiPhase) {
      setIsQualiEliminationsDialogOpen(false);
    }
  }, [qualiPhase, sessionName]);

  // ── App tour ──────────────────────────────────────────────────────────────
  // The introduction and optional tour wait for the visible replay data.
  const isTourReady =
    timingReady &&
    !isLoadingSessionData &&
    (!isMapVisible || (location.isSuccess && location.data.length > 0));
  const welcome = useReplayWelcome(isTourReady, live, timelinePlaying);
  const [startingWelcomeReplay, setStartingWelcomeReplay] = useState(false);
  const [welcomeReplayError, setWelcomeReplayError] = useState<string | null>(
    null,
  );
  const welcomeRequest = useRef({ id: 0 });
  useEffect(() => {
    const request = welcomeRequest.current;
    setStartingWelcomeReplay(false);
    setWelcomeReplayError(null);
    return () => {
      request.id++;
    };
  }, [sessionKey, live, timelinePlaying]);
  const welcomeRaceStart =
    isRaceSession &&
    lightsOutMs !== null &&
    lightsOutMs >= 0 &&
    lightsOutMs <= playbackDurationMs;

  function closeWelcome(tour: boolean) {
    welcomeRequest.current.id++;
    setStartingWelcomeReplay(false);
    setWelcomeReplayError(null);
    if (tour) welcome.takeTour();
    else welcome.dismiss("dismiss");
  }

  const welcomeTitleId = useId();
  const welcomeDescriptionId = useId();
  const welcomeDialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!welcome.visible) return;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    welcomeDialogRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus();
      }
    };
  }, [welcome.visible]);

  async function startWelcomeReplay() {
    if (startingWelcomeReplay || sessionKey === null || !sessionStartMs) return;
    const request = ++welcomeRequest.current.id;
    const targetMs =
      welcomeRaceStart && lightsOutMs !== null
        ? Math.max(0, startLightsWindow(lightsOutMs).startMs)
        : 0;
    setStartingWelcomeReplay(true);
    setWelcomeReplayError(null);
    trackEvent("replay_welcome_play_requested", {
      mode: welcomeRaceStart ? "race_start" : "session_start",
      target_ms: targetMs,
    });
    try {
      const rows = await queryClient.fetchQuery({
        ...locationChunkQueryOptions(
          sessionKey,
          sessionStartMs,
          locationChunkIndexFor(targetMs),
        ),
        staleTime: welcomeReplayError ? 0 : Infinity,
      });
      if (request !== welcomeRequest.current.id) return;
      if (rows.length === 0) {
        setWelcomeReplayError(
          "Track data is unavailable for this moment. Try again or explore the session.",
        );
        trackEvent("replay_welcome_play_failed", { reason: "empty_location" });
        return;
      }
      if (targetMs !== useTimeline.getState().t) skipWelcomeCatchup();
      setTimelineT(targetMs);
      useTimeline.getState().setSpeed(1);
      // Commit the view and playhead together after the clock's URL subscription.
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set("view", "tracker");
          if (isCompactViewport) next.set("ttab", "map");
          if (targetMs > 0) next.set("t", String(Math.round(targetMs / 1000)));
          else next.delete("t");
          next.delete("speed");
          replaceHistorySearchParams(next);
          return next;
        },
        { replace: true },
      );
      setTimelinePlaying(true);
      welcome.dismiss("play");
      trackEvent("replay_welcome_play_started", {
        mode: welcomeRaceStart ? "race_start" : "session_start",
        target_ms: targetMs,
      });
    } catch (error) {
      if (request !== welcomeRequest.current.id) return;
      setWelcomeReplayError(
        "Could not load the replay. Try again or explore the session.",
      );
      trackEvent("replay_welcome_play_failed", {
        reason: error instanceof Error ? error.name : "unknown",
      });
    } finally {
      if (request === welcomeRequest.current.id)
        setStartingWelcomeReplay(false);
    }
  }
  // Every step points at the Driver Tracker layout.
  useEffect(() => {
    if (isTourOpen && currentView !== "tracker") setView("tracker");
  }, [isTourOpen, currentView, setView]);
  // Hold the replay still while the tour talks over it, then carry on. Live
  // sessions keep running so they don't fall behind the live edge.
  useEffect(() => {
    if (!isTourOpen || live) return;
    const wasPlaying = useTimeline.getState().playing;
    if (wasPlaying) setTimelinePlaying(false);
    return () => {
      if (wasPlaying) setTimelinePlaying(true);
    };
  }, [isTourOpen, live, setTimelinePlaying]);

  useKeyboardShortcuts({
    lapStarts: lapMarks,
    eventTimes: keyMomentMarks,
    durationMs: playbackDurationMs,
    setView,
    isModalOpen: isHelpOpen || isSettingsOpen || isTourOpen || welcome.visible,
    onOpenHelp: openHelp,
    enabled: sessionKey !== null && !replayUnavailable,
  });

  function setFocusSelection(
    focus: number | null,
    compare: number | null,
    source: string = "unknown",
  ) {
    trackEvent("raceweekend_focus_changed", {
      focus_driver: focus ?? -1,
      compare_driver: compare ?? -1,
      source,
    });
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (focus === null || Number.isNaN(focus)) next.delete("focus");
        else next.set("focus", String(focus));
        if (compare === null || Number.isNaN(compare)) next.delete("compare");
        else next.set("compare", String(compare));
        return next;
      },
      { replace: true },
    );
  }

  const toggleFocus = (num: number) => {
    if (focusDriver === null) {
      setFocusSelection(num, null, "select_initial");
      return;
    }
    if (focusDriver === num) {
      setFocusSelection(null, null, "deselect_same");
      return;
    }
    // Clicking a different driver should move focus to that driver immediately.
    // This keeps row/map interactions predictable (focus follows click).
    setFocusSelection(num, null, "switch_focus");
  };

  const clearFocusSelection = () => {
    setFocusSelection(null, null, "clear_focus");
  };

  // ── Shared sub-components ────────────────────────────────────────────────────

  // The phone Timing tab keeps the ticker alongside its quick settings.
  const mobileRaceControlTicker = (
    <div className="flex min-w-0 flex-1 text-caption font-bold uppercase tracking-widest">
      <LatestRaceControlTicker
        raceControl={raceControl.data ?? []}
        drivers={drivers.data ?? []}
        sessionTimeMs={t}
        sessionStartMs={sessionStartMs}
        onJumpToSessionTime={setTimelineT}
        className="border-t-0"
      />
    </div>
  );

  const trackerSessionInfoProps = {
    laps: laps.data ?? [],
    raceControl: raceControl.data ?? [],
    drivers: drivers.data ?? [],
    sessionTimeMs: tTiming,
    sessionStartMs,
    sessionName,
    qualiPhase,
    countdownMs,
    airTemp: weatherAtT?.air_temperature ?? null,
    trackTemp: weatherAtT?.track_temperature ?? null,
    isRaceSession,
    lightsOutMs,
    totalLapCount,
    onShowEliminations: isQualiSession(sessionName) && qualiPhase
      ? () => setIsQualiEliminationsDialogOpen(true)
      : undefined,
    onShowResults: canShowResultsButton && !sessionResult.isError
      ? openResultsDialog
      : undefined,
    onJumpToSessionTime: setTimelineT,
    showTicker: false,
  };

  const mapRaceControlTicker =
    sessionStartMs !== 0 &&
    (!isCompactViewport ||
      (normalizedRcEvents.length > 0 && normalizedRcEvents[0]!.ms <= t)) ? (
      <div
        data-testid="track-map-race-control"
        className="relative z-50 flex h-9 min-w-0 shrink-0 items-stretch border-b border-panel bg-track text-caption font-bold uppercase tracking-widest"
      >
        {!isCompactViewport && <SessionInfoBar {...trackerSessionInfoProps} compact />}
        <LatestRaceControlTicker
          raceControl={raceControl.data ?? []}
          drivers={drivers.data ?? []}
          sessionTimeMs={t}
          sessionStartMs={sessionStartMs}
          onJumpToSessionTime={setTimelineT}
          className="border-t-0"
        />
      </div>
    ) : null;

  const timingTower = (
    <LiveTiming
      overtakes={overtakes.data}
      radios={teamRadio.data}
      pitBattles={elapsedPitBattles}
      drivers={drivers.data ?? []}
      positions={positions.data ?? []}
      intervals={intervals.data ?? []}
      pits={pits.data ?? []}
      laps={laps.data ?? []}
      raceControl={raceControl.data ?? []}
      stints={stints.data ?? []}
      grid={grid.data ?? []}
      sessionName={session?.session_name}
      sessionTimeMs={tTiming}
      sessionStartMs={sessionStartMs}
      isLoading={positions.isPending && sessionKey !== null}
      totalLapCount={totalLapCount}
      selectedDriver={focusDriver}
      compareDriver={compareDriver}
      onSelectDriver={toggleFocus}
      carData={trackerTimingTelemetryEnabled ? carDataAtT : undefined}
      showMinisectors={timingShowMinisectors}
      showDenseMobileTelemetry={trackerTimingMobileCarData}
      showMobilePositionColumn={timingMobileShowPosition}
      showMobileDriverColumn={timingMobileShowDriver}
      showMobileAlertsColumn={timingMobileShowAlerts}
      showMobileBestLapColumn={timingMobileShowBestLap}
      showMobileLastLapColumn={timingMobileShowLastLap}
      showMobileGapColumn={timingMobileShowGap}
      showMobileS1Column={timingMobileShowS1}
      showMobileS2Column={timingMobileShowS2}
      showMobileS3Column={timingMobileShowS3}
      showMobilePosDeltaColumn={timingMobileShowPosDelta}
      showMobileTyreColumn={timingMobileShowTyre}
      showMobilePitCountColumn={timingMobileShowPitCount}
      showIntervalColumn={trackerTimingShowInterval}
      showMobileIntervalColumn={timingMobileShowInterval}
      showMobileCurrentLapColumn={timingMobileShowLap}
      showMobileSectorsColumns={
        timingMobileShowS1 || timingMobileShowS2 || timingMobileShowS3
      }
      columnVisibility={timingColumnVisibility}
      compactDriverColumn
      combinedTelemetryColumn={trackerTimingCompactColumn}
      mobileStickyTopRef={isCompactViewport ? mobileTrackerHeaderRef : undefined}
      dense
      chequeredMs={chequeredMs}
    />
  );

  // Leaderboard view gets the same tower plus live car-data columns.
  const leaderboardTower = (
    <LiveTiming
      overtakes={overtakes.data}
      radios={teamRadio.data}
      pitBattles={elapsedPitBattles}
      drivers={drivers.data ?? []}
      positions={positions.data ?? []}
      intervals={intervals.data ?? []}
      pits={pits.data ?? []}
      laps={laps.data ?? []}
      raceControl={raceControl.data ?? []}
      stints={stints.data ?? []}
      grid={grid.data ?? []}
      sessionName={session?.session_name}
      sessionTimeMs={tTiming}
      sessionStartMs={sessionStartMs}
      isLoading={positions.isPending && sessionKey !== null}
      totalLapCount={totalLapCount}
      selectedDriver={focusDriver}
      compareDriver={compareDriver}
      onSelectDriver={toggleFocus}
      carData={telemetryEnabled ? carDataAtT : undefined}
      showMinisectors={timingShowMinisectors}
      showIntervalColumn
      showFullLastName
      showMobilePositionColumn={timingMobileShowPosition}
      showMobileDriverColumn={timingMobileShowDriver}
      showMobileAlertsColumn={timingMobileShowAlerts}
      showMobileBestLapColumn={timingMobileShowBestLap}
      showMobileLastLapColumn={timingMobileShowLastLap}
      showMobileGapColumn={timingMobileShowGap}
      showMobileS1Column={timingMobileShowS1}
      showMobileS2Column={timingMobileShowS2}
      showMobileS3Column={timingMobileShowS3}
      showMobilePosDeltaColumn={timingMobileShowPosDelta}
      showMobileTyreColumn={timingMobileShowTyre}
      showMobilePitCountColumn={timingMobileShowPitCount}
      showMobileIntervalColumn={timingMobileShowInterval}
      showMobileCurrentLapColumn={timingMobileShowLap}
      showMobileSectorsColumns={
        timingMobileShowS1 || timingMobileShowS2 || timingMobileShowS3
      }
      wideSectors
      dense
      fullWidthTable
      chequeredMs={chequeredMs}
    />
  );

  // 3D map: opt-in, only with a Mapbox token + WebGL2, and only for circuits
  // with baked geometry (each has a georef). Otherwise the 2D map — with all
  // its controls — is shown even when 3D is selected.
  const circuitKeyForMap = session?.circuit_key ?? null;
  const map3dAvailable =
    isMap3dAvailable() &&
    (circuitKeyForMap === null ||
      hasCircuitGeometry(circuitKeyForMap, session?.year));
  const setMapViewMode = useCallback(
    (mode: MapViewMode) => {
      trackEvent("trackmap_view_mode_changed", { mode });
      setSetting("mapViewMode", mode);
    },
    [setSetting],
  );
  const enter2d = useCallback(() => setMapViewMode("2d"), [setMapViewMode]);
  const enter3d = useCallback(() => setMapViewMode("3d"), [setMapViewMode]);
  const enterRing = useCallback(() => setMapViewMode("ring"), [setMapViewMode]);

  const focusedTelemetryPanel =
    focusDriver === null ? null : (
      <div className={isCompactViewport ? "shrink-0 border-t border-panel" : "min-w-0"}>
        <Suspense fallback={<PanelFallback />}>
          <FocusedTelemetry
            layout={mapViewMode === "ring" ? "ring" : isCompactViewport ? "panel" : "widget"}
            expandedRing={countdownMs === null && (!isRaceSession || !commentaryLapLabel || commentaryLapLabel === "—")}
            sessionKey={sessionKey}
            driver={
              drivers.data?.find((d) => d.driver_number === focusDriver) ?? null
            }
            compareDriver={
              drivers.data?.find((d) => d.driver_number === compareDriver) ??
              null
            }
            sessionStartMs={sessionStartMs}
            driverLap={focusDriverLap}
            compareDriverLap={compareDriverLap}
            sharedAllDriverWindow={telemetryEnabled}
            telemetryEnabled={secondaryEnabled}
            onClear={clearFocusSelection}
            onClearCompare={() => setFocusSelection(focusDriver, null)}
          />
        </Suspense>
      </div>
    );

  const trackMap =
    mapViewMode === "ring" ? (
      <TrackRing
        sessionKey={sessionKey}
        drivers={drivers.data ?? []}
        locationData={location.data}
        sessionStartMs={sessionStartMs}
        sessionGmtOffset={session?.gmt_offset ?? "+00:00"}
        focusDriver={focusDriver}
        pulseDrivers={pulseDrivers}
        circuitShortName={session?.circuit_short_name}
        circuitKey={session?.circuit_key ?? null}
        year={session?.year ?? null}
        activeCompounds={mapShowCompoundBadges ? activeCompounds : undefined}
        focusCompound={
          focusDriver === null
            ? null
            : (activeCompounds.get(focusDriver) ?? null)
        }
        laps={laps.data ?? []}
        stints={stints.data ?? []}
        pits={pits.data ?? []}
        neutralised={raceNeutralised}
        positionByDriver={ringPositions}
        battlingDrivers={mapShowBattleRings ? battlingDrivers : undefined}
        showFocusedHud={false}
        focusedTelemetryOverlay={mapShowDriverHud ? focusedTelemetryPanel : undefined}
        sharedAllDriverWindow={telemetryEnabled}
        telemetryEnabled={secondaryEnabled}
        trackFlagState={mapShowSectorFlags ? trackFlagState : null}
        pitLaneStatus={pitLaneStatus}
        showSectorBox={mapShowSectorBox}
        showTrackScreenshot={trackScreenshotPngEnabled}
        weatherOverlay={mapShowWeather ? weatherAtT : null}
        weather={weatherAtT}
        activeTrackVehicles={activeTrackVehicles}
        safetyCarSirenOn={safetyCarSirenOn}
        retiredDrivers={retiredDrivers}
        raceLeader={
          isRaceSession && mapShowRaceLeader ? raceLeaderDriver : null
        }
        fiaStewardsMessage={mapShowFiaStewards ? fiaStewardsBanner : null}
        lightsOutMs={activeStartLightsOutMs}
        onSelectDriver={toggleFocus}
        onOpenSettings={
          isCompactViewport ? undefined : () => openSettingsTab("track")
        }
        lapLabel={isRaceSession ? commentaryLapLabel : null}
        countdownMs={countdownMs}
        intervalRows={ringIntervalRows}
        gapTimeMs={tSlow}
        leaderNumber={isRaceSession ? currentLeaderNumber : null}
        pitRejoinGaps={pitRejoinGaps}
        showPitProjection={mapShowPitRejoin}
        showPitNowWidget={mapShowPitNowWidget}
        onEnter2d={enter2d}
        onEnter3d={map3dAvailable ? enter3d : undefined}
      />
    ) : map3dAvailable && mapViewMode === "3d" ? (
      <TrackMap3D
        sessionKey={sessionKey}
        drivers={drivers.data ?? []}
        locationData={location.data}
        sessionStartMs={sessionStartMs}
        sessionGmtOffset={session?.gmt_offset ?? "+00:00"}
        focusDriver={focusDriver}
        circuitKey={session?.circuit_key ?? null}
        year={session?.year ?? null}
        battlingDrivers={mapShowBattleRings ? battlingDrivers : undefined}
        retiredDrivers={retiredDrivers}
        pulseDrivers={pulseDrivers}
        activeCompounds={mapShowCompoundBadges ? activeCompounds : undefined}
        safetyCarSirenOn={safetyCarSirenOn}
        showFocusedHud={false}
        focusedTelemetryOverlay={!isCompactViewport && mapShowDriverHud ? focusedTelemetryPanel : undefined}
        sharedAllDriverWindow={telemetryEnabled}
        telemetryEnabled={secondaryEnabled}
        trackFlagState={mapShowSectorFlags ? trackFlagState : null}
        pitLaneStatus={pitLaneStatus}
        showTrackControls={mapShowTrackControls}
        focusDriverLap={focusDriverLap}
        pitRejoinGaps={pitRejoinGaps}
        showPitProjection={mapShowPitRejoin}
        showPitNowWidget={mapShowPitNowWidget}
        leaderNumber={isRaceSession ? currentLeaderNumber : null}
        showTrackScreenshot={trackScreenshotPngEnabled}
        weatherOverlay={mapShowWeather ? weatherAtT : null}
        weatherEntries={mapShowWeather ? (weather.data ?? []) : []}
        weather={weatherAtT}
        activeTrackVehicles={activeTrackVehicles}
        raceLeader={
          isRaceSession && mapShowRaceLeader ? raceLeaderDriver : null
        }
        fiaStewardsMessage={mapShowFiaStewards ? fiaStewardsBanner : null}
        lightsOutMs={activeStartLightsOutMs}
        director={director}
        battleGaps={battleGaps}
        initialCameraMode={parseCameraMode(camParam)}
        onCameraModeChange={setCamParam}
        onSelectDriver={toggleFocus}
        onOpenSettings={
          isCompactViewport ? undefined : () => openSettingsTab("track")
        }
        onExit3d={enter2d}
        onEnterRing={enterRing}
      />
    ) : (
      <TrackMap
        sessionKey={sessionKey}
        drivers={drivers.data ?? []}
        locationData={location.data}
        sessionStartMs={sessionStartMs}
        sessionGmtOffset={session?.gmt_offset ?? "+00:00"}
        focusDriver={focusDriver}
        pulseDrivers={pulseDrivers}
        circuitShortName={session?.circuit_short_name}
        circuitKey={session?.circuit_key ?? null}
        year={session?.year ?? null}
        activeCompounds={mapShowCompoundBadges ? activeCompounds : undefined}
        battlingDrivers={mapShowBattleRings ? battlingDrivers : undefined}
        focusDriverLap={focusDriverLap}
        showFocusedHud={false}
        focusedTelemetryOverlay={!isCompactViewport && mapShowDriverHud ? focusedTelemetryPanel : undefined}
        pitRejoinGaps={pitRejoinGaps}
        showPitProjection={mapShowPitRejoin}
        showPitNowWidget={mapShowPitNowWidget}
        leaderNumber={isRaceSession ? currentLeaderNumber : null}
        sharedAllDriverWindow={telemetryEnabled}
        telemetryEnabled={secondaryEnabled}
        trackFlagState={mapShowSectorFlags ? trackFlagState : null}
        pitLaneStatus={pitLaneStatus}
        showSectorBox={mapShowSectorBox}
        showTrackControls={mapShowTrackControls}
        showCompass={mapShowCompass}
        showTrackScreenshot={trackScreenshotPngEnabled}
        weatherOverlay={mapShowWeather ? weatherAtT : null}
        weatherEntries={mapShowWeather ? (weather.data ?? []) : []}
        weather={weatherAtT}
        activeTrackVehicles={activeTrackVehicles}
        safetyCarSirenOn={safetyCarSirenOn}
        retiredDrivers={retiredDrivers}
        raceLeader={
          isRaceSession && mapShowRaceLeader ? raceLeaderDriver : null
        }
        fiaStewardsMessage={mapShowFiaStewards ? fiaStewardsBanner : null}
        lightsOutMs={activeStartLightsOutMs}
        onSelectDriver={toggleFocus}
        onOpenSettings={
          isCompactViewport ? undefined : () => openSettingsTab("track")
        }
        onEnter3d={map3dAvailable ? enter3d : undefined}
        onEnterRing={enterRing}
      />
    );

  // Shared by the mobile and desktop tracker layouts. Coarse time: the fits only
  // change when a lap finishes.
  const tyreDegPanel = (
    <TyreDeg
      drivers={drivers.data ?? []}
      laps={laps.data ?? []}
      stints={stints.data ?? []}
      pits={pits.data ?? []}
      neutralised={raceNeutralised}
      sessionStartMs={sessionStartMs}
      sessionTimeMs={tSlow}
      focusDriver={focusDriver}
      positionByDriver={tyreDegPositions}
      mobileStickyTopRef={isCompactViewport ? mobileTrackerHeaderRef : undefined}
    />
  );

  const trackerSettingsButton = (
    <QuickTrackSettings
      key={activeTrackerTab === "map" ? mapViewMode : "timing"}
      view={
        activeTrackerTab === "map"
          ? map3dAvailable
            ? mapViewMode
            : mapViewMode === "3d"
              ? "2d"
              : mapViewMode
          : "timing"
      }
      mobileTiming={isCompactViewport}
      onOpenSettings={() =>
        openSettingsTab(activeTrackerTab === "map" ? "track" : "timing")
      }
      buttonClass="h-8 md:h-9 shrink-0 w-8 flex items-center justify-center text-muted hover:text-fg transition-colors"
    />
  );

  const eventToastStack = (
    <EventToastStack
      toasts={toasts}
      drivers={drivers.data ?? []}
      onDismiss={dismiss}
      radioAutoplay={settingToastRadioAutoplay}
      soundsEnabled={toastSoundsEnabled}
      maxVisible={notificationMaxVisible}
      layout="overlay"
      mapControls={
        isCompactViewport
          ? undefined
          : mapShowTrackControls &&
              mapViewMode !== "ring" &&
              !(map3dAvailable && mapViewMode === "3d")
            ? "expanded"
            : "single-row"
      }
    />
  );

  // ── View layouts ─────────────────────────────────────────────────────────────

  if (replayUnavailable) {
    return (
      <div className="relative isolate flex min-h-[32rem] flex-1 items-center justify-center overflow-hidden bg-track px-6 pb-6 pt-16">
        <SessionSimulation session={session} />
        <section className="relative w-full max-w-lg border border-panel bg-surface/95 p-6 shadow-2xl backdrop-blur-sm">
          <h1 className="text-lg font-black uppercase tracking-wider text-fg">
            Session data requires OpenF1 access
          </h1>
          {(liveHistory === "incomplete" || liveHistory === "unavailable") && (
            <p role="status" className="mt-3 text-body text-yellow-fg">
              {liveHistory === "incomplete"
                ? "Shared live event history may be incomplete, but replay access is still required to view it."
                : "Shared live event history is unavailable; some earlier events may be missing."}
            </p>
          )}
          <p className="mt-3 text-body text-muted">
            This session's data is currently unavailable.{" "}
            <a
              href="https://openf1.org/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-fg underline underline-offset-2 hover:text-f1red"
            >
              OpenF1
            </a>{" "}
            requires paid access for live timing and may also restrict uncached
            replays while a live session is running.
          </p>
          <p className="mt-2 text-body text-muted">
            Browse the schedule for a cached replay, or try this session again
            after the live action ends.
          </p>
          <div className="mt-4">
            <Link
              to={`/schedule?year=${yearParam ?? DEFAULT_YEAR}`}
              className={buttonClass("secondary")}
            >
              Browse schedule
            </Link>
          </div>
          <div className="mt-6 border border-f1red/40 border-l-4 border-l-f1red bg-f1red/10 p-4">
            <p className="flex items-center gap-2 text-caption font-bold uppercase tracking-eyebrow text-f1red-fg">
              <Coffee width={14} height={14} aria-hidden="true" />
              Support F1 Replay
            </p>
            <p className="mt-2 text-body text-fg">
              Enjoy F1 Replay? Buy me a coffee to help keep the project running
              and bring live data to the app. Every contribution makes a
              difference.
            </p>
            <a
              href="https://buymeacoffee.com/matt_varga"
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClass("primary", "md", "mt-4 w-full sm:w-auto")}
            >
              <Coffee width={14} height={14} aria-hidden="true" />
              Support on Buy Me a Coffee
            </a>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="relative flex flex-col overflow-x-clip pb-[calc(10.75rem+env(safe-area-inset-bottom))] sm:pb-[calc(8.5rem+env(safe-area-inset-bottom))] md:h-full md:min-h-0 md:flex-1 md:overflow-hidden md:pb-0">
      <RadioAudioHost />
      <h1 className="sr-only">
        F1 Replay: Formula 1 race replay with live timing, track map and
        telemetry
      </h1>
      {(liveHistory === "incomplete" || liveHistory === "unavailable") && (
        <p role="status" className="border-b border-yellow-line bg-yellow-tint px-4 py-2 text-body text-yellow-fg">
          {liveHistory === "incomplete"
            ? "Live event history may be incomplete; some events could not be collected."
            : "Live event history is unavailable. Some earlier events may be missing."}
        </p>
      )}
      {welcome.visible &&
        createPortal(
          <div
            className="fixed inset-0 z-modal flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
            onClick={(event) => {
              if (event.target === event.currentTarget) closeWelcome(false);
            }}
          >
            <div
              ref={welcomeDialogRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby={welcomeTitleId}
              aria-describedby={welcomeDescriptionId}
              tabIndex={-1}
              className="max-h-[90dvh] w-full max-w-md overflow-y-auto border border-panel bg-surface shadow-2xl focus:outline-none"
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  closeWelcome(false);
                }
                if (event.key !== "Tab") return;
                const buttons = Array.from(
                  event.currentTarget.querySelectorAll<HTMLButtonElement>(
                    "button:not(:disabled)",
                  ),
                );
                const first = buttons[0];
                const last = buttons[buttons.length - 1];
                if (
                  event.shiftKey &&
                  (document.activeElement === first ||
                    document.activeElement === event.currentTarget)
                ) {
                  event.preventDefault();
                  last?.focus();
                } else if (
                  !event.shiftKey &&
                  (document.activeElement === last ||
                    document.activeElement === event.currentTarget)
                ) {
                  event.preventDefault();
                  first?.focus();
                }
              }}
            >
              <DialogHeader
                eyebrow="Try F1 Replay"
                title={
                  welcomeRaceStart
                    ? "Go straight to lights out"
                    : "See the replay in action"
                }
                titleId={welcomeTitleId}
                closeLabel="Dismiss replay introduction"
                onClose={() => closeWelcome(false)}
              />
              <div className="px-4 py-5 sm:px-5">
                <p id={welcomeDescriptionId} className="text-sm text-muted">
                  Follow every car on the track map. Pause, scrub or pick a
                  driver as you watch.
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={startingWelcomeReplay}
                    onClick={() => {
                      void startWelcomeReplay();
                    }}
                    className={buttonClass(
                      "primary",
                      "md",
                      "gap-2 disabled:opacity-60",
                    )}
                  >
                    <Play aria-hidden="true" className="h-4 w-4" />
                    {startingWelcomeReplay
                      ? "Preparing replay..."
                      : welcomeRaceStart
                        ? "Watch the race start"
                        : "Play replay"}
                  </button>
                  <button
                    type="button"
                    onClick={() => closeWelcome(true)}
                    className="text-xs font-bold text-muted underline underline-offset-4 hover:text-fg"
                  >
                    Take a tour
                  </button>
                </div>
                {welcomeReplayError && (
                  <p role="alert" className="mt-2 text-xs text-f1red">
                    {welcomeReplayError}
                  </p>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
      {isLoadingEventSession && (
        <div
          role="status"
          className="shrink-0 border-b border-panel bg-surface px-4 py-2"
        >
          <div className="text-f1red text-caption font-black uppercase tracking-caps">
            {session ? "Loading replay" : "Finding your session"}
          </div>
          <p className="mt-1 text-xs text-muted">
            Explore available panels while timing and track data arrive.
          </p>
        </div>
      )}
      {failedQueries.length > 0 && (
        <div
          role="alert"
          className="flex shrink-0 items-center justify-between gap-3 border-b border-f1red bg-surface px-4 py-2 text-xs"
        >
          <span>
            Some session data could not be loaded. Available panels remain
            usable.
          </span>
          <button
            type="button"
            className="shrink-0 border border-panel px-3 py-1 font-bold hover:border-f1red"
            onClick={() =>
              failedQueries.forEach((query) => {
                void query.refetch();
              })
            }
          >
            Retry failed requests
          </button>
        </div>
      )}

      {/* Mobile: zero-height sticky anchor keeps toasts in the top-right corner while scrolling */}
      {currentView === "tracker" && isCompactViewport && (
        <div className="sticky top-20 z-40 h-0">
          {!isTourOpen && eventToastStack}
        </div>
      )}

      {/* ── LEADERBOARD VIEW ──────────────────────────────────────────── */}
      {currentView === "leaderboard" && (
        <div
          ref={leaderboardViewRef}
          className="flex flex-col md:flex-1 md:min-h-0 md:overflow-hidden"
        >
          <SessionInfoBar
            laps={laps.data ?? []}
            raceControl={raceControl.data ?? []}
            drivers={drivers.data ?? []}
            sessionTimeMs={t}
            sessionStartMs={sessionStartMs}
            sessionName={sessionName}
            qualiPhase={qualiPhase}
            countdownMs={countdownMs}
            airTemp={weatherAtT?.air_temperature ?? null}
            trackTemp={weatherAtT?.track_temperature ?? null}
            weather={weatherAtT}
            isRaceSession={isRaceSession}
            lightsOutMs={lightsOutMs}
            totalLapCount={totalLapCount}
            onShowEliminations={
              isQualiSession(sessionName) && qualiPhase
                ? () => setIsQualiEliminationsDialogOpen(true)
                : undefined
            }
            onShowResults={
              canShowResultsButton && !sessionResult.isError
                ? openResultsDialog
                : undefined
            }
            onJumpToSessionTime={(sessionTimeMs) => setTimelineT(sessionTimeMs)}
          />

          <div
            data-motion-card
            className="flex flex-col md:flex-1 md:min-h-0 md:overflow-hidden"
          >
            {positions.isError ? (
              <ErrorMessage message="Failed to load timing data" />
            ) : (
              leaderboardTower
            )}
          </div>
        </div>
      )}

      {/* ── DRIVER TRACKER VIEW ───────────────────────────────────────── */}
      {currentView === "tracker" && (
        <div
          ref={trackerViewRef}
          className="flex flex-col md:flex-1 md:min-h-0 md:overflow-hidden"
        >
          {isCompactViewport && (
            <SessionInfoBar {...trackerSessionInfoProps} />
          )}
          <div
            data-motion-card
            className="flex flex-col md:flex-1 md:min-h-0 md:overflow-hidden relative"
          >
            {isCompactViewport ? (
            <div className="flex flex-col w-full">
              {/* Pinned header: tabs and the phone track */}
              <div ref={mobileTrackerHeaderRef} className="sticky top-0 z-20 flex flex-col bg-track/95 backdrop-blur">
                <div
                  data-motion-tab-strip
                  data-tour={TOUR_TARGET.mobileTrackerTabs}
                  className="grid w-full shrink-0 grid-cols-6 border-b border-panel bg-track/90 px-2 pt-0.5"
                >
                  {(
                    [
                      ["timing", "Timing"],
                      ["map", "Track"],
                      ["strategy", "Tyres"],
                      ["deg", "Deg"],
                      ["chart", "Laps"],
                      ["gap", "Gap"],
                    ] as [TrackerTab, string][]
                  ).map(([tab, label]) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => {
                        trackEvent("raceweekend_tracker_tab_changed", {
                          tab,
                          source: "mobile",
                        });
                        setTrackerTab(tab);
                      }}
                      aria-pressed={activeTrackerTab === tab}
                      className={`min-h-11 min-w-0 w-full border-b-2 px-0.5 text-tiny font-bold uppercase leading-tight tracking-wider transition-colors ${
                        activeTrackerTab === tab
                          ? "border-f1red text-fg"
                          : "border-transparent text-muted hover:text-fg"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {activeTrackerTab === "timing" && (
                  <div className="flex min-h-8 shrink-0 items-center border-b border-panel bg-track px-2">
                    {mobileRaceControlTicker}
                    {trackerSettingsButton}
                  </div>
                )}
                {activeTrackerTab === "map" && (
                  <div
                    data-testid="mobile-pinned-track"
                    className="flex h-[min(80vw,40dvh)] min-h-0 flex-col bg-sunken"
                  >
                    {mapRaceControlTicker}
                    <div className="relative min-h-0 flex-1">
                      {drivers.isError ? (
                        <ErrorMessage message="Failed to load driver data" />
                      ) : (
                        <Suspense fallback={<PanelFallback />}>
                          {trackMap}
                        </Suspense>
                      )}
                      {(isLoadingSessionData || location.isPending) && (
                        <span className="absolute top-2 right-2 text-f1red text-caption">
                          Loading…
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Tab content */}
              <div
                data-motion-tab-panel
                data-motion-card
                className="flex flex-col md:flex-1 md:min-h-0 md:overflow-hidden"
              >
                {activeTrackerTab === "timing" && (
                  <>
                    {/* Timing tower */}
                    <div className="flex flex-col md:flex-1 md:min-h-0 md:overflow-hidden">
                      {positions.isError ? (
                        <ErrorMessage message="Failed to load timing data" />
                      ) : (
                        timingTower
                      )}
                    </div>
                  </>
                )}

                {activeTrackerTab === "map" && (
                  <>
                    {mapViewMode !== "ring" &&
                      mapShowDriverHud &&
                      focusedTelemetryPanel}
                    <div className="flex flex-col">
                      {positions.isError ? (
                        <ErrorMessage message="Failed to load timing data" />
                      ) : (
                        timingTower
                      )}
                    </div>
                  </>
                )}

                {activeTrackerTab === "strategy" && (
                  <div
                    data-motion-card
                    className="flex-1 flex flex-col overflow-hidden"
                  >
                    <div className="min-h-0 overflow-y-auto md:flex-1 md:panel-scroll [-webkit-overflow-scrolling:touch]">
                      <Suspense fallback={<PanelFallback />}>
                        <StrategyBar
                          stints={stints.data ?? []}
                          drivers={drivers.data ?? []}
                          laps={laps.data ?? []}
                          pits={pits.data ?? []}
                          sessionTimeMs={tTiming}
                          sessionStartMs={sessionStartMs}
                          currentLap={currentLap}
                          positionByDriver={strategyPositions}
                          focusDriver={focusDriver}
                          onSelectDriver={toggleFocus}
                          mobileStickyTopRef={mobileTrackerHeaderRef}
                        />
                      </Suspense>
                    </div>
                  </div>
                )}

                {activeTrackerTab === "deg" && (
                  <div
                    data-motion-card
                    className="flex-1 flex flex-col overflow-hidden"
                  >
                    <div className="min-h-0 flex-1 flex flex-col">
                      <Suspense fallback={<PanelFallback />}>
                        {tyreDegPanel}
                      </Suspense>
                    </div>
                  </div>
                )}

                {activeTrackerTab === "chart" && (
                  <div
                    data-motion-card
                    className="flex h-[60vh] min-h-[340px] flex-col overflow-hidden"
                  >
                    <Suspense fallback={<PanelFallback />}>
                      <LapChart
                        drivers={drivers.data ?? []}
                        positions={positions.data ?? []}
                        lapStarts={lapMarks}
                        sessionStartMs={sessionStartMs}
                        sessionTimeMs={tTiming}
                        currentLap={currentLap}
                        focusDriver={focusDriver}
                        onSelectDriver={toggleFocus}
                      />
                    </Suspense>
                  </div>
                )}

                {activeTrackerTab === "gap" && (
                  <div
                    data-motion-card
                    className="flex h-[60vh] min-h-[340px] flex-col overflow-hidden"
                  >
                    <Suspense fallback={<PanelFallback />}>
                      <GapChart
                        drivers={drivers.data ?? []}
                        intervals={intervals.data ?? []}
                        lapStarts={lapMarks}
                        currentLap={currentLap}
                        sessionStartMs={sessionStartMs}
                        sessionTimeMs={tTiming}
                        retiredDrivers={retiredDrivers}
                        focusDriver={focusDriver}
                        onSelectDriver={toggleFocus}
                      />
                    </Suspense>
                  </div>
                )}
              </div>
            </div>
            ) : (
            <div
              data-motion-card
              ref={trackerDesktopSplitRef}
              className="flex flex-1 min-h-0 overflow-hidden"
            >
              {/* Left data panel */}
              <div
                data-tour={TOUR_TARGET.dataPanel}
                className="shrink-0 flex flex-col border-r border-panel overflow-hidden"
                style={{ width: `${trackerDesktopPanelWidth}px` }}
              >
                {/* Sub-tabs */}
                <div
                  data-motion-tab-strip
                  className="flex h-9 shrink-0 border-b border-panel"
                >
                  {(
                    [
                      ["timing", "Timing"],
                      ["strategy", "Tyre Strategy"],
                      ["deg", "Tyre Deg"],
                      ["chart", "Laps"],
                      ["gap", "Gap"],
                    ] as [TrackerTab, string][]
                  ).map(([tab, label]) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => {
                        trackEvent("raceweekend_tracker_tab_changed", {
                          tab,
                          source: "desktop",
                        });
                        setTrackerTab(tab);
                      }}
                      aria-pressed={activeTrackerTab === tab}
                      className={`flex-1 px-2 text-caption font-bold uppercase tracking-wider transition-colors ${
                        activeTrackerTab === tab
                          ? "text-fg border-b-2 border-f1red bg-surface"
                          : "text-muted hover:text-fg bg-track"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                  {trackerSettingsButton}
                </div>

                {/* Panel content */}
                <div
                  data-motion-tab-panel
                  className="flex-1 min-h-0 flex flex-col overflow-hidden"
                >
                  {activeTrackerTab === "timing" &&
                    (positions.isError ? (
                      <ErrorMessage message="Failed to load timing data" />
                    ) : (
                      timingTower
                    ))}
                  {activeTrackerTab === "strategy" && (
                    <div
                      className="flex-1 flex flex-col overflow-hidden"
                    >
                      <div className="min-h-0 overflow-y-auto md:flex-1 md:panel-scroll [-webkit-overflow-scrolling:touch]">
                        <Suspense fallback={<PanelFallback />}>
                          <StrategyBar
                            stints={stints.data ?? []}
                            drivers={drivers.data ?? []}
                            laps={laps.data ?? []}
                            pits={pits.data ?? []}
                            sessionTimeMs={tTiming}
                            sessionStartMs={sessionStartMs}
                            currentLap={currentLap}
                            positionByDriver={strategyPositions}
                            focusDriver={focusDriver}
                            onSelectDriver={toggleFocus}
                          />
                        </Suspense>
                      </div>
                    </div>
                  )}
                  {activeTrackerTab === "deg" && (
                    <div
                      className="flex-1 flex flex-col overflow-hidden"
                    >
                      <div className="min-h-0 flex-1 flex flex-col">
                        <Suspense fallback={<PanelFallback />}>
                          {tyreDegPanel}
                        </Suspense>
                      </div>
                    </div>
                  )}
                  {activeTrackerTab === "chart" && (
                    <div
                      className="flex-1 flex flex-col overflow-hidden"
                    >
                      <div className="min-h-0 flex-1 flex flex-col">
                        <Suspense fallback={<PanelFallback />}>
                          <LapChart
                            drivers={drivers.data ?? []}
                            positions={positions.data ?? []}
                            lapStarts={lapMarks}
                            sessionStartMs={sessionStartMs}
                            sessionTimeMs={tTiming}
                            currentLap={currentLap}
                            focusDriver={focusDriver}
                            onSelectDriver={toggleFocus}
                          />
                        </Suspense>
                      </div>
                    </div>
                  )}
                  {activeTrackerTab === "gap" && (
                    <div
                      className="flex-1 flex flex-col overflow-hidden"
                    >
                      <div className="min-h-0 flex-1 flex flex-col">
                        <Suspense fallback={<PanelFallback />}>
                          <GapChart
                            drivers={drivers.data ?? []}
                            intervals={intervals.data ?? []}
                            lapStarts={lapMarks}
                            currentLap={currentLap}
                            sessionStartMs={sessionStartMs}
                            sessionTimeMs={tTiming}
                            retiredDrivers={retiredDrivers}
                            focusDriver={focusDriver}
                            onSelectDriver={toggleFocus}
                          />
                        </Suspense>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <ResizeHandle
                onMouseDown={trackerDesktopResizeHandleProps.onMouseDown}
                onTouchStart={trackerDesktopResizeHandleProps.onTouchStart}
                onDoubleClick={trackerDesktopResizeHandleProps.onDoubleClick}
                orientation="vertical"
                className="border-r border-panel/60 bg-track/80 hover:bg-panel active:bg-f1red"
              />

              {/* Track map — fills remaining width */}
              <div
                data-motion-card
                data-tour={TOUR_TARGET.trackMap}
                className="flex-1 min-w-0 bg-sunken flex flex-col"
              >
                {mapRaceControlTicker}
                <div className="relative flex-1 min-h-0">
                  {!isTourOpen && eventToastStack}
                  {drivers.isError ? (
                    <ErrorMessage message="Failed to load driver data" />
                  ) : (
                    <Suspense fallback={<PanelFallback />}>
                      {trackMap}
                    </Suspense>
                  )}
                  {(isLoadingSessionData || location.isPending) && (
                    <span className="absolute top-2 right-2 text-f1red text-caption">
                      Loading…
                    </span>
                  )}
                </div>
              </div>
            </div>
            )}
          </div>
        </div>
      )}

      {/* ── COMMENTARY VIEW ───────────────────────────────────────────── */}
      {currentView === "commentary" && (
        <div
          ref={commentaryViewRef}
          className="flex flex-col md:flex-1 md:min-h-0 md:overflow-hidden"
        >
          {/* Sub-tabs */}
          <div
            data-motion-card
            data-motion-tab-strip
            className="grid grid-cols-7 w-full border-b border-panel shrink-0 bg-track sm:flex sm:overflow-x-auto"
          >
            {commentaryTabs.map(
              ([tab, label, shortLabel, count, metaLabel]) => (
                <button
                  key={tab}
                  onClick={() => {
                    trackEvent("raceweekend_commentary_tab_changed", { tab });
                    setCommentaryTab(tab);
                  }}
                  className={`w-full px-1.5 py-2 text-caption font-bold uppercase tracking-wider transition-colors border-b-2 sm:shrink-0 sm:w-auto sm:px-4 sm:text-small ${
                    activeCommentaryTab === tab
                      ? "text-fg border-f1red -mb-px"
                      : "text-muted border-transparent hover:text-fg"
                  }`}
                >
                  <span className="block sm:hidden">{shortLabel}</span>
                  <span className="hidden sm:block">{label}</span>
                  <span
                    className={`mt-1 block font-mono text-tiny leading-none tabular-nums ${
                      activeCommentaryTab === tab
                        ? "text-fg/70"
                        : "text-muted/80"
                    }`}
                  >
                    <span className="sm:hidden">{count}</span>
                    <span className="hidden sm:inline">
                      {count} {metaLabel}
                    </span>
                  </span>
                </button>
              ),
            )}
          </div>

          {/* Live lap status */}
          <div
            data-motion-tab-panel
            data-motion-card
            className="shrink-0 border-b border-panel bg-surface/70 px-3 py-1.5"
          >
            <div className="flex items-center gap-3">
              <span className="text-caption font-black uppercase tracking-caps text-muted">
                <span className="text-fg tabular-nums">
                  {commentaryStatusLabel}
                </span>
              </span>
              {activeCommentaryTab !== "weather" && (
                <button
                  type="button"
                  onClick={() =>
                    setCommentaryTimeMode(
                      (() => {
                        const nextValue =
                          commentaryTimeMode === "all" ? "elapsed" : "all";
                        trackEvent("raceweekend_commentary_time_mode_changed", {
                          mode: nextValue,
                        });
                        return nextValue;
                      })(),
                    )
                  }
                  className={`h-5 px-2 text-tiny font-black uppercase tracking-widest border transition-colors ${
                    commentaryTimeMode === "all"
                      ? "border-f1red bg-f1red text-white"
                      : "border-panel bg-track text-muted hover:text-fg"
                  }`}
                  title={
                    commentaryTimeMode === "all"
                      ? "Showing all commentary items"
                      : "Showing elapsed commentary items"
                  }
                >
                  {commentaryTimeMode === "all" ? "All" : "Elapsed"}
                </button>
              )}
            </div>
          </div>

          {/* Content */}
          <div
            data-motion-tab-panel
            data-motion-card
            className="flex flex-col md:flex-1 md:min-h-0 md:overflow-hidden"
          >
            <Suspense fallback={<PanelFallback />}>
              <CommentaryPanels
                commentaryTab={activeCommentaryTab}
                raceControlError={raceControl.isError}
                teamRadioError={teamRadio.isError}
                pitsError={pits.isError}
                overtakesError={overtakes.isError}
                weatherError={weather.isError}
                raceControlEntries={raceControl.data ?? []}
                teamRadioEntries={teamRadio.data ?? []}
                pitEntries={pits.data ?? []}
                pitBattles={feedPitBattles}
                stints={stints.data ?? []}
                overtakeEntries={overtakes.data ?? []}
                weatherEntries={weather.data ?? []}
                drivers={drivers.data ?? []}
                laps={laps.data ?? []}
                positions={positions.data ?? []}
                incidentWindows={incidentWindows}
                sessionKey={sessionKey}
                sessionYear={session?.year ?? null}
                sessionType={session?.session_type}
                sessionName={session?.session_name}
                sessionTimeMs={t}
                sessionStartMs={sessionStartMs}
                raceStartMs={isRaceSession ? lightsOutMs : null}
                toastEvents={toastEvents}
                showAllItems={commentaryTimeMode === "all"}
                onPlayWindow={(startMs, endMs) => {
                  trackEvent("raceweekend_commentary_play_window", {
                    start_ms: Math.round(startMs),
                    end_ms: Math.round(endMs),
                  });
                  setTimelineT(startMs);
                  setIncidentReplayEndMs(endMs);
                  setTimelinePlaying(true);
                }}
              />
            </Suspense>
          </div>
        </div>
      )}

      {/* Catch-up summary — appears over the whole layout after a big scrub-forward */}
      {catchupSummaryEnabled && catchupSummary !== null && (
        <CatchupSummary
          summary={catchupSummary}
          drivers={drivers.data ?? []}
          onDismiss={dismissCatchup}
          onJumpToSessionTime={setTimelineT}
        />
      )}

      {canShowResultsButton && sessionResult.isError && (
        <div className="shrink-0 border-t border-panel">
          <ErrorMessage message="Failed to load final classification" compact />
        </div>
      )}

      {sessionStartMs > 0 &&
        isQualiSession(sessionName) &&
        qualiPhase &&
        isQualiEliminationsDialogOpen && (
          <QualifyingBanner
            phase={qualiPhase}
            drivers={drivers.data ?? []}
            positions={positions.data ?? []}
            sessionTimeMs={t}
            sessionStartMs={sessionStartMs}
            countdownMs={countdownMs}
            openByDefault
            dialogOnly
            onClose={() => setIsQualiEliminationsDialogOpen(false)}
          />
        )}

      {canShowResultsButton &&
        !sessionResult.isError &&
        isResultsDialogOpen && (
          <FinalClassificationDialog
            results={sessionResult.data ?? []}
            drivers={drivers.data ?? []}
            sessionName={session?.session_name}
            year={session?.year}
            sessionKey={sessionKey ?? undefined}
            meta={
              session
                ? `${session.circuit_short_name} · ${session.year}`
                : undefined
            }
            status={sessionResult.isLoading ? "loading" : "ready"}
            onClose={closeResultsDialog}
          />
        )}

      <PlaybackBar
        durationMs={playbackDurationMs}
        trackStatusSegments={trackStatusSegments}
        lapStarts={lapMarks}
        pitTimes={pitMarks}
        flagTimes={flagMarks}
        safetyCarTimes={safetyCarMarks}
        overtakeTimes={overtakeMarks}
        radioTimes={radioMarks}
        raceControlMarkers={raceControlMarkers}
        markerSummary={markerSummary}
        canReplayCurrentIncident={currentReplayIncident !== undefined}
        onReplayCurrentIncident={replayCurrentIncident}
        canReplayNextIncident={
          nextReplayIncident !== undefined || firstReplayIncident !== undefined
        }
        onReplayNextIncident={replayNextIncident}
        incidentReplayHint={incidentReplayHint}
        countdownMs={countdownMs}
        qualiPhase={qualiPhase}
        q1StartMs={qualiPhaseStartTimes.q1StartMs}
        q2StartMs={qualiPhaseStartTimes.q2StartMs}
        q3StartMs={qualiPhaseStartTimes.q3StartMs}
        raceStartMs={isRaceSession ? lightsOutMs : null}
        restartMs={isRaceSession ? restartLightsOutMs : undefined}
        chequeredMs={isRaceSession ? chequeredMs : null}
        onSeek={prefetchPlaybackWindows}
        showSpeedControls={showPlaybackSpeedControls}
        showEventChips={showPlaybackEventChips}
        forceExpanded={isTourOpen}
      />

      {isTourOpen && isTourReady && (
        <Suspense fallback={null}>
          <AppTour
            context={{
              isCompact: isCompactViewport,
              isRace: isRaceSession,
              has3d: map3dAvailable,
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
