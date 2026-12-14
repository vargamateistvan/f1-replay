import { useEffect } from "react";
import { Play } from "lucide-react";
import { COMMENTARY_BUTTON_CLASS } from "@/components/CommentaryPanels/commentaryList";
import {
  RADIO_PLAYBACK_METER_WIDTH_PX,
  RADIO_PLAYING_INDICATOR_SCALE_X,
  RADIO_PLAYING_INDICATOR_SCALE_Y,
  RADIO_PLAYING_INDICATOR_SLOT_HEIGHT_PX,
  RADIO_WAVE_BAR_HEIGHTS,
} from "@/constants";
import {
  useDriverRadioProgress,
  useRadioPlayback,
} from "@/stores/radioPlayback";

function RadioWaveBars({ played, live }: { played: boolean; live: boolean }) {
  return (
    <span className="flex h-full w-full items-center justify-between px-1">
      {RADIO_WAVE_BAR_HEIGHTS.map((height, index) => (
        <span
          key={index}
          className={`w-0.5 shrink-0 rounded-sm ${
            live ? "origin-center motion-safe:animate-radio-wave" : ""
          } ${played ? "bg-f1red" : "bg-line"}`}
          style={{
            height,
            ...(live
              ? {
                  animationDelay: `${index * 70}ms`,
                  animationDuration: `${720 + (index % 5) * 90}ms`,
                }
              : {}),
          }}
        />
      ))}
    </span>
  );
}

/** Same progress meter as the radio toast Play control, fitted to a `3ch` acronym slot. */
export function RadioPlayingIndicator({
  className = "",
  label = "Team radio playing",
  driverNumber,
  progress: progressOverride,
}: {
  className?: string;
  label?: string;
  driverNumber: number;
  progress?: number;
}) {
  const storeProgress = useDriverRadioProgress(driverNumber);
  const progress = progressOverride ?? storeProgress;
  const meterTransform = `translate(-50%, -50%) scale(${RADIO_PLAYING_INDICATOR_SCALE_X}, ${RADIO_PLAYING_INDICATOR_SCALE_Y})`;
  return (
    <span
      role="img"
      aria-label={label}
      className={`relative inline-block w-[3ch] shrink-0 overflow-visible align-middle ${className}`}
      style={{ height: RADIO_PLAYING_INDICATOR_SLOT_HEIGHT_PX }}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 motion-safe:animate-radio-column-pulse rounded-sm bg-f1red/30"
      />
      <span
        aria-hidden="true"
        className="absolute left-1/2 top-1/2 h-3.5 overflow-hidden"
        style={{
          width: RADIO_PLAYBACK_METER_WIDTH_PX,
          transform: meterTransform,
        }}
      >
        <span className="relative block h-full w-full overflow-hidden">
          <RadioWaveProgress progress={progress} />
        </span>
      </span>
    </span>
  );
}

export function RadioWaveProgress({ progress }: { progress: number }) {
  const clamped = Math.min(1, Math.max(0, progress));
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-0">
      <RadioWaveBars played={false} live />
      <span
        data-progress={Math.round(clamped * 100)}
        className="absolute inset-y-0 left-0 overflow-hidden transition-[width] duration-150 ease-linear motion-reduce:transition-none"
        style={{ width: `${clamped * 100}%` }}
      >
        <span
          className="absolute inset-y-0 left-0 h-full"
          style={{ width: clamped > 0 ? `${100 / clamped}%` : "100%" }}
        >
          <RadioWaveBars played live />
        </span>
      </span>
    </span>
  );
}

export function RadioPlayback({
  src,
  playing,
  onToggle,
  onEnded,
  onError = onEnded,
  ariaLabel,
  driverNumber,
  playbackId,
}: {
  src: string | null;
  playing: boolean;
  onToggle: () => void;
  onEnded: () => void;
  onError?: () => void;
  ariaLabel?: string;
  /** When set, timing rows show a live radio indicator for this driver. */
  driverNumber?: number;
  /** Defaults to `src`; use when several clips could share one URL. */
  playbackId?: string;
}) {
  const isPlaying = playing && src !== null;
  const begin = useRadioPlayback((s) => s.begin);
  const end = useRadioPlayback((s) => s.end);
  const sessionId =
    playbackId ?? src ?? (driverNumber !== undefined ? `driver-${driverNumber}` : null);
  const storeProgress = useRadioPlayback((s) =>
    sessionId ? (s.byId[sessionId]?.progress ?? 0) : 0,
  );
  const progress = isPlaying ? storeProgress : 0;

  useEffect(() => {
    if (!sessionId || !src || driverNumber === undefined) return;
    if (isPlaying) {
      begin(sessionId, src, driverNumber);
      return;
    }
    if (useRadioPlayback.getState().activeId === sessionId) {
      end(sessionId);
    }
  }, [isPlaying, sessionId, src, driverNumber, begin, end]);

  useEffect(() => {
    if (!sessionId) return;
    return useRadioPlayback.subscribe((state, prev) => {
      if (prev.byId[sessionId] && !state.byId[sessionId]) {
        onEnded();
        onError();
      }
    });
  }, [sessionId, onEnded, onError]);

  return (
    <>
      <button
        type="button"
        onClick={onToggle}
        disabled={!src}
        aria-label={ariaLabel ?? (isPlaying ? "Stop" : "Play")}
        style={{
          width: RADIO_PLAYBACK_METER_WIDTH_PX,
          touchAction: "manipulation",
        }}
        className={`${COMMENTARY_BUTTON_CLASS} ${
          isPlaying ? "border-f1red text-fg" : ""
        }`}
      >
        {isPlaying ? (
          <span className="relative h-3.5 min-w-0 flex-1 overflow-hidden">
            <RadioWaveProgress progress={progress} />
          </span>
        ) : (
          <>
            <Play size={11} strokeWidth={2.4} aria-hidden="true" />
            Play
          </>
        )}
      </button>
    </>
  );
}
