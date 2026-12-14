import { useEffect } from "react";
import { useAudioProgress } from "@/hooks/useAudioProgress";
import { useRadioPlayback } from "@/stores/radioPlayback";
import { RadioAudio } from "./RadioAudio";

/** One shared team-radio player; keeps playing after toast/UI unmounts. */
export function RadioAudioHost() {
  const activeId = useRadioPlayback((s) => s.activeId);
  const session = useRadioPlayback((s) =>
    s.activeId ? s.byId[s.activeId] : undefined,
  );
  const setProgress = useRadioPlayback((s) => s.setProgress);
  const end = useRadioPlayback((s) => s.end);
  const playing = Boolean(activeId && session?.src);
  const { progress, audioRef, onTimeUpdate } = useAudioProgress(playing);

  useEffect(() => {
    if (!activeId || !playing) return;
    setProgress(activeId, progress);
  }, [activeId, playing, progress, setProgress]);

  if (!activeId || !session?.src) return null;

  return (
    <RadioAudio
      key={`${activeId}:${session.src}`}
      audioRef={audioRef}
      src={session.src}
      onTimeUpdate={onTimeUpdate}
      onEnded={() => {
        end(activeId);
      }}
      onError={() => {
        end(activeId);
      }}
    />
  );
}