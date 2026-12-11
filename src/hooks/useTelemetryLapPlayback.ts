import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { TelemetrySample } from "@/hooks/useCarDataForLap";
import { MAX_FRAME_STEP_MS, SPEEDS } from "@/constants";
import {
  interpolateTelemetryAtTime,
  lapDurationSeconds,
  timeSForDistM,
} from "@/utils/telemetry";

export type TelemetryLapPlaybackSpeed = (typeof SPEEDS)[number];

interface Options {
  readonly samples: TelemetrySample[] | undefined;
  readonly fallbackDurationS?: number | null;
  readonly resetKey: string;
}

export function useTelemetryLapPlayback({
  samples,
  fallbackDurationS,
  resetKey,
}: Options) {
  const durationS = useMemo(() => {
    if (samples?.length) {
      const fromSamples = lapDurationSeconds(samples);
      if (fromSamples > 0) return fromSamples;
    }
    if (
      fallbackDurationS !== null &&
      fallbackDurationS !== undefined &&
      fallbackDurationS > 0
    ) {
      return fallbackDurationS;
    }
    return 0;
  }, [samples, fallbackDurationS]);

  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<TelemetryLapPlaybackSpeed>(1);
  const [timeS, setTimeS] = useState(0);

  const samplesRef = useRef(samples);
  samplesRef.current = samples;
  const durationRef = useRef(durationS);
  durationRef.current = durationS;
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const timeSRef = useRef(0);
  const playingRef = useRef(false);

  useEffect(() => {
    timeSRef.current = timeS;
  }, [timeS]);

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);

  useEffect(() => {
    setPlaying(false);
    setTimeS(0);
    timeSRef.current = 0;
  }, [resetKey]);

  useEffect(() => {
    if (!playing || durationS <= 0) return;

    let raf = 0;
    let last = performance.now();
    let frame = 0;

    const tick = (now: number) => {
      if (!playingRef.current) return;

      const realDeltaMs = Math.min(
        Math.max(0, now - last),
        MAX_FRAME_STEP_MS,
      );
      last = now;
      const dtS = (realDeltaMs / 1000) * speedRef.current;
      const duration = durationRef.current;
      let next = timeSRef.current + dtS;

      if (next >= duration) {
        next = duration;
        timeSRef.current = next;
        setTimeS(next);
        setPlaying(false);
        playingRef.current = false;
        return;
      }

      timeSRef.current = next;
      frame++;
      if (frame % 2 === 0) {
        setTimeS(next);
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
    };
  }, [playing, durationS]);

  const distM = useMemo(() => {
    if (!samples?.length) return null;
    return interpolateTelemetryAtTime(samples, timeS)?.distM ?? null;
  }, [samples, timeS]);

  const pause = useCallback(() => {
    playingRef.current = false;
    setPlaying(false);
  }, []);

  const togglePlay = useCallback(() => {
    if (durationRef.current <= 0) return;
    setPlaying((prev) => {
      const next = !prev;
      playingRef.current = next;
      if (next && timeSRef.current >= durationRef.current) {
        timeSRef.current = 0;
        setTimeS(0);
      }
      return next;
    });
  }, []);

  const cycleSpeed = useCallback(() => {
    setSpeed((prev) => {
      const idx = SPEEDS.indexOf(prev);
      return SPEEDS[(idx + 1) % SPEEDS.length] ?? 1;
    });
  }, []);

  const seekTimeS = useCallback((target: number) => {
    const duration = durationRef.current;
    if (duration <= 0) return;
    playingRef.current = false;
    setPlaying(false);
    const clamped = Math.max(0, Math.min(duration, target));
    timeSRef.current = clamped;
    setTimeS(clamped);
  }, []);

  const seekProgress = useCallback((progress: number) => {
    const duration = durationRef.current;
    if (duration <= 0) return;
    playingRef.current = false;
    setPlaying(false);
    const fraction = Math.max(0, Math.min(1, progress));
    const next = fraction * duration;
    timeSRef.current = next;
    setTimeS(next);
  }, []);

  const seekDistM = useCallback((targetDistM: number) => {
    const current = samplesRef.current;
    if (!current?.length) return;
    const mapped = timeSForDistM(current, targetDistM);
    if (mapped === null) return;
    playingRef.current = false;
    setPlaying(false);
    timeSRef.current = mapped;
    setTimeS(mapped);
  }, []);

  return {
    playing,
    speed,
    timeS,
    durationS,
    distM,
    togglePlay,
    pause,
    setSpeed,
    cycleSpeed,
    seekTimeS,
    seekProgress,
    seekDistM,
  };
}