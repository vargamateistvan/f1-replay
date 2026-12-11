import { memo, useEffect, useRef } from "react";
import {
  Pause,
  Play,
  SkipBack,
  SkipForward,
} from "lucide-react";
import { SCRUBBER_THUMB_PX, SPEEDS } from "@/constants";
import { formatTimeSeconds } from "@/utils/time";
import {
  animateMotion,
  motionEnabled,
  pressMotion,
  tabSwapMotion,
} from "@/lib/motion";
import type { TelemetryLapPlaybackSpeed } from "@/hooks/useTelemetryLapPlayback";

interface Props {
  readonly playing: boolean;
  readonly speed: TelemetryLapPlaybackSpeed;
  readonly timeS: number;
  readonly durationS: number;
  readonly disabled?: boolean;
  readonly onTogglePlay: () => void;
  readonly onSeekStart: () => void;
  readonly onSeekEnd: () => void;
  readonly onSetSpeed: (speed: TelemetryLapPlaybackSpeed) => void;
  readonly onSeekTimeS: (timeS: number) => void;
}

const JUMP_BTN =
  "flex h-8 w-5 items-center justify-center text-xs bg-panel text-muted transition-colors shrink-0 hover:text-fg hover:bg-track sm:w-7 disabled:opacity-30 disabled:hover:bg-panel disabled:hover:text-muted";

function fmtLapTime(seconds: number): string {
  return formatTimeSeconds(seconds) ?? "0:00.000";
}

const LapSpeedButtons = memo(function LapSpeedButtons({
  className,
  speed,
  disabled,
  onSetSpeed,
}: {
  className?: string;
  speed: TelemetryLapPlaybackSpeed;
  disabled: boolean;
  onSetSpeed: (speed: TelemetryLapPlaybackSpeed) => void;
}) {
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
          type="button"
          disabled={disabled}
          onClick={(e) => {
            animateMotion(e.currentTarget, pressMotion());
            onSetSpeed(s);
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

export const TelemetryLapPlaybackBar = memo(function TelemetryLapPlaybackBar({
  playing,
  speed,
  timeS,
  durationS,
  disabled = false,
  onTogglePlay,
  onSeekStart,
  onSeekEnd,
  onSetSpeed,
  onSeekTimeS,
}: Props) {
  const playPauseButtonRef = useRef<HTMLButtonElement | null>(null);
  const prevPlayingRef = useRef(playing);
  const playheadS = durationS > 0 ? Math.min(timeS, durationS) : 0;
  const atStart = playheadS <= 0;
  const atEnd = durationS > 0 && playheadS >= durationS;
  const controlsDisabled = disabled || durationS <= 0;
  const playheadPct =
    durationS > 0 ? (playheadS / durationS) * 100 : 0;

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

  return (
    <div className="flex flex-col gap-1.5 rounded-sm border border-panel bg-surface/95 py-2 sm:gap-2 sm:py-2.5">
      <div className="flex flex-wrap items-center gap-1.5 w-full px-2 sm:flex-nowrap sm:gap-2 sm:px-3">
        <button
          type="button"
          disabled={controlsDisabled || atStart}
          onClick={(e) => {
            animateMotion(e.currentTarget, pressMotion());
            onSeekStart();
          }}
          className={JUMP_BTN}
          aria-label="Jump to start"
          title="Jump to start"
        >
          <SkipBack size={14} strokeWidth={2.2} aria-hidden="true" />
        </button>

        <button
          ref={playPauseButtonRef}
          type="button"
          disabled={controlsDisabled}
          onClick={(e) => {
            animateMotion(e.currentTarget, pressMotion());
            onTogglePlay();
          }}
          className="flex h-8 w-8 shrink-0 items-center justify-center bg-f1red font-bold text-white transition-colors hover:bg-f1red-hover disabled:cursor-not-allowed disabled:opacity-40"
          aria-label={playing ? "Pause" : "Play"}
          title="Play / pause"
        >
          {playing ? (
            <Pause size={14} strokeWidth={2.4} aria-hidden="true" />
          ) : (
            <Play size={14} strokeWidth={2.4} aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          disabled={controlsDisabled || atEnd}
          onClick={(e) => {
            animateMotion(e.currentTarget, pressMotion());
            onSeekEnd();
          }}
          className={JUMP_BTN}
          aria-label="Jump to end"
          title="Jump to end"
        >
          <SkipForward size={14} strokeWidth={2.2} aria-hidden="true" />
        </button>

        <input
          type="text"
          readOnly
          value={fmtLapTime(playheadS)}
          aria-label="Lap replay time"
          className="h-7 w-0 min-w-0 max-w-[4.75rem] flex-1 border border-panel bg-panel px-1 text-right font-mono text-xs tabular-nums text-muted sm:w-[4.75rem] sm:flex-none"
        />

        <div className="relative order-first flex h-4 w-full shrink-0 items-center sm:order-none sm:w-auto sm:flex-1 sm:shrink">
          <input
            type="range"
            min={0}
            max={durationS > 0 ? durationS : 1}
            step={durationS > 0 ? durationS / 1000 : 0.001}
            disabled={controlsDisabled}
            value={playheadS}
            onChange={(e) => onSeekTimeS(Number(e.target.value))}
            className="h-1 w-full cursor-pointer"
            style={{ touchAction: "none" }}
            aria-label="Seek"
            aria-valuetext={fmtLapTime(playheadS)}
          />
          <div
            className="pointer-events-none absolute inset-y-0 z-10"
            style={{
              left: SCRUBBER_THUMB_PX / 2,
              right: SCRUBBER_THUMB_PX / 2,
            }}
          >
            {durationS > 0 && (
              <span
                className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-f1red"
                style={{ left: `${playheadPct}%` }}
              >
                <span className="absolute left-1/2 top-0 h-2 w-3 -translate-x-1/2 bg-f1red [clip-path:polygon(0_0,100%_0,50%_100%)]" />
              </span>
            )}
          </div>
        </div>

        <span className="hidden w-[4.75rem] shrink-0 font-mono text-xs tabular-nums text-muted sm:inline">
          {fmtLapTime(durationS)}
        </span>

        <LapSpeedButtons
          className="hidden shrink-0 gap-px sm:flex [&>button]:px-2.5 [&>button]:py-1"
          speed={speed}
          disabled={controlsDisabled}
          onSetSpeed={onSetSpeed}
        />
      </div>

      <LapSpeedButtons
        className="flex gap-px px-2 sm:hidden [&>button]:h-7 [&>button]:flex-1"
        speed={speed}
        disabled={controlsDisabled}
        onSetSpeed={onSetSpeed}
      />
    </div>
  );
});