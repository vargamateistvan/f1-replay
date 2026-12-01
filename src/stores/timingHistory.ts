import { create } from "zustand";

interface TimingHistoryState {
  activeId: string | null;
  pinnedId: string | null;
  show: (id: string, pin?: boolean) => void;
  dismiss: (id: string) => void;
  close: (id: string) => void;
}

export const useTimingHistory = create<TimingHistoryState>((set) => ({
  activeId: null,
  pinnedId: null,
  show: (id, pin = false) => set((state) =>
    !pin && state.pinnedId !== null && state.pinnedId !== id ? state : {
      activeId: id,
      pinnedId: pin ? id : state.pinnedId,
    }),
  dismiss: (id) => set((state) =>
    state.activeId === id && state.pinnedId !== id ? { activeId: null } : state),
  close: (id) => set((state) =>
    state.activeId === id ? { activeId: null, pinnedId: null } : state),
}));
