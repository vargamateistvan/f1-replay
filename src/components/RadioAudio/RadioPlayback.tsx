import { Play } from "lucide-react";
import { COMMENTARY_BUTTON_CLASS } from "@/components/CommentaryPanels/commentaryList";
import { RADIO_WAVE_BAR_HEIGHTS } from "@/constants";
import { useAudioProgress } from "@/hooks/useAudioProgress";
import { RadioAudio } from "./RadioAudio";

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

/** Sound-wave progress for a radio clip. `progress` is 0–1. */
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
}: {
  src: string | null;
  playing: boolean;
  onToggle: () => void;
  onEnded: () => void;
  onError?: () => void;
  ariaLabel?: string;
}) {
  const isPlaying = playing && src !== null;
  const { progress, audioRef, onTimeUpdate } = useAudioProgress(isPlaying);
  return (
    <>
      <button
        type="button"
        onClick={onToggle}
        disabled={!src}
        aria-label={ariaLabel ?? (isPlaying ? "Stop" : "Play")}
        style={{ touchAction: "manipulation" }}
        className={`${COMMENTARY_BUTTON_CLASS} w-[64px] ${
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
      {isPlaying && src && (
        <RadioAudio
          key={src}
          audioRef={audioRef}
          src={src}
          onTimeUpdate={onTimeUpdate}
          onEnded={onEnded}
          onError={onError}
        />
      )}
    </>
  );
}
