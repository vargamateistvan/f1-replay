import { act, fireEvent } from "@testing-library/react";
import { TIMING_HISTORY_OPEN_DELAY_MS } from "@/constants";
import { vi } from "vitest";

/** Pointer-hover a timing history trigger (requires fake timers). */
export function hoverTimingHistory(target: Element) {
  fireEvent.mouseEnter(target);
  act(() => {
    vi.advanceTimersByTime(TIMING_HISTORY_OPEN_DELAY_MS);
  });
}