import {
  memo,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  FastForward,
  Pause,
  Play,
  Rewind,
  SkipBack,
  SkipForward,
} from "lucide-react";
import { useTimeline } from "@/timeline/clock";
import { useCoarseTime } from "@/hooks/useCoarseTime";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { TOUR_TARGET } from "@/components/AppTour/targets";
import { SCRUBBER_THUMB_PX, SPEEDS } from "@/constants";
import { nextAfter, prevBefore } from "@/timeline/events";
import { startLightsWindow } from "@/timeline/startLights";
import type {
  RaceControlMarker,
  MarkerSummary,
  PlaybackTrackStatus,
  TrackStatusSegment,
} from "@/timeline/raceControl";
import { flagAccentStyleFor } from "@/components/RaceControl/flagConfig";
import { trackEvent } from "@/lib/analytics";
import {
  animateMotion,
  motionEnabled,
  pressMotion,
  tabSwapMotion,
} from "@/lib/motion";

interface Props {
  durationMs: number;
  lapStarts?: number[];
  pitTimes?: number[];
  flagTimes?: number[];
  safetyCarTimes?: number[];
  overtakeTimes?: number[];
  radioTimes?: number[];
  raceControlMarkers?: RaceControlMarker[];
  trackStatusSegments?: readonly TrackStatusSegment[];
  markerSummary?: MarkerSummary | null;
  canReplayCurrentIncident?: boolean;
  onReplayCurrentIncident?: () => void;
  canReplayNextIncident?: boolean;
  onReplayNextIncident?: () => void;
  incidentReplayHint?: string | null;
  /** Show a countdown badge (timed sessions: practice / qualifying) */
  countdownMs?: number | null;
  /** Active qualifying phase label e.g. "Q1" — shown alongside the countdown */
  qualiPhase?: string | null;
  /** Session-relative start times for qualifying phases (markers + jumps). */
  q1StartMs?: number | null;
  q2StartMs?: number | null;
  q3StartMs?: number | null;
  /** Session-relative lights-out time (races/sprints); shows a race-start marker. */
  raceStartMs?: number | null;
  /** Session-relative lights out of standing restarts (after a red flag). */
  restartMs?: readonly number[];
  /** Session-relative chequered-flag time (races/sprints); shows a finish marker. */
  chequeredMs?: number | null;
  /** Starts loading the target's session-aligned replay windows before seeking. */
  onSeek?: (targetMs: number) => void;
  mobileInline?: boolean;
  showSpeedControls?: boolean;
  showEventChips?: boolean;
  forceExpanded?: boolean;
}

const NO_RESTARTS: readonly number[] = [];
const NO_TRACK_STATUS: readonly TrackStatusSegment[] = [];

const TRACK_STATUS_STYLE: Record<
  PlaybackTrackStatus,
  { label: string; className: string }
> = {
  GREEN: { label: "Green flag", className: "bg-green/70" },
  YELLOW: { label: "Yellow flag", className: "bg-yellow" },
  DOUBLE_YELLOW: { label: "Double yellow flag", className: "bg-yellow" },
  RED: { label: "Red flag", className: "bg-f1red" },
  SAFETY_CAR: { label: "Safety car", className: "bg-orange" },
  VIRTUAL_SC: { label: "Virtual safety car", className: "bg-yellow/70" },
};

function fmtTime(ms: number) {
  if (ms < 0) ms = 0;
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0
    ? `${h}:${pad(m % 60)}:${pad(s % 60)}`
    : `${pad(m)}:${pad(s % 60)}`;
}

function parseSeekTimeInput(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed) * 1000;
  }

  const parts = trimmed.split(":");
  if (parts.length < 2 || parts.length > 3) return null;
  if (parts.some((part) => !/^\d+$/.test(part))) return null;

  const nums = parts.map((part) => Number(part));
  if (nums.some((num) => !Number.isFinite(num))) return null;

  const [a, b, c] = nums;
  if (parts.length === 2) {
    if (b >= 60) return null;
    return (a * 60 + b) * 1000;
  }
  if (b >= 60 || (c ?? 0) >= 60) return null;
  return (a * 3600 + b * 60 + (c ?? 0)) * 1000;
}

function markerTooltip(label: string, ms: number) {
  return `${label} at ${fmtTime(ms)}`;
}

// Same #111/#fff checker as the track map's chequered flag badge.
const CHEQUERED_SWATCH_STYLE: CSSProperties = {
  backgroundColor: "#fff",
  backgroundImage:
    "conic-gradient(#111 25%, transparent 0 50%, #111 0 75%, transparent 0)",
  backgroundSize: "4px 4px",
};

const JUMP_BTN =
  "flex h-8 w-5 items-center justify-center text-xs bg-panel text-muted transition-colors shrink-0 hover:text-fg hover:bg-track sm:w-7 disabled:opacity-30 disabled:hover:bg-panel disabled:hover:text-muted";
const CHIP_STRETCH =
  "h-7 shrink-0 px-3 flex items-center justify-center text-caption font-black uppercase tracking-widest bg-panel text-muted hover:text-fg hover:bg-track transition-colors sm:flex-none sm:px-3 disabled:opacity-30 disabled:hover:bg-panel disabled:hover:text-muted";

const SpeedButtons = memo(function SpeedButtons({
  className,
}: {
  className?: string;
}) {
  const speed = useTimeline((s) => s.speed);
  const setSpeed = useTimeline((s) => s.setSpeed);
  const buttonsRef = useRef<HTMLDivElement | null>(null);
  const prevSpeedRef = useRef(speed);

  useEffect(() => {
    if (prevSpeedRef.current === speed) return;
    prevSpeedRef.current = speed;
    if (!motionEnabled()) return;
    const activeButton = buttonsRef.current?.querySelector(
      '[aria-pressed="true"]',
    );
    const animation = animateMotion(
      activeButton,
      tabSwapMotion({
        scale: [1, 1.08, 1],
        translateY: [0, -1, 0],
        duration: 240,
      }),
    );
    return () => {
      animation?.revert();
    };
  }, [speed]);

  return (
    <div ref={buttonsRef} className={className}>
      {SPEEDS.map((s) => (
        <button
          key={s}
          onClick={(e) => {
            animateMotion(e.currentTarget, pressMotion());
            setSpeed(s);
            trackEvent("playback_speed_changed", { speed: s });
          }}
          aria-pressed={speed === s}
          aria-label={`${s}× speed`}
          className={`text-caption font-black uppercase tracking-widest transition-colors ${
            speed === s
              ? "bg-f1red text-white"
              : "bg-panel text-muted hover:text-fg hover:bg-track"
          }`}
        >
          {s}×
        </button>
      ))}
    </div>
  );
});

export function PlaybackBar({
  durationMs,
  lapStarts = [],
  pitTimes = [],
  flagTimes = [],
  safetyCarTimes = [],
  overtakeTimes = [],
  radioTimes = [],
  raceControlMarkers = [],
  trackStatusSegments = NO_TRACK_STATUS,
  markerSummary = null,
  canReplayCurrentIncident = false,
  onReplayCurrentIncident,
  canReplayNextIncident = false,
  onReplayNextIncident,
  incidentReplayHint = null,
  countdownMs = null,
  qualiPhase = null,
  q1StartMs = null,
  q2StartMs = null,
  q3StartMs = null,
  raceStartMs = null,
  restartMs = NO_RESTARTS,
  chequeredMs = null,
  onSeek,
  mobileInline = false,
  showSpeedControls = true,
  showEventChips = true,
  forceExpanded = false,
}: Props) {
  // Subscribe to t at ~30 fps — smooth enough for a scrubber without forcing
  // a full re-render on every 60-fps RAF tick.
  const t = useCoarseTime(33);
  const playing = useTimeline((s) => s.playing);
  const toggle = useTimeline((s) => s.toggle);
  const setT = useTimeline((s) => s.setT);
  const setPlaying = useTimeline((s) => s.setPlaying);
  const [showMarkers, setShowMarkers] = useState(true);
  const [mobileCollapsed, setMobileCollapsed] = useState(false);
  const controlsId = useId();
  const [timeInput, setTimeInput] = useState(() => fmtTime(t));
  const [isEditingTime, setIsEditingTime] = useState(false);
  const playPauseButtonRef = useRef<HTMLButtonElement | null>(null);
  const isMobileNavViewport = useMediaQuery("(max-width: 767px)");
  const collapsed = isMobileNavViewport && mobileCollapsed && !forceExpanded;
  const hasClampedRef = useRef(false);
  const skipTimeCommitOnBlurRef = useRef(false);
  const tooltipBaseClass =
    "pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 w-max max-w-[180px] -translate-x-1/2 whitespace-normal break-words text-center rounded-sm border border-panel bg-sunken px-2 py-1 text-caption font-black uppercase tracking-wider text-fg shadow-[0_8px_20px_rgba(0,0,0,0.45)] light:shadow-[0_8px_20px_rgba(15,23,42,0.18)]";
  const markerTooltipClass = `${tooltipBaseClass} opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100`;
  // Fraction along the scrubber under the mouse, for the hover time readout.
  const [hoverPct, setHoverPct] = useState<number | null>(null);
  const prevPlayingRef = useRef(playing);
  const playheadMs = Math.max(0, Math.min(t, durationMs));
  const hasTrackStatus = durationMs > 0 && trackStatusSegments.length > 0;
  const statusAt = (ms: number) =>
    trackStatusSegments.find((segment) => ms >= segment.startMs && ms < segment.endMs)?.status ??
    (ms === durationMs ? trackStatusSegments.at(-1)?.status : undefined);
  const currentStatus = statusAt(playheadMs);
  const hoverStatus = hoverPct === null ? undefined : statusAt(hoverPct * durationMs);

  useEffect(() => {
    if (!isEditingTime) {
      setTimeInput(fmtTime(t));
    }
  }, [isEditingTime, t]);

  // Clamp playhead to duration end and stop playback when reached.
  useEffect(() => {
    if (durationMs <= 0) {
      hasClampedRef.current = false;
      return;
    }
    if (t >= durationMs && !hasClampedRef.current) {
      hasClampedRef.current = true;
      if (t !== durationMs) setT(durationMs);
      if (playing) setPlaying(false);
    } else if (t < durationMs) {
      hasClampedRef.current = false;
    }
  }, [durationMs, t, playing, setT, setPlaying]);

  useEffect(() => {
    if (prevPlayingRef.current === playing) return;
    prevPlayingRef.current = playing;
    if (!motionEnabled()) return;
    const animation = animateMotion(
      playPauseButtonRef.current,
      tabSwapMotion({
        scale: [1, 1.12, 1],
        translateY: [0, -2, 0],
        duration: 280,
      }),
    );
    return () => {
      animation?.revert();
    };
  }, [playing]);

  const clamp = useCallback(
    (v: number) => Math.max(0, durationMs > 0 ? Math.min(v, durationMs) : v),
    [durationMs],
  );

  const jump = useCallback(
    (target: number | null) => {
      if (target !== null) {
        const targetMs = clamp(target);
        onSeek?.(targetMs);
        setT(targetMs);
      }
    },
    [clamp, onSeek, setT],
  );

  const commitTimeInput = useCallback(() => {
    const parsedMs = parseSeekTimeInput(timeInput);
    if (parsedMs === null) {
      setTimeInput(fmtTime(t));
      return;
    }
    const targetMs = clamp(parsedMs);
    trackEvent("playback_time_jump", {
      from_ms: Math.round(t),
      target_ms: Math.round(targetMs),
      raw_input: timeInput,
    });
    onSeek?.(targetMs);
    setT(targetMs);
    setTimeInput(fmtTime(targetMs));
  }, [clamp, onSeek, setT, t, timeInput]);

  const trackJump = useCallback(
    (action: string, target: number | null) => {
      if (target === null) return;
      trackEvent("playback_jump", {
        action,
        current_ms: Math.round(t),
        target_ms: Math.round(target),
      });
      jump(target);
    },
    [jump, t],
  );

  const onScrubberHover = (e: MouseEvent<HTMLDivElement>) => {
    // Markers show their own tooltip.
    if (durationMs <= 0 || (e.target as HTMLElement).closest("button")) {
      setHoverPct(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const travel = rect.width - SCRUBBER_THUMB_PX;
    if (travel <= 0) return;
    const pct = (e.clientX - rect.left - SCRUBBER_THUMB_PX / 2) / travel;
    setHoverPct(Math.min(1, Math.max(0, pct)));
  };

  // Race start / chequered flag / qualifying parts. Shown on every viewport,
  // but hidden together with race-control markers by the marker toggle.
  const renderLandmark = ({
    ms,
    label,
    ariaLabel,
    swatchClassName = "",
    swatchStyle,
    badgeText,
    targetMs,
  }: {
    ms: number;
    label: string;
    ariaLabel: string;
    swatchClassName?: string;
    swatchStyle?: CSSProperties;
    /** Short text shown in a pill instead of the plain bar swatch. */
    badgeText?: string;
    targetMs: number;
  }) => {
    if (!showMarkers || durationMs <= 0 || ms < 0 || ms > durationMs)
      return null;
    const tooltip = markerTooltip(label, ms);
    return (
      <button
        key={`${label}-${ms}`}
        type="button"
        title={tooltip}
        aria-label={ariaLabel}
        onClick={() => {
          trackEvent("playback_marker_jump", {
            marker_type: label,
            target_ms: Math.round(targetMs),
          });
          jump(targetMs);
        }}
        className="group absolute top-1/2 h-5 w-5 rounded-full pointer-events-auto"
        style={{
          left: `${(ms / durationMs) * 100}%`,
          transform: "translate(-50%, -50%)",
        }}
      >
        {badgeText ? (
          <span
            className={`absolute left-1/2 top-1/2 flex h-4 -translate-x-1/2 -translate-y-1/2 items-center rounded-sm px-0.5 text-micro font-black leading-none ${swatchClassName} opacity-90 ring-1 ring-black/35 transition-opacity group-hover:opacity-100`}
            style={swatchStyle}
          >
            {badgeText}
          </span>
        ) : (
          <span
            className={`absolute left-1/2 top-1/2 h-4 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-sm ${swatchClassName} opacity-90 ring-1 ring-black/35 transition-opacity group-hover:opacity-100`}
            style={swatchStyle}
          />
        )}
        <span className={markerTooltipClass}>{tooltip}</span>
      </button>
    );
  };

  const qualiStarts = [
    { phase: "Q1", ms: q1StartMs },
    { phase: "Q2", ms: q2StartMs },
    { phase: "Q3", ms: q3StartMs },
  ];
  const hasMarkers =
    raceControlMarkers.length > 0 ||
    raceStartMs !== null ||
    restartMs.length > 0 ||
    chequeredMs !== null ||
    qualiStarts.some(({ ms }) => ms !== null);

  const prevLap = prevBefore(lapStarts, t);
  const nextLap = nextAfter(lapStarts, t);
  const nextPit = nextAfter(pitTimes, t);
  const nextFlag = nextAfter(flagTimes, t);
  const nextSafetyCar = nextAfter(safetyCarTimes, t);
  const nextPass = nextAfter(overtakeTimes, t);
  const nextRadio = nextAfter(radioTimes, t);
  const hasReplayCurrentAction =
    canReplayCurrentIncident && onReplayCurrentIncident !== undefined;
  const hasReplayNextAction =
    canReplayNextIncident && onReplayNextIncident !== undefined;

  const playbackBar = (
    <div
      data-tour={TOUR_TARGET.playback}
      className={`flex flex-col ${
        collapsed ? "h-10 w-12" : "gap-1.5 py-2 sm:gap-2 sm:py-2.5"
      } ${
        mobileInline
          ? "relative border-t border-panel bg-track"
          : `fixed ${collapsed ? "right-2" : "inset-x-2"} z-20 rounded-sm border border-panel bg-surface/95 shadow-2xl backdrop-blur-xl md:static md:inset-auto md:z-auto md:rounded-none md:border-x-0 md:border-b-0 md:border-t md:bg-track md:shadow-none md:backdrop-blur-none`
      }`}
      style={
        mobileInline
          ? {
              paddingLeft: "max(0.75rem, env(safe-area-inset-left))",
              paddingRight: "max(0.75rem, env(safe-area-inset-right))",
            }
          : {
              paddingLeft: "max(0.75rem, env(safe-area-inset-left))",
              paddingRight: "max(0.75rem, env(safe-area-inset-right))",
              bottom: "calc(56px + env(safe-area-inset-bottom))",
            }
      }
    >
      {isMobileNavViewport && !forceExpanded && (
        <button
          type="button"
          onClick={() => setMobileCollapsed((value) => !value)}
          aria-label={collapsed ? "Show playback controls" : "Hide playback controls"}
          aria-expanded={!collapsed}
          aria-controls={controlsId}
          title={collapsed ? "Show playback controls" : "Hide playback controls"}
          className="absolute right-2 top-1 flex h-8 w-8 items-center justify-center bg-panel text-muted transition-colors hover:bg-track hover:text-fg"
        >
          {collapsed ? <ChevronUp size={18} aria-hidden="true" /> : <ChevronDown size={18} aria-hidden="true" />}
        </button>
      )}
      <div id={controlsId} hidden={collapsed} className={collapsed ? "hidden" : "flex flex-col gap-1.5 sm:gap-2"}>
      {/* ── Transport + scrubber row ─────────────────────────────── */}
      {/* Below sm the scrubber wraps onto its own full-width line so the
          timeline markers have room to be seen. */}
      <div className={`flex flex-wrap items-center gap-1.5 w-full sm:flex-nowrap sm:gap-2 ${isMobileNavViewport && !forceExpanded ? "pr-10" : ""}`}>
        {/* Start */}
        <button
          onClick={(e) => {
            animateMotion(e.currentTarget, pressMotion());
            trackJump("to_start", 0);
          }}
          disabled={t <= 0}
          className={JUMP_BTN}
          aria-label="Jump to start"
          title="Jump to start"
        >
          <SkipBack size={14} strokeWidth={2.2} aria-hidden="true" />
        </button>

        {/* Prev lap */}
        <button
          onClick={(e) => {
            animateMotion(e.currentTarget, pressMotion());
            trackJump("previous_lap", prevLap);
          }}
          disabled={prevLap === null}
          className={JUMP_BTN}
          aria-label="Lap start"
          title="Lap start ([)"
        >
          <Rewind size={14} strokeWidth={2.2} aria-hidden="true" />
        </button>

        {/* Play / pause */}
        <button
          ref={playPauseButtonRef}
          onClick={(e) => {
            animateMotion(e.currentTarget, pressMotion());
            trackEvent("playback_toggle", {
              action: playing ? "pause" : "play",
              current_ms: Math.round(t),
            });
            toggle();
          }}
          className="w-8 h-8 bg-f1red text-white font-bold flex items-center justify-center hover:bg-f1red-hover transition-colors shrink-0"
          aria-label={playing ? "Pause" : "Play"}
          title="Play / pause (Space)"
        >
          {playing ? (
            <Pause size={14} strokeWidth={2.4} aria-hidden="true" />
          ) : (
            <Play size={14} strokeWidth={2.4} aria-hidden="true" />
          )}
        </button>

        {/* Next lap */}
        <button
          onClick={(e) => {
            animateMotion(e.currentTarget, pressMotion());
            trackJump("next_lap", nextLap);
          }}
          disabled={nextLap === null}
          className={JUMP_BTN}
          aria-label="Next lap"
          title="Next lap (])"
        >
          <FastForward size={14} strokeWidth={2.2} aria-hidden="true" />
        </button>

        {/* End */}
        <button
          onClick={(e) => {
            animateMotion(e.currentTarget, pressMotion());
            trackJump("to_end", durationMs);
          }}
          disabled={durationMs <= 0 || t >= durationMs}
          className={JUMP_BTN}
          aria-label="Jump to end"
          title="Jump to end"
        >
          <SkipForward size={14} strokeWidth={2.2} aria-hidden="true" />
        </button>

        {/* Current time */}
        <input
          type="text"
          value={timeInput}
          onFocus={(e) => {
            setIsEditingTime(true);
            e.currentTarget.select();
          }}
          onBlur={() => {
            setIsEditingTime(false);
            if (skipTimeCommitOnBlurRef.current) {
              skipTimeCommitOnBlurRef.current = false;
              setTimeInput(fmtTime(t));
              return;
            }
            commitTimeInput();
          }}
          onChange={(e) => setTimeInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.currentTarget.blur();
            } else if (e.key === "Escape") {
              skipTimeCommitOnBlurRef.current = true;
              e.currentTarget.blur();
            }
          }}
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          aria-label="Playback time"
          title="Type MM:SS or HH:MM:SS and press Enter"
          className="h-7 w-0 min-w-0 max-w-16 flex-1 border border-panel bg-panel px-1 text-right font-mono text-xs tabular-nums text-muted transition-colors focus:border-f1red focus:text-fg focus:outline-none sm:w-16 sm:flex-none"
        />

        {/* Scrubber */}
        <div
          className={`relative order-first w-full flex shrink-0 items-center sm:order-none sm:w-auto sm:flex-1 sm:shrink ${hasTrackStatus ? "h-8" : "h-4"}`}
          onMouseMove={onScrubberHover}
          onMouseLeave={() => setHoverPct(null)}
        >
          <input
            type="range"
            min={0}
            max={durationMs}
            value={playheadMs}
            onChange={(e) => jump(Number(e.target.value))}
            className={hasTrackStatus ? "playback-status-range relative z-10 h-8 w-full cursor-pointer" : "w-full h-1 cursor-pointer"}
            style={{ touchAction: "none" }}
            aria-label="Seek"
            aria-valuetext={currentStatus ? `${fmtTime(playheadMs)} — ${TRACK_STATUS_STYLE[currentStatus].label}` : undefined}
          />
          {hasTrackStatus && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0"
              style={{ left: SCRUBBER_THUMB_PX / 2, right: SCRUBBER_THUMB_PX / 2 }}
            >
              <div className="absolute inset-x-0 top-3 h-3 overflow-hidden rounded-sm bg-panel">
                {trackStatusSegments.map((segment) => {
                  const endMs = Math.min(segment.endMs, durationMs);
                  if (endMs <= segment.startMs) return null;
                  return (
                    <span
                      key={segment.startMs}
                      data-testid="track-status-segment"
                      data-status={segment.status}
                      className={`absolute inset-y-0 border-r border-track ${TRACK_STATUS_STYLE[segment.status].className}`}
                      style={{
                        left: `${(segment.startMs / durationMs) * 100}%`,
                        width: `${((endMs - segment.startMs) / durationMs) * 100}%`,
                      }}
                    />
                  );
                })}
              </div>
              <span
                className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-f1red"
                style={{ left: `${(playheadMs / durationMs) * 100}%` }}
              >
                <span className="absolute left-1/2 top-0 h-2 w-3 -translate-x-1/2 bg-f1red [clip-path:polygon(0_0,100%_0,50%_100%)]" />
              </span>
            </div>
          )}
          {/* The thumb's centre stops half a thumb inside each end of the
              track, so markers and the hover time share that inset span. */}
          <div
            className="absolute inset-y-0 z-10 pointer-events-none"
            style={{
              left: SCRUBBER_THUMB_PX / 2,
              right: SCRUBBER_THUMB_PX / 2,
            }}
          >
            {durationMs > 0 &&
              showMarkers &&
              raceControlMarkers.map((marker) => {
                const left = (marker.ms / durationMs) * 100;
                if (!Number.isFinite(left) || left < 0 || left > 100)
                  return null;
                // Flag markers use the race control feed's flag palette;
                // non-flag incidents fall back to severity colours.
                const flagStyle = flagAccentStyleFor(marker.flag, 6);
                const color = flagStyle
                  ? ""
                  : marker.severity === "critical"
                    ? "bg-red"
                    : marker.severity === "warning"
                      ? "bg-orange"
                      : "bg-muted";
                const tooltip = markerTooltip(marker.label, marker.ms);
                return (
                  <button
                    key={marker.id}
                    type="button"
                    title={tooltip}
                    aria-label={`Jump to incident: ${tooltip}`}
                    onClick={() => {
                      trackEvent("playback_marker_jump", {
                        marker_type: marker.label,
                        target_ms: Math.round(marker.ms),
                      });
                      jump(marker.ms);
                    }}
                    className="group absolute top-1/2 h-5 w-5 rounded-full pointer-events-auto"
                    style={{
                      left: `${left}%`,
                      transform: "translate(-50%, -50%)",
                    }}
                  >
                    <span
                      className={`absolute left-1/2 top-1/2 h-4 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-sm ${color} opacity-90 ring-1 ring-black/35 transition-opacity group-hover:opacity-100`}
                      style={flagStyle ?? undefined}
                    />
                    <span className={markerTooltipClass}>{tooltip}</span>
                  </button>
                );
              })}
            {raceStartMs !== null &&
              renderLandmark({
                ms: raceStartMs,
                label: "Race start",
                ariaLabel: `Jump to race start: lights out at ${fmtTime(raceStartMs)}`,
                swatchClassName: "bg-green",
                // Land at the "get ready" lead-in so the light sequence plays.
                targetMs: startLightsWindow(raceStartMs).startMs,
              })}
            {restartMs.map((ms) =>
              renderLandmark({
                ms,
                label: "Standing restart",
                ariaLabel: `Jump to standing restart: lights out at ${fmtTime(ms)}`,
                swatchClassName: "bg-green",
                targetMs: startLightsWindow(ms).startMs,
              }),
            )}
            {chequeredMs !== null &&
              renderLandmark({
                ms: chequeredMs,
                label: "Chequered flag",
                ariaLabel: `Jump to chequered flag at ${fmtTime(chequeredMs)}`,
                swatchStyle: CHEQUERED_SWATCH_STYLE,
                targetMs: chequeredMs,
              })}
            {qualiStarts.map(({ phase, ms }) =>
              ms === null
                ? null
                : renderLandmark({
                    ms,
                    label: `${phase} start`,
                    ariaLabel: `Jump to ${phase} start at ${fmtTime(ms)}`,
                    swatchClassName: "bg-green text-green-on",
                    badgeText: phase,
                    targetMs: ms,
                  }),
            )}
            {hoverPct !== null && durationMs > 0 && (
              <span
                role="tooltip"
                aria-label="Time at pointer"
                className={`${tooltipBaseClass} tabular-nums`}
                style={{ left: `${hoverPct * 100}%` }}
              >
                {fmtTime(hoverPct * durationMs)}
                {hoverStatus && (
                  <span className="block text-muted">{TRACK_STATUS_STYLE[hoverStatus].label}</span>
                )}
              </span>
            )}
          </div>
        </div>

        {/* Duration — hidden on mobile to reclaim scrubber space */}
        <span className="hidden sm:inline text-muted font-mono text-xs tabular-nums w-12 shrink-0">
          {fmtTime(durationMs)}
        </span>

        {/* Marker toggle (race control + landmarks) */}
        {hasMarkers && (
          <button
            type="button"
            onClick={(e) => {
              animateMotion(e.currentTarget, pressMotion());
              setShowMarkers((v) => {
                const nextValue = !v;
                trackEvent("playback_markers_toggled", {
                  enabled: nextValue,
                });
                return nextValue;
              });
            }}
            title={
              showMarkers ? "Hide timeline markers" : "Show timeline markers"
            }
            aria-label={
              showMarkers ? "Hide timeline markers" : "Show timeline markers"
            }
            aria-pressed={showMarkers}
            className={`flex items-center gap-0.5 shrink-0 h-7 px-1 text-tiny font-black uppercase tracking-widest transition-colors border sm:gap-1 sm:px-2 ${
              showMarkers
                ? "border-orange-line text-orange-fg bg-orange-tint hover:bg-orange/20"
                : "border-panel text-muted bg-panel hover:text-fg"
            }`}
          >
            {showMarkers ? (
              <Eye size={12} aria-hidden="true" />
            ) : (
              <EyeOff size={12} aria-hidden="true" />
            )}
            {(markerSummary?.critical ?? 0) > 0 && (
              <span className="flex items-center gap-0.5">
                <span className="inline-block w-1.5 h-1.5 rounded-sm bg-red" />
                {markerSummary?.critical}
              </span>
            )}
            {(markerSummary?.warning ?? 0) > 0 && (
              <span className="flex items-center gap-0.5">
                <span className="inline-block w-1.5 h-1.5 rounded-sm bg-orange" />
                {markerSummary?.warning}
              </span>
            )}
          </button>
        )}

        {/* Speed buttons — desktop only (mobile lives in chips row) */}
        {showSpeedControls && (
          <SpeedButtons className="hidden sm:flex gap-px shrink-0 [&>button]:px-2.5 [&>button]:py-1" />
        )}
      </div>

      {/* ── Speed row — mobile only ──────────────────────────────── */}
      {showSpeedControls && (
        <SpeedButtons className="sm:hidden flex gap-px [&>button]:flex-1 [&>button]:h-7" />
      )}

      {/* ── Event jump chips row ─────────────────────────────────── */}
      {showEventChips && (
        <div className="flex flex-wrap gap-1 pb-0.5">
          {/* Countdown / qualifying phase chip — practice & qualifying only */}
          {countdownMs !== null && (
            <span className="flex items-center gap-1 shrink-0 px-2 h-7 bg-panel text-caption font-black tabular-nums uppercase tracking-widest">
              {qualiPhase && <span className="text-f1red">{qualiPhase}</span>}
              <span
                className={
                  countdownMs <= 0
                    ? "text-muted"
                    : countdownMs <= 60_000
                      ? "text-orange-fg"
                      : "text-fg"
                }
              >
                {countdownMs <= 0 ? "ENDED" : fmtTime(countdownMs)}
              </span>
            </span>
          )}
          {!isMobileNavViewport && (
            <>
            {(q2StartMs !== null || q3StartMs !== null) && (
              <>
                <button
                  onClick={() => trackJump("jump_q2", q2StartMs)}
                  disabled={q2StartMs === null || q2StartMs <= t}
                  className={CHIP_STRETCH}
                  aria-label="Forward to Q2"
                >
                  Q2 ›
                </button>
                <button
                  onClick={() => trackJump("jump_q3", q3StartMs)}
                  disabled={q3StartMs === null || q3StartMs <= t}
                  className={CHIP_STRETCH}
                  aria-label="Forward to Q3"
                >
                  Q3 ›
                </button>
              </>
            )}
            <button
              onClick={(e) => {
                animateMotion(e.currentTarget, pressMotion());
                if (hasReplayCurrentAction) {
                  trackEvent("playback_incident_replay_current", {
                    current_ms: Math.round(t),
                  });
                  onReplayCurrentIncident();
                }
              }}
              disabled={!hasReplayCurrentAction}
              className={CHIP_STRETCH}
              aria-label="Replay current incident window"
            >
              Incident ⟳
            </button>
            <button
              onClick={(e) => {
                animateMotion(e.currentTarget, pressMotion());
                if (hasReplayNextAction) {
                  trackEvent("playback_incident_replay_next", {
                    current_ms: Math.round(t),
                  });
                  onReplayNextIncident();
                }
              }}
              disabled={!hasReplayNextAction}
              className={CHIP_STRETCH}
              aria-label="Replay next incident window"
            >
              Incident ›
            </button>
            {incidentReplayHint && hasReplayNextAction && (
              <span className="h-7 flex items-center px-2 text-tiny font-black uppercase tracking-widest bg-orange-tint text-orange-fg border border-orange-line shrink-0">
                {incidentReplayHint}
              </span>
            )}
            <button
              onClick={(e) => {
                animateMotion(e.currentTarget, pressMotion());
                trackJump("next_pit", nextPit);
              }}
              disabled={nextPit === null}
              className={CHIP_STRETCH}
              aria-label="Jump to next pit stop"
            >
              Pit ›
            </button>
            <button
              onClick={(e) => {
                animateMotion(e.currentTarget, pressMotion());
                trackJump("next_flag", nextFlag);
              }}
              disabled={nextFlag === null}
              className={CHIP_STRETCH}
              aria-label="Jump to next flag or safety car"
            >
              Flag ›
            </button>
            <button
              onClick={(e) => {
                animateMotion(e.currentTarget, pressMotion());
                trackJump("next_safety_car", nextSafetyCar);
              }}
              disabled={nextSafetyCar === null}
              className={CHIP_STRETCH}
              aria-label="Jump to next SC (safety car)"
            >
              SC ›
            </button>
            <button
              onClick={(e) => {
                animateMotion(e.currentTarget, pressMotion());
                trackJump("next_overtake", nextPass);
              }}
              disabled={nextPass === null}
              className={CHIP_STRETCH}
              aria-label="Jump to next pass (overtake)"
            >
              Pass ›
            </button>
            <button
              onClick={(e) => {
                animateMotion(e.currentTarget, pressMotion());
                trackJump("next_radio", nextRadio);
              }}
              disabled={nextRadio === null}
              className={CHIP_STRETCH}
              aria-label="Jump to next radio message"
            >
              Radio ›
            </button>
            </>
          )}
        </div>
      )}
      </div>
    </div>
  );

  if (!mobileInline && isMobileNavViewport && typeof document !== "undefined") {
    return createPortal(playbackBar, document.body);
  }

  return playbackBar;
}
