import { create } from "zustand";

export interface RadioPlaybackSession {
  driverNumber: number;
  progress: number;
  src: string;
}

interface RadioPlaybackState {
  /** Active playback session id → metadata + meter progress (0–1). */
  byId: Record<string, RadioPlaybackSession>;
  /** Session that owns the singleton `<audio>` element. */
  activeId: string | null;
  begin: (id: string, src: string, driverNumber: number) => void;
  end: (id: string) => void;
  setProgress: (id: string, progress: number) => void;
}

export const useRadioPlayback = create<RadioPlaybackState>((set, get) => ({
  byId: {},
  activeId: null,
  begin: (id, src, driverNumber) => {
    const { activeId } = get();
    if (activeId && activeId !== id) get().end(activeId);
    set((state) => ({
      activeId: id,
      byId: {
        ...state.byId,
        [id]: { driverNumber, progress: 0, src },
      },
    }));
  },
  end: (id) =>
    set((state) => {
      if (!(id in state.byId) && state.activeId !== id) return state;
      const { [id]: removed, ...byId } = state.byId;
      void removed;
      return {
        byId,
        activeId: state.activeId === id ? null : state.activeId,
      };
    }),
  setProgress: (id, progress) =>
    set((state) => {
      const existing = state.byId[id];
      if (!existing || existing.progress === progress) return state;
      return {
        byId: {
          ...state.byId,
          [id]: { ...existing, progress },
        },
      };
    }),
}));

export function useIsDriverRadioPlaying(driverNumber: number): boolean {
  return useRadioPlayback((state) =>
    Object.values(state.byId).some((s) => s.driverNumber === driverNumber),
  );
}

/** Meter progress for the driver's active radio session(s). */
export function useDriverRadioProgress(driverNumber: number): number {
  return useRadioPlayback((state) => {
    let progress = 0;
    for (const session of Object.values(state.byId)) {
      if (session.driverNumber === driverNumber) {
        progress = Math.max(progress, session.progress);
      }
    }
    return progress;
  });
}