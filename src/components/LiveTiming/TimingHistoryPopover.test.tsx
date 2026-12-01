import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { TIMING_HISTORY_CLOSE_DELAY_MS } from "@/constants";
import { SessionInfoBar } from "@/components/SessionInfoBar";
import { TimingHistoryPopover } from "./TimingHistoryPopover";
import { useSettings } from "@/stores/settings";
import { useTimingHistory } from "@/stores/timingHistory";

function History({ name, enabled = true, onAction = () => {} }: {
  name: string;
  enabled?: boolean;
  onAction?: () => void;
}) {
  return (
    <TimingHistoryPopover
      enabled={enabled}
      title={name}
      identity="VER"
      triggerLabel={`Open ${name}`}
      dialogLabel={name}
      closeLabel={`Close ${name}`}
      content={<button onClick={onAction}>Chart action</button>}
    >
      <span>{name}</span>
    </TimingHistoryPopover>
  );
}

afterEach(() => vi.useRealTimers());
beforeEach(() => useSettings.getState().reset());

describe("TimingHistoryPopover", () => {
  it.each(["timing", "race control"])("closes a pinned %s dialog with the master switch and blocks all histories", (owner) => {
    const onJump = vi.fn();
    render(
      <>
        <History name="Gap" />
        <History name="Laps" enabled={false} />
        <SessionInfoBar
          laps={[]}
          raceControl={[{
            date: "2024-01-01T00:00:10Z", message: "GREEN FLAG", flag: "GREEN",
            category: "Flag", driver_number: null, lap_number: 1, sector: null,
            scope: "Track", qualifying_phase: null, session_key: 1, meeting_key: 1,
          }]}
          sessionStartMs={Date.parse("2024-01-01T00:00:00Z")}
          sessionTimeMs={20_000}
          onJumpToSessionTime={onJump}
        />
      </>,
    );
    const ticker = screen.getByRole("button", { name: "Replay from race control message: GREEN FLAG" });
    fireEvent.click(owner === "timing" ? screen.getByRole("button", { name: "Open Gap" }) : ticker);
    expect(within(screen.getByRole("dialog")).getByRole("status")).toHaveTextContent("Pinned");
    onJump.mockClear();
    act(() => useSettings.getState().setSetting("timingHoverDialogsEnabled", false));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(useTimingHistory.getState().pinnedId).toBeNull();
    expect(useTimingHistory.getState().activeId).toBeNull();
    expect(screen.queryByRole("button", { name: "Open Gap" })).not.toBeInTheDocument();
    fireEvent.mouseEnter(screen.getByText("Gap"));
    fireEvent.mouseEnter(ticker);
    fireEvent.focus(ticker);
    fireEvent.click(ticker);
    expect(onJump).toHaveBeenCalledExactlyOnceWith(10_000);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    act(() => useSettings.getState().setSetting("timingHoverDialogsEnabled", true));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open Laps" })).not.toBeInTheDocument();
    fireEvent.mouseEnter(screen.getByRole("button", { name: "Open Gap" }));
    expect(screen.getByRole("dialog", { name: "Gap" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close Gap" }));
    fireEvent.mouseEnter(ticker);
    expect(screen.getByRole("dialog", { name: "Recent race control messages" })).toBeInTheDocument();
  });

  it("keeps normal hover/focus previews dismissible and shows one preview at a time", () => {
    vi.useFakeTimers();
    render(<><History name="Gap" /><History name="Laps" /></>);
    const gap = screen.getByRole("button", { name: "Open Gap" });
    const laps = screen.getByRole("button", { name: "Open Laps" });
    fireEvent.mouseEnter(gap);
    fireEvent.mouseLeave(gap);
    act(() => vi.advanceTimersByTime(TIMING_HISTORY_CLOSE_DELAY_MS));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.mouseEnter(gap);
    fireEvent.focus(laps);
    expect(screen.queryByRole("dialog", { name: "Gap" })).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Laps" })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.mouseEnter(gap);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("pins clicked cells until X, ignores other cells and keeps in-dialog actions usable", () => {
    vi.useFakeTimers();
    const onAction = vi.fn();
    render(<><History name="Gap" onAction={onAction} /><History name="Laps" /></>);
    const gap = screen.getByRole("button", { name: "Open Gap" });
    const laps = screen.getByRole("button", { name: "Open Laps" });
    fireEvent.mouseEnter(laps);
    fireEvent.mouseEnter(gap);
    fireEvent.mouseLeave(gap);
    fireEvent.click(gap);
    const dialog = screen.getByRole("dialog", { name: "Gap" });
    expect(within(dialog).getByRole("status")).toHaveTextContent("Pinned");
    fireEvent.mouseLeave(gap);
    fireEvent.mouseLeave(dialog);
    fireEvent.blur(gap, { relatedTarget: document.body });
    fireEvent.pointerDown(document.body);
    fireEvent.keyDown(document, { key: "Escape" });
    act(() => vi.advanceTimersByTime(TIMING_HISTORY_CLOSE_DELAY_MS));
    fireEvent.mouseEnter(laps);
    fireEvent.focus(laps);
    fireEvent.click(laps);
    fireEvent.click(gap);
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(dialog).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Chart action" }));
    expect(onAction).toHaveBeenCalledOnce();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close Gap" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.mouseEnter(laps);
    expect(screen.getByRole("dialog", { name: "Laps" })).toBeInTheDocument();
  });

  it("releases the pin when its trigger is disabled or unmounted", () => {
    const { rerender } = render(<><History key="gap" name="Gap" /><History key="laps" name="Laps" /></>);
    fireEvent.click(screen.getByRole("button", { name: "Open Gap" }));
    rerender(<><History key="gap" name="Gap" enabled={false} /><History key="laps" name="Laps" /></>);
    fireEvent.mouseEnter(screen.getByRole("button", { name: "Open Laps" }));
    expect(screen.getByRole("dialog", { name: "Laps" })).toBeInTheDocument();
    rerender(<><History key="gap" name="Gap" /><History key="laps" name="Laps" /></>);
    fireEvent.click(screen.getByRole("button", { name: "Open Gap" }));
    rerender(<><History key="laps" name="Laps" /></>);
    fireEvent.mouseEnter(screen.getByRole("button", { name: "Open Laps" }));
    expect(screen.getByRole("dialog", { name: "Laps" })).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("blocks race-control history while pinned without disabling the ticker seek action", () => {
    const onJump = vi.fn();
    render(
      <>
        <History name="Gap" />
        <SessionInfoBar
          laps={[]}
          raceControl={[{
            date: "2024-01-01T00:00:10Z", message: "GREEN FLAG", flag: "GREEN",
            category: "Flag", driver_number: null, lap_number: 1, sector: null,
            scope: "Track", qualifying_phase: null, session_key: 1, meeting_key: 1,
          }]}
          sessionStartMs={Date.parse("2024-01-01T00:00:00Z")}
          sessionTimeMs={20_000}
          onJumpToSessionTime={onJump}
        />
      </>,
    );
    const ticker = screen.getByRole("button", { name: "Replay from race control message: GREEN FLAG" });
    fireEvent.mouseEnter(ticker);
    expect(screen.getByRole("dialog", { name: "Recent race control messages" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open Gap" }));
    fireEvent.mouseEnter(ticker);
    fireEvent.focus(ticker);
    fireEvent.click(ticker);
    expect(onJump).toHaveBeenCalledWith(10_000);
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByRole("dialog", { name: "Gap" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close Gap" }));
    fireEvent.mouseEnter(ticker);
    expect(screen.getByRole("dialog", { name: "Recent race control messages" })).toBeInTheDocument();
    fireEvent.click(ticker);
    const history = screen.getByRole("dialog", { name: "Recent race control messages" });
    expect(within(history).getByRole("status")).toHaveTextContent("Pinned");
    fireEvent.mouseLeave(ticker);
    fireEvent.blur(ticker, { relatedTarget: document.body });
    fireEvent.pointerDown(document.body);
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.mouseEnter(screen.getByRole("button", { name: "Open Gap" }));
    fireEvent.click(screen.getByRole("button", { name: "Open Gap" }));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(history).toBeInTheDocument();
    fireEvent.click(within(history).getByRole("button", { name: "Close recent messages" }));
    fireEvent.mouseEnter(screen.getByRole("button", { name: "Open Gap" }));
    expect(screen.getByRole("dialog", { name: "Gap" })).toBeInTheDocument();
  });
});
