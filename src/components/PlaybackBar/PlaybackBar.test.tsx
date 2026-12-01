import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { PlaybackBar } from "@/components/PlaybackBar";
import { startLightsWindow } from "@/timeline/startLights";
import { SCRUBBER_THUMB_PX } from "@/constants";

const { timelineState, mockUseTimeline, mobileViewport } = vi.hoisted(() => {
  const timelineState = {
    t: 0,
    playing: false,
    speed: 1,
    toggle: vi.fn(),
    setT: vi.fn(),
    setSpeed: vi.fn(),
    setPlaying: vi.fn(),
  };

  type TimelineState = typeof timelineState;
  type SelectorReturn = number | boolean | (() => void);

  interface MockUseTimeline {
    (selector: (s: TimelineState) => SelectorReturn): SelectorReturn;
    (selector?: undefined): TimelineState;
    getState: () => TimelineState;
    subscribe: (listener: (s: TimelineState) => void) => () => void;
  }

  const mockUseTimeline = vi.fn(
    (selector?: (s: TimelineState) => SelectorReturn) => {
      if (typeof selector === "function") {
        return selector(timelineState);
      }
      return timelineState;
    },
  ) as unknown as MockUseTimeline;

  mockUseTimeline.getState = () => timelineState;
  mockUseTimeline.subscribe = vi.fn((listener: (s: TimelineState) => void) => {
    listener(timelineState);
    return () => {};
  });

  return { timelineState, mockUseTimeline, mobileViewport: vi.fn(() => false) };
});

vi.mock("@/timeline/clock", () => ({
  useTimeline: mockUseTimeline,
}));

vi.mock("@/hooks/useMediaQuery", () => ({
  useMediaQuery: mobileViewport,
}));

describe("PlaybackBar marker interactions", () => {
  beforeEach(() => {
    mobileViewport.mockReturnValue(false);
    timelineState.t = 0;
    timelineState.setT.mockClear();
    timelineState.toggle.mockClear();
  });

  it("collapses and restores the phone controls without changing playback", () => {
    mobileViewport.mockReturnValue(true);
    render(<PlaybackBar durationMs={120_000} />);

    const toggle = screen.getByRole("button", { name: "Hide playback controls" });
    const controls = document.getElementById(toggle.getAttribute("aria-controls")!);
    expect(controls).toBeVisible();
    fireEvent.click(toggle);

    expect(toggle).toHaveAccessibleName("Show playback controls");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(controls).not.toBeVisible();
    expect(timelineState.toggle).not.toHaveBeenCalled();

    fireEvent.click(toggle);
    expect(toggle).toHaveAccessibleName("Hide playback controls");
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(controls).toBeVisible();
    expect(screen.getByRole("slider", { name: "Seek" })).toBeVisible();
  });

  it("shows controls on desktop and during the tour even when collapsed on mobile", () => {
    mobileViewport.mockReturnValue(true);
    const { rerender } = render(<PlaybackBar durationMs={120_000} />);
    fireEvent.click(screen.getByRole("button", { name: "Hide playback controls" }));

    rerender(<PlaybackBar durationMs={120_000} forceExpanded />);
    expect(screen.getByRole("slider", { name: "Seek" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Hide playback controls" })).not.toBeInTheDocument();

    rerender(<PlaybackBar durationMs={120_000} />);
    expect(screen.getByRole("button", { name: "Show playback controls" })).toBeVisible();
    mobileViewport.mockReturnValue(false);
    rerender(<PlaybackBar durationMs={120_000} />);
    expect(screen.getByRole("slider", { name: "Seek" })).toBeVisible();
    expect(screen.queryByRole("button", { name: /playback controls/i })).not.toBeInTheDocument();
  });

  it("keeps the countdown and marker toggle but removes phone event shortcuts", () => {
    mobileViewport.mockReturnValue(true);
    const replayIncident = vi.fn();
    render(
      <PlaybackBar
        durationMs={120_000}
        countdownMs={75_000}
        raceStartMs={0}
        canReplayNextIncident
        onReplayNextIncident={replayIncident}
      />,
    );
    const markerToggle = screen.getByRole("button", { name: "Hide timeline markers" });
    const incident = { name: "Replay next incident window" };
    expect(screen.getByText("01:15")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Event shortcuts" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", incident)).not.toBeInTheDocument();

    fireEvent.click(markerToggle);
    expect(screen.getByRole("button", { name: "Show timeline markers" })).toBeVisible();
    expect(replayIncident).not.toHaveBeenCalled();
  });

  it("paints the full timeline and keeps status visible when markers are hidden", () => {
    timelineState.t = 75_000;
    render(
      <PlaybackBar
        durationMs={100_000}
        trackStatusSegments={[
          { startMs: 0, endMs: 20_000, status: "GREEN" },
          { startMs: 20_000, endMs: 40_000, status: "SAFETY_CAR" },
          { startMs: 40_000, endMs: 80_000, status: "RED" },
          { startMs: 80_000, endMs: 100_000, status: "GREEN" },
        ]}
        raceStartMs={0}
      />,
    );
    const segments = screen.getAllByTestId("track-status-segment");
    expect(segments).toHaveLength(4);
    expect(segments[0]).toHaveClass("bg-green/70");
    expect(segments[1]).toHaveClass("bg-orange");
    expect(segments[2]).toHaveStyle({ left: "40%", width: "40%" });
    expect(segments[3]).toHaveStyle({ left: "80%", width: "20%" });
    expect(screen.queryByText("SC")).not.toBeInTheDocument();
    const slider = screen.getByRole("slider", { name: "Seek" });
    expect(slider).toHaveAttribute("aria-valuetext", "01:15 — Red flag");
    fireEvent.click(screen.getByRole("button", { name: "Hide timeline markers" }));
    expect(screen.getAllByTestId("track-status-segment")).toHaveLength(4);
    fireEvent.change(slider, { target: { value: "30" } });
    expect(timelineState.setT).toHaveBeenCalledWith(30);
  });

  it("keeps the normal scrubber when track status is unavailable", () => {
    render(<PlaybackBar durationMs={100_000} />);
    expect(screen.queryByTestId("track-status-segment")).not.toBeInTheDocument();
    expect(screen.getByRole("slider", { name: "Seek" })).not.toHaveClass("playback-status-range");
  });

  it("shows future status colours without inline labels and retains hover details", () => {
    render(
      <PlaybackBar
        durationMs={100_000}
        trackStatusSegments={[
          { startMs: 0, endMs: 50_000, status: "GREEN" },
          { startMs: 50_000, endMs: 100_000, status: "VIRTUAL_SC" },
        ]}
      />,
    );
    const scrubber = screen.getByRole("slider", { name: "Seek" }).parentElement!;
    vi.spyOn(scrubber, "getBoundingClientRect").mockReturnValue({
      left: 0, width: 816, top: 0, right: 816, bottom: 32, height: 32,
      x: 0, y: 0, toJSON: () => ({}),
    });
    expect(screen.getAllByTestId("track-status-segment")).toHaveLength(2);
    expect(screen.queryByText("VSC")).not.toBeInTheDocument();
    fireEvent.mouseMove(scrubber, { clientX: 608 });
    const tooltip = screen.getByRole("tooltip", { name: "Time at pointer" });
    expect(tooltip).toHaveTextContent("01:15");
    expect(tooltip).toHaveTextContent("Virtual safety car");
  });

  it("renders incident marker with accessible hover text and jumps on click", () => {
    render(
      <PlaybackBar
        durationMs={120_000}
        raceControlMarkers={[
          {
            id: "m1",
            ms: 45_000,
            severity: "warning",
            label: "Yellow Flag",
          },
        ]}
      />,
    );

    const markerButton = screen.getByRole("button", {
      name: "Jump to incident: Yellow Flag at 00:45",
    });

    expect(markerButton).toHaveAttribute("title", "Yellow Flag at 00:45");
    fireEvent.click(markerButton);

    expect(timelineState.setT).toHaveBeenCalledWith(45_000);
  });

  it("colours flag markers with the race control flag palette", () => {
    render(
      <PlaybackBar
        durationMs={120_000}
        raceControlMarkers={[
          {
            id: "sc",
            ms: 30_000,
            severity: "critical",
            label: "Safety Car",
            flag: "SAFETY_CAR",
          },
          {
            id: "red",
            ms: 60_000,
            severity: "critical",
            label: "Red Flag",
            flag: "RED",
          },
          {
            id: "inv",
            ms: 90_000,
            severity: "warning",
            label: "Investigation",
            flag: null,
          },
        ]}
      />,
    );

    const swatch = (name: string) =>
      screen.getByRole("button", { name }).firstElementChild as HTMLElement;

    expect(swatch("Jump to incident: Safety Car at 00:30")).toHaveStyle({
      backgroundColor: "#f5a623",
    });
    expect(swatch("Jump to incident: Red Flag at 01:00")).toHaveStyle({
      backgroundColor: "#e8002d",
    });
    const investigation = swatch("Jump to incident: Investigation at 01:30");
    expect(investigation).toHaveClass("bg-orange");
    expect(investigation.getAttribute("style")).toBeNull();
  });

  it("marks the race start and jumps to the start-light lead-in", () => {
    render(<PlaybackBar durationMs={600_000} raceStartMs={222_000} />);

    const marker = screen.getByRole("button", {
      name: "Jump to race start: lights out at 03:42",
    });
    expect(marker).toHaveStyle({ left: "37%" });
    fireEvent.click(marker);

    expect(timelineState.setT).toHaveBeenCalledWith(
      startLightsWindow(222_000).startMs,
    );
  });

  it("marks standing restarts and jumps to their start-light lead-in", () => {
    render(
      <PlaybackBar
        durationMs={6_000_000}
        raceStartMs={222_000}
        restartMs={[3_000_000]}
      />,
    );

    const marker = screen.getByRole("button", {
      name: "Jump to standing restart: lights out at 50:00",
    });
    expect(marker).toHaveStyle({ left: "50%" });
    fireEvent.click(marker);

    expect(timelineState.setT).toHaveBeenCalledWith(
      startLightsWindow(3_000_000).startMs,
    );
  });

  it("shows the time under the pointer when hovering the scrubber", () => {
    render(<PlaybackBar durationMs={6_000_000} raceStartMs={222_000} />);
    const scrubber = screen.getByRole("slider", { name: "Seek" })
      .parentElement as HTMLElement;
    vi.spyOn(scrubber, "getBoundingClientRect").mockReturnValue({
      left: 100,
      width: 816,
      top: 0,
      right: 916,
      bottom: 16,
      height: 16,
      x: 100,
      y: 0,
      toJSON: () => ({}),
    });

    // Track travel is 816 - 16 = 800px, starting 8px in.
    fireEvent.mouseMove(scrubber, { clientX: 100 + 8 + 400 });
    expect(
      screen.getByRole("tooltip", { name: "Time at pointer" }),
    ).toHaveTextContent("50:00");

    fireEvent.mouseMove(scrubber, { clientX: 100 });
    expect(
      screen.getByRole("tooltip", { name: "Time at pointer" }),
    ).toHaveTextContent("00:00");

    // Markers show their own label instead.
    fireEvent.mouseMove(
      screen.getByRole("button", { name: /Jump to race start/ }),
      { clientX: 140 },
    );
    expect(
      screen.queryByRole("tooltip", { name: "Time at pointer" }),
    ).not.toBeInTheDocument();

    fireEvent.mouseMove(scrubber, { clientX: 300 });
    fireEvent.mouseLeave(scrubber);
    expect(
      screen.queryByRole("tooltip", { name: "Time at pointer" }),
    ).not.toBeInTheDocument();
  });

  it("lays markers out over the thumb's travel, not the full track", () => {
    render(<PlaybackBar durationMs={600_000} raceStartMs={222_000} />);
    const markerLayer = screen.getByRole("button", {
      name: /Jump to race start/,
    }).parentElement as HTMLElement;
    expect(markerLayer).toHaveStyle({
      left: `${SCRUBBER_THUMB_PX / 2}px`,
      right: `${SCRUBBER_THUMB_PX / 2}px`,
    });
  });

  it("marks the chequered flag and jumps to it", () => {
    render(<PlaybackBar durationMs={6_000_000} chequeredMs={5_726_000} />);

    const marker = screen.getByRole("button", {
      name: "Jump to chequered flag at 1:35:26",
    });
    expect(marker).toHaveAttribute("title", "Chequered flag at 1:35:26");
    expect(marker.firstElementChild).toHaveStyle({
      backgroundColor: "rgb(255, 255, 255)",
    });
    fireEvent.click(marker);

    expect(timelineState.setT).toHaveBeenCalledWith(5_726_000);
  });

  it("omits the race start marker when there is no race start", () => {
    render(<PlaybackBar durationMs={600_000} raceStartMs={null} />);
    expect(
      screen.queryByRole("button", { name: /Jump to race start/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Jump to chequered flag/ }),
    ).not.toBeInTheDocument();
  });

  it("marks qualifying part starts and jumps to them", () => {
    render(
      <PlaybackBar
        durationMs={4_000_000}
        q1StartMs={0}
        q2StartMs={1_500_000}
        q3StartMs={2_880_000}
      />,
    );

    const q1 = screen.getByRole("button", {
      name: "Jump to Q1 start at 00:00",
    });
    const q2 = screen.getByRole("button", {
      name: "Jump to Q2 start at 25:00",
    });
    const q3 = screen.getByRole("button", {
      name: "Jump to Q3 start at 48:00",
    });
    expect(q1).toHaveStyle({ left: "0%" });
    expect(q2).toHaveStyle({ left: "37.5%" });
    expect(q3).toHaveAttribute("title", "Q3 start at 48:00");
    expect(q3).toHaveTextContent("Q3");

    fireEvent.click(q2);
    expect(timelineState.setT).toHaveBeenCalledWith(1_500_000);
  });

  it("omits qualifying markers outside qualifying", () => {
    render(<PlaybackBar durationMs={600_000} />);
    expect(
      screen.queryByRole("button", { name: /Jump to Q\d start/ }),
    ).not.toBeInTheDocument();
  });

  it("hides and shows every scrubber marker with one toggle", () => {
    render(
      <PlaybackBar
        durationMs={6_000_000}
        raceControlMarkers={[
          {
            id: "rc-1",
            ms: 120_000,
            label: "Investigation",
            severity: "warning",
            flag: null,
          },
        ]}
        markerSummary={{ critical: 0, warning: 1 }}
        raceStartMs={222_000}
        chequeredMs={5_726_000}
        q1StartMs={0}
      />,
    );
    const markerNames = [
      /Jump to incident/,
      /Jump to race start/,
      /Jump to chequered flag/,
      /Jump to Q1 start/,
    ];

    fireEvent.click(
      screen.getByRole("button", { name: "Hide timeline markers" }),
    );
    for (const name of markerNames) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    }

    const toggle = screen.getByRole("button", {
      name: "Show timeline markers",
    });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(toggle);
    for (const name of markerNames) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
  });

  it("offers the marker toggle when only landmarks exist", () => {
    render(<PlaybackBar durationMs={600_000} raceStartMs={222_000} />);
    expect(
      screen.getByRole("button", { name: "Hide timeline markers" }),
    ).toBeInTheDocument();
  });

  it("omits the marker toggle when there are no markers", () => {
    render(<PlaybackBar durationMs={600_000} />);
    expect(
      screen.queryByRole("button", { name: /timeline markers/ }),
    ).not.toBeInTheDocument();
  });

  it("jumps forward to Q2 and Q3 phase starts", () => {
    render(
      <PlaybackBar
        durationMs={120_000}
        q2StartMs={30_000}
        q3StartMs={60_000}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Forward to Q2" }));
    fireEvent.click(screen.getByRole("button", { name: "Forward to Q3" }));

    expect(timelineState.setT).toHaveBeenCalledWith(30_000);
    expect(timelineState.setT).toHaveBeenCalledWith(60_000);
  });

  it("triggers replay current incident action when enabled", () => {
    const onReplayCurrentIncident = vi.fn();

    render(
      <PlaybackBar
        durationMs={120_000}
        canReplayCurrentIncident
        onReplayCurrentIncident={onReplayCurrentIncident}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Replay current incident window" }),
    );

    expect(onReplayCurrentIncident).toHaveBeenCalledTimes(1);
  });

  it("disables replay current incident action when unavailable", () => {
    render(
      <PlaybackBar durationMs={120_000} canReplayCurrentIncident={false} />,
    );

    expect(
      screen.getByRole("button", { name: "Replay current incident window" }),
    ).toBeDisabled();
  });

  it("disables replay next incident action when callback is missing", () => {
    render(<PlaybackBar durationMs={120_000} canReplayNextIncident />);

    expect(
      screen.getByRole("button", { name: "Replay next incident window" }),
    ).toBeDisabled();
  });

  it("supports typing MM:SS time and jumping on Enter", () => {
    render(<PlaybackBar durationMs={120_000} />);

    const input = screen.getByRole("textbox", { name: "Playback time" });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "01:23" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);

    expect(timelineState.setT).toHaveBeenCalledWith(83_000);
  });

  it("prefetches the clamped destination before a seek", () => {
    const onSeek = vi.fn();
    render(<PlaybackBar durationMs={60_000} onSeek={onSeek} />);

    fireEvent.click(screen.getByRole("button", { name: "Jump to end" }));

    expect(onSeek).toHaveBeenCalledWith(60_000);
    expect(onSeek.mock.invocationCallOrder[0]).toBeLessThan(
      timelineState.setT.mock.invocationCallOrder[0]!,
    );
  });

  it("prefetches scrubber destinations using the same seek path", () => {
    const onSeek = vi.fn();
    const { getByRole } = render(
      <PlaybackBar durationMs={120_000} onSeek={onSeek} />,
    );

    fireEvent.change(getByRole("slider", { name: "Seek" }), {
      target: { value: "45000" },
    });

    expect(onSeek).toHaveBeenCalledWith(45_000);
    expect(timelineState.setT).toHaveBeenCalledWith(45_000);
  });

  it("supports typing HH:MM:SS time", () => {
    render(<PlaybackBar durationMs={4_000_000} />);

    const input = screen.getByRole("textbox", { name: "Playback time" });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "1:02:03" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);

    expect(timelineState.setT).toHaveBeenCalledWith(3_723_000);
  });

  it("rejects MM:SS values with invalid seconds", () => {
    render(<PlaybackBar durationMs={120_000} />);

    const input = screen.getByRole("textbox", { name: "Playback time" });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "01:99" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);

    expect(timelineState.setT).not.toHaveBeenCalled();
  });

  it("rejects HH:MM:SS values with invalid minute/second fields", () => {
    render(<PlaybackBar durationMs={4_000_000} />);

    const input = screen.getByRole("textbox", { name: "Playback time" });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "1:99:03" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);

    expect(timelineState.setT).not.toHaveBeenCalled();
  });

  it("clamps typed seconds to the session duration", () => {
    render(<PlaybackBar durationMs={60_000} />);

    const input = screen.getByRole("textbox", { name: "Playback time" });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "90" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);

    expect(timelineState.setT).toHaveBeenCalledWith(60_000);
  });

  it("ignores invalid typed time values", () => {
    render(<PlaybackBar durationMs={120_000} />);

    const input = screen.getByRole("textbox", { name: "Playback time" });
    fireEvent.change(input, { target: { value: "oops" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(timelineState.setT).not.toHaveBeenCalled();
  });
});
