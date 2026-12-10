import { describe, expect, it, vi } from "vitest";
import { useTimeline } from "@/timeline/clock";
import { jumpToSessionTime, lapStartSessionMsByLap, lapStartSessionMsForDriver } from "./timingHistoryJump";

describe("timingHistoryJump", () => {
  it("seeks the timeline to the requested session time", () => {
    const setT = vi.fn();
    vi.spyOn(useTimeline, "getState").mockReturnValue({
      ...useTimeline.getState(),
      setT,
    });
    jumpToSessionTime(-500);
    jumpToSessionTime(12_000);
    expect(setT).toHaveBeenNthCalledWith(1, 0);
    expect(setT).toHaveBeenNthCalledWith(2, 12_000);
    vi.restoreAllMocks();
  });

  it("maps lap numbers to session-relative lap starts", () => {
    const sessionStartMs = 1_000_000;
    const map = lapStartSessionMsByLap({
      ms: [sessionStartMs + 60_000, sessionStartMs + 120_000],
      items: [
        { lap_number: 3 } as never,
        { lap_number: 4 } as never,
      ],
    }, sessionStartMs);
    expect(map.get(3)).toBe(60_000);
    expect(map.get(4)).toBe(120_000);
  });

  it("reads lap starts from one driver inside a time index", () => {
    const sessionStartMs = 1_000_000;
    const series = {
      ms: [sessionStartMs + 10_000],
      items: [{ lap_number: 2 } as never],
    };
    const map = lapStartSessionMsForDriver(new Map([[44, series]]), 44, sessionStartMs);
    expect(map.get(2)).toBe(10_000);
    expect(lapStartSessionMsForDriver(new Map([[44, series]]), 99, sessionStartMs).size).toBe(0);
  });
});