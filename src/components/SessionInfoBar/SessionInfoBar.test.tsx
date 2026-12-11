import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { hoverTimingHistory } from "@/components/LiveTiming/timingHistoryHoverTest";
import { SessionInfoBar } from "@/components/SessionInfoBar";
import type { Driver, Lap, RaceControl } from "@/api/types";

const state = vi.hoisted(() => ({
  lightMode: false,
  timingHoverDialogsEnabled: true,
  timingRaceControlHistoryEnabled: true,
}));

vi.mock("@/stores/settings", () => ({
  useSettings: (
    selector: ((s: typeof state) => unknown) | undefined,
  ) => {
    return selector ? selector(state) : state;
  },
}));

describe("SessionInfoBar", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  beforeEach(() => {
    vi.useFakeTimers();
    state.lightMode = false;
    state.timingHoverDialogsEnabled = true;
    state.timingRaceControlHistoryEnabled = true;
  });

  it("covers formation lap, jump dialog and callbacks", async () => {
    vi.useRealTimers();
    const onShowEliminations = vi.fn();
    const onShowResults = vi.fn();
    const onJumpToSessionTime = vi.fn();
    const sessionStartMs = Date.parse("2024-01-01T00:00:00.000Z");

    render(
      <SessionInfoBar
        laps={
          [
            {
              lap_number: 1,
              date_start: "2024-01-01T00:01:00.000Z",
            },
            {
              lap_number: 2,
              date_start: "2024-01-01T00:02:00.000Z",
            },
          ] as Lap[]
        }
        raceControl={
          [
            {
              date: "2024-01-01T00:00:10.000Z",
              flag: "YELLOW",
              lap_number: 1,
              message: "Yellow in sector 2",
            },
          ] as RaceControl[]
        }
        sessionTimeMs={30_000}
        sessionStartMs={sessionStartMs}
        airTemp={23.4}
        trackTemp={35.1}
        lightsOutMs={60_000}
        isRaceSession
        totalLapCount={58}
        onShowEliminations={onShowEliminations}
        onShowResults={onShowResults}
        onJumpToSessionTime={onJumpToSessionTime}
      />,
    );

    expect(screen.getByRole("button", { name: "F" })).toBeInTheDocument();
    expect(screen.queryByText("YELLOW FLAG")).not.toBeInTheDocument();
    expect(screen.getByText("Yellow in sector 2")).toBeInTheDocument();
    expect(screen.getByText("23°C")).toBeInTheDocument();
    expect(screen.getByText("35°C")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Eliminated"));
    expect(onShowEliminations).toHaveBeenCalled();

    fireEvent.click(screen.getByText("Show Results"));
    expect(onShowResults).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "F" }));
    expect(screen.getByText("Jump To Lap")).toBeInTheDocument();

    const input = screen.getByRole("spinbutton");
    fireEvent.change(input, { target: { value: "99" } });
    fireEvent.click(screen.getByRole("button", { name: "Jump" }));
    expect(
      screen.getByText("Enter a lap between 1 and 58."),
    ).toBeInTheDocument();

    fireEvent.change(input, { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Jump" }));
    await waitFor(() => {
      expect(onJumpToSessionTime).toHaveBeenCalledWith(120_000);
    });

    fireEvent.click(screen.getByRole("button", { name: "F" }));
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByText("Jump To Lap")).not.toBeInTheDocument();
    });
  });

  it("keeps the counter and jump dialog within the classified race distance", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00Z");
    render(
      <SessionInfoBar
        laps={[
          { lap_number: 71, date_start: "2024-01-01T00:01:00Z" },
          { lap_number: 72, date_start: "2024-01-01T00:02:00Z" },
        ] as Lap[]}
        raceControl={[]}
        sessionTimeMs={120_000}
        sessionStartMs={sessionStartMs}
        isRaceSession
        totalLapCount={71}
        onJumpToSessionTime={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "71/71" }));
    const input = screen.getByRole("spinbutton");
    expect(input).toHaveValue(71);
    fireEvent.change(input, { target: { value: "72" } });
    fireEvent.click(screen.getByRole("button", { name: "Jump" }));
    expect(screen.getByText("Enter a lap between 1 and 71.")).toBeInTheDocument();
  });

  it("keeps lap jumping and results in the compact map layout without weather", () => {
    const jump = vi.fn();
    const results = vi.fn();
    const sessionStartMs = Date.parse("2024-01-01T00:00:00Z");
    render(
      <SessionInfoBar
        compact
        showTicker={false}
        laps={[{ lap_number: 1, date_start: "2024-01-01T00:01:00Z" }] as Lap[]}
        raceControl={[]}
        sessionTimeMs={120_000}
        sessionStartMs={sessionStartMs}
        isRaceSession
        totalLapCount={58}
        airTemp={23}
        trackTemp={35}
        onShowResults={results}
        onJumpToSessionTime={jump}
      />,
    );
    expect(screen.queryByText("Air")).not.toBeInTheDocument();
    expect(screen.queryByText("Time")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Show Results"));
    expect(results).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "1/58" }));
    fireEvent.click(screen.getByRole("button", { name: "Jump" }));
    expect(jump).toHaveBeenCalledWith(60_000);
  });

  it("keeps the qualifying countdown and elimination action in the compact layout", () => {
    const onShowEliminations = vi.fn();
    render(
      <SessionInfoBar
        compact
        showTicker={false}
        laps={[]}
        raceControl={[]}
        sessionTimeMs={0}
        sessionStartMs={Date.parse("2024-01-01T00:00:00Z")}
        qualiPhase="Q2"
        countdownMs={2_305_000}
        onShowEliminations={onShowEliminations}
      />,
    );
    expect(screen.getByText("38:25")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show eliminated drivers" }));
    expect(onShowEliminations).toHaveBeenCalledOnce();
  });

  it("renders qualifying elimination tile in the left slot", () => {
    const onShowEliminations = vi.fn();
    const sessionStartMs = Date.parse("2024-01-01T00:00:00.000Z");

    render(
      <SessionInfoBar
        laps={[] as Lap[]}
        raceControl={[] as RaceControl[]}
        sessionTimeMs={0}
        sessionStartMs={sessionStartMs}
        qualiPhase="Q2"
        countdownMs={2_305_000}
        onShowEliminations={onShowEliminations}
      />,
    );

    expect(screen.queryByText("Lap")).not.toBeInTheDocument();
    expect(screen.getByText("Q2")).toBeInTheDocument();
    expect(screen.getByText("38:25")).toBeInTheDocument();
    expect(screen.queryByText("Eliminated")).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Show eliminated drivers" }),
    );
    expect(onShowEliminations).toHaveBeenCalledTimes(1);
  });

  it.each(["Q1", "Q2"])(
    "shows Break in the lap-counter slot after %s and clears it on restart or seek",
    (phase) => {
      const sessionStartMs = Date.parse("2026-10-10T13:00:00Z");
      const raceControl: RaceControl[] = [
        {
          category: "SessionStatus",
          date: "2026-10-10T13:55:00Z",
          message: "SESSION STARTED",
          qualifying_phase: 2,
          driver_number: null,
          flag: null,
          lap_number: null,
          meeting_key: 1296,
          scope: null,
          sector: null,
          session_key: 11384,
        },
        {
          category: "SessionStatus",
          date: "2026-10-10T13:48:00Z",
          message: "SESSION FINISHED",
          qualifying_phase: 1,
          driver_number: null,
          flag: null,
          lap_number: null,
          meeting_key: 1296,
          scope: null,
          sector: null,
          session_key: 11384,
        },
      ];
      const props = {
        laps: [],
        raceControl,
        sessionStartMs,
        qualiPhase: phase,
        countdownMs: 0,
        onShowEliminations: vi.fn(),
      };
      const { rerender } = render(
        <SessionInfoBar {...props} sessionTimeMs={48 * 60_000} />,
      );
      expect(screen.getByText("Break")).toBeInTheDocument();
      expect(screen.queryByText("Lap")).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Show eliminated drivers" }));
      expect(props.onShowEliminations).toHaveBeenCalledOnce();

      rerender(
        <SessionInfoBar
          {...props}
          qualiPhase="Q2"
          countdownMs={15 * 60_000}
          sessionTimeMs={55 * 60_000}
        />,
      );
      expect(screen.queryByText("Break")).not.toBeInTheDocument();
      expect(screen.getByText("15:00")).toBeInTheDocument();

      rerender(<SessionInfoBar {...props} sessionTimeMs={47 * 60_000} />);
      expect(screen.queryByText("Break")).not.toBeInTheDocument();

      rerender(
        <SessionInfoBar {...props} qualiPhase="Q3" sessionTimeMs={50 * 60_000} />,
      );
      expect(screen.queryByText("Break")).not.toBeInTheDocument();

      rerender(
        <SessionInfoBar
          {...props}
          onShowEliminations={undefined}
          sessionTimeMs={50 * 60_000}
        />,
      );
      expect(screen.getByText("Break")).toBeInTheDocument();

      rerender(
        <SessionInfoBar
          {...props}
          raceControl={raceControl.map((entry) => ({
            ...entry,
            message: entry.message.replace("FINISHED", "ABORTED"),
          }))}
          sessionTimeMs={50 * 60_000}
        />,
      );
      expect(screen.queryByText("Break")).not.toBeInTheDocument();
    },
  );

  it("shows countdown instead of lap counter for timed non-race sessions", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00.000Z");

    render(
      <SessionInfoBar
        laps={[] as Lap[]}
        raceControl={[] as RaceControl[]}
        sessionTimeMs={10_000}
        sessionStartMs={sessionStartMs}
        countdownMs={3_500_000}
        isRaceSession={false}
      />,
    );

    expect(screen.getByText("Countdown")).toBeInTheDocument();
    expect(screen.getByText("58:20")).toBeInTheDocument();
    expect(screen.queryByText("Lap")).not.toBeInTheDocument();
  });

  it.each([
    ["Practice 1", "P1", false],
    ["Practice 2", "P2", true],
    ["Practice 3", "P3", false],
  ])("shows %s with its countdown", (sessionName, label, compact) => {
    render(
      <SessionInfoBar
        compact={compact}
        laps={[]}
        raceControl={[]}
        sessionName={sessionName}
        sessionTimeMs={10_000}
        sessionStartMs={Date.parse("2024-01-01T00:00:00Z")}
        countdownMs={3_500_000}
      />,
    );
    const badge = screen.getByText(label);
    expect(badge.parentElement).toHaveTextContent("58:20");
    expect(screen.queryByText("Countdown")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /eliminated/i })).not.toBeInTheDocument();
  });

  it.each([false, true])("fills the available race-control width with replay action %s", (interactive) => {
    const { container } = render(
      <SessionInfoBar
        laps={[]}
        raceControl={[{
          date: "2024-01-01T00:00:10Z",
          message: "GREEN FLAG", category: "Flag", flag: "GREEN",
          driver_number: null, lap_number: 1, qualifying_phase: null,
          meeting_key: 1, session_key: 1, scope: "Track", sector: null,
        }]}
        sessionTimeMs={30_000}
        sessionStartMs={Date.parse("2024-01-01T00:00:00Z")}
        onJumpToSessionTime={interactive ? vi.fn() : undefined}
      />,
    );
    const infoBar = container.firstElementChild;
    expect(infoBar).toHaveClass("flex-col");
    expect(infoBar).toHaveClass("sm:flex-row", "sm:items-stretch");
    const strip = interactive
      ? screen.getByRole("button", { name: "Replay from race control message: GREEN FLAG" })
      : screen.getByText("GREEN FLAG").closest("[title='GREEN FLAG']");
    expect(strip).toHaveClass("w-full", "min-w-0", "border-t", "items-center");
    expect(strip).toHaveClass("sm:border-t-0");
    expect(strip?.parentElement).toHaveClass("flex", "w-full");
    expect(strip?.parentElement?.parentElement).toBe(infoBar);
  });

  it("styles the latest race control message like the commentary feed", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00.000Z");

    render(
      <SessionInfoBar
        laps={[] as Lap[]}
        raceControl={
          [
            {
              date: "2024-01-01T00:00:10.000Z",
              flag: "YELLOW",
              lap_number: 3,
              message: "YELLOW IN TRACK SECTOR 4",
            },
            {
              date: "2024-01-01T00:00:20.000Z",
              category: "Other",
              flag: null,
              driver_number: 44,
              lap_number: 4,
              message: "5 SECOND TIME PENALTY FOR CAR 44 (HAM)",
            },
            {
              date: "2024-01-01T00:05:00.000Z",
              flag: "RED",
              lap_number: 9,
              message: "RED FLAG",
            },
          ] as RaceControl[]
        }
        drivers={
          [
            { driver_number: 44, name_acronym: "HAM", team_colour: "E8002D" },
          ] as Driver[]
        }
        sessionTimeMs={30_000}
        sessionStartMs={sessionStartMs}
      />,
    );

    expect(
      screen.getByText("5 SECOND TIME PENALTY FOR CAR 44 (HAM)"),
    ).toBeInTheDocument();
    expect(screen.queryByText("RED FLAG")).not.toBeInTheDocument();
    expect(screen.getByText("L4")).toBeInTheDocument();
    expect(screen.getByText("Penalty")).toHaveClass("bg-red-tint");
    expect(screen.queryByText("HAM")).not.toBeInTheDocument();

    hoverTimingHistory(screen.getByText("5 SECOND TIME PENALTY FOR CAR 44 (HAM)"));
    const dialog = screen.getByRole("dialog", { name: "Recent race control messages" });
    expect(within(dialog).queryByText("HAM")).not.toBeInTheDocument();
    expect(within(dialog).getByText("Penalty")).toHaveClass("bg-red-tint");
    const penaltyRow = within(dialog)
      .getByText("5 SECOND TIME PENALTY FOR CAR 44 (HAM)")
      .closest("[data-commentary-row]");
    expect(penaltyRow).toHaveClass("bg-red/[0.08]");
    expect(within(dialog).queryByText("RED FLAG")).not.toBeInTheDocument();
    expect(within(dialog).getByText("Lap 4")).toBeInTheDocument();
    expect(within(dialog).getByText("Lap 3")).toBeInTheDocument();
    expect(within(dialog).queryByText("Lap 9")).not.toBeInTheDocument();
  });

  it("shows recent race control messages when the ticker is hovered", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00.000Z");
    render(
      <SessionInfoBar
        laps={[] as Lap[]}
        raceControl={
          [
            {
              date: "2024-01-01T00:00:10.000Z",
              flag: "YELLOW",
              message: "YELLOW IN SECTOR 1",
            },
            {
              date: "2024-01-01T00:00:20.000Z",
              flag: "GREEN",
              message: "GREEN FLAG",
            },
            {
              date: "2024-01-01T00:00:40.000Z",
              flag: "RED",
              message: "FUTURE RED FLAG",
            },
          ] as RaceControl[]
        }
        sessionTimeMs={30_000}
        sessionStartMs={sessionStartMs}
        onJumpToSessionTime={vi.fn()}
      />,
    );

    const ticker = screen.getByRole("button", {
      name: "Replay from race control message: GREEN FLAG",
    });
    hoverTimingHistory(ticker);

    const dialog = screen.getByRole("dialog", {
      name: "Recent race control messages",
    });
    expect(ticker).toHaveAttribute("aria-expanded", "true");
    expect(within(dialog).getByText("GREEN FLAG")).toBeInTheDocument();
    expect(within(dialog).getByText("YELLOW IN SECTOR 1")).toBeInTheDocument();
    expect(within(dialog).getAllByRole("button", { name: /Jump to/ }).length).toBeGreaterThan(0);
    expect(within(dialog).queryByText("FUTURE RED FLAG")).not.toBeInTheDocument();
    expect(within(dialog).queryByText("Recent messages")).not.toBeInTheDocument();
    expect(within(dialog).queryByText("At the current playhead")).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close recent messages" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it.each([false, true])("pins clicked race-control history across message changes (seek available: %s)", (seekAvailable) => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00Z");
    const onJump = vi.fn();
    const raceControl: RaceControl[] = [10, 20].map((seconds) => ({
      date: new Date(sessionStartMs + seconds * 1000).toISOString(),
      message: `Message ${seconds}`, flag: null, category: "Other",
      driver_number: null, lap_number: 1, sector: null, scope: "Track",
      qualifying_phase: null, session_key: 1, meeting_key: 1,
    }));
    const props = {
      laps: [], raceControl, sessionStartMs, sessionTimeMs: 15_000,
      onJumpToSessionTime: seekAvailable ? onJump : undefined,
    };
    const { rerender } = render(<SessionInfoBar {...props} />);
    const ticker = screen.getByRole("button", { name: seekAvailable
      ? "Replay from race control message: Message 10" : "Show recent race control messages" });
    hoverTimingHistory(ticker);
    fireEvent.click(ticker);
    const dialog = screen.getByRole("dialog", { name: "Recent race control messages" });
    expect(within(dialog).getByRole("status")).toHaveTextContent("Pinned");
    fireEvent.mouseLeave(ticker);
    fireEvent.blur(ticker, { relatedTarget: document.body });
    fireEvent.pointerDown(document.body);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(dialog).toBeInTheDocument();
    if (seekAvailable) expect(onJump).toHaveBeenCalledWith(10_000);
    else expect(onJump).not.toHaveBeenCalled();
    rerender(<SessionInfoBar {...props} sessionTimeMs={25_000} />);
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText("Message 20")).toBeInTheDocument();
    expect(within(dialog).getByRole("status")).toHaveTextContent("Pinned");
    rerender(<SessionInfoBar {...props} />);
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).queryByText("Message 20")).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close recent messages" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("filters elapsed race control groups while pinned and resets filters on reopening", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00Z");
    const onJumpToSessionTime = vi.fn();
    const entries = [
      [5, "YELLOW FLAG", "Flag", "YELLOW", 1],
      [10, "SAFETY CAR DEPLOYED", "SafetyCar", null, 1],
      [15, "CAR 1 INCIDENT NOTED", "Other", null, 2],
      [16, "5 SECOND TIME PENALTY", "Other", null, 2],
      [20, "SESSION STARTED", "SessionStatus", null, 3],
      [25, "DRS ENABLED", "Drs", null, 4],
      [28, "CAR 4 STOPPED", "CarEvent", null, 5],
      [30, "CONTROL MESSAGE", "Other", null, 5],
      [40, "GREEN FLAG", "Flag", "GREEN", 6],
      [80, "FUTURE PENALTY", "Other", null, 7],
    ] as const;
    const raceControl: RaceControl[] = entries.map(([seconds, message, category, flag, lap_number]) => ({
      date: new Date(sessionStartMs + seconds * 1000).toISOString(),
      message, category, flag, lap_number,
      driver_number: null, sector: null, scope: "Track",
      qualifying_phase: null, session_key: 1, meeting_key: 1,
    }));
    const props = { laps: [], raceControl, sessionStartMs, sessionTimeMs: 35_000, onJumpToSessionTime };
    const { rerender } = render(<SessionInfoBar {...props} />);
    const ticker = screen.getByRole("button", { name: "Replay from race control message: CONTROL MESSAGE" });
    fireEvent.click(ticker);
    const dialog = screen.getByRole("dialog", { name: "Recent race control messages" });
    const filters = within(dialog).getByRole("group", { name: "Filter race control messages" });
    expect(within(filters).getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Flags (2)", "Incidents (2)", "Session (1)", "DRS (1)", "Other (2)",
    ]);
    expect(within(dialog).queryByText("GREEN FLAG")).not.toBeInTheDocument();
    expect(within(dialog).queryByText("FUTURE PENALTY")).not.toBeInTheDocument();

    for (const name of ["Flags (2)", "Session (1)", "DRS (1)", "Other (2)"]) {
      fireEvent.click(within(filters).getByRole("button", { name }));
    }
    expect(within(dialog).getByText("2 of 8 messages")).toBeInTheDocument();
    expect(within(dialog).getByText("CAR 1 INCIDENT NOTED")).toBeInTheDocument();
    expect(within(dialog).getByText("5 SECOND TIME PENALTY")).toBeInTheDocument();
    for (const message of ["YELLOW FLAG", "SAFETY CAR DEPLOYED", "SESSION STARTED", "DRS ENABLED", "CAR 4 STOPPED", "CONTROL MESSAGE"]) {
      expect(within(dialog).queryByText(message)).not.toBeInTheDocument();
    }
    expect(within(dialog).getByText("Lap 2")).toBeInTheDocument();
    for (const lap of ["Lap 1", "Lap 3", "Lap 4", "Lap 5"]) {
      expect(within(dialog).queryByText(lap)).not.toBeInTheDocument();
    }
    const incidents = within(filters).getByRole("button", { name: "Incidents (2)" });
    fireEvent.click(incidents);
    expect(incidents).toHaveAttribute("aria-pressed", "true");
    expect(within(ticker).getByText("CONTROL MESSAGE")).toBeInTheDocument();
    expect(onJumpToSessionTime).toHaveBeenCalledExactlyOnceWith(30_000);

    rerender(<SessionInfoBar {...props} sessionTimeMs={45_000} />);
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByRole("status")).toHaveTextContent("Pinned");
    expect(within(dialog).getByRole("button", { name: "Flags (3)" })).toHaveAttribute("aria-pressed", "false");
    expect(within(dialog).getByText("2 of 9 messages")).toBeInTheDocument();
    expect(within(dialog).queryByText("GREEN FLAG")).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close recent messages" }));
    fireEvent.click(screen.getByRole("button", { name: "Replay from race control message: GREEN FLAG" }));
    const reopened = screen.getByRole("dialog");
    const resetFilters = within(reopened).getByRole("group", { name: "Filter race control messages" });
    for (const button of within(resetFilters).getAllByRole("button")) {
      expect(button).toHaveAttribute("aria-pressed", "true");
    }
    expect(within(reopened).getByText("9 of 9 messages")).toBeInTheDocument();
  });

  it("shows a recoverable filtered-empty state when seeking before selected message types", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00Z");
    const raceControl: RaceControl[] = [
      { seconds: 10, message: "YELLOW FLAG", flag: "YELLOW", lap_number: 1 },
      { seconds: 20, message: "TIME PENALTY", flag: null, lap_number: 2 },
    ].map(({ seconds, ...entry }) => ({
      ...entry, date: new Date(sessionStartMs + seconds * 1000).toISOString(),
      category: "Other", driver_number: null, sector: null, scope: "Track",
      qualifying_phase: null, session_key: 1, meeting_key: 1,
    }));
    const props = { laps: [], raceControl, sessionStartMs, sessionTimeMs: 30_000 };
    const { rerender } = render(<SessionInfoBar {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Show recent race control messages" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Flags (1)" }));
    rerender(<SessionInfoBar {...props} sessionTimeMs={15_000} />);
    expect(within(dialog).getByText("No messages match the selected filters")).toBeInTheDocument();
    expect(within(dialog).getByText("0 of 1 messages")).toBeInTheDocument();
    expect(within(dialog).queryByText("Lap 1")).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: /Incidents/ })).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Flags (1)" }));
    expect(within(dialog).getByText("YELLOW FLAG")).toBeInTheDocument();
    expect(within(dialog).queryByText("No messages match the selected filters")).not.toBeInTheDocument();
  });

  it.each(["timingRaceControlHistoryEnabled", "timingHoverDialogsEnabled"] as const)(
    "disables race control history without disabling replay when %s is off", (key) => {
    state[key] = false;
    const onJumpToSessionTime = vi.fn();
    render(
      <SessionInfoBar
        laps={[]}
        raceControl={[{
          date: "2024-01-01T00:00:10Z",
          message: "GREEN FLAG",
          flag: "GREEN",
        }] as RaceControl[]}
        sessionStartMs={Date.parse("2024-01-01T00:00:00Z")}
        sessionTimeMs={20_000}
        onJumpToSessionTime={onJumpToSessionTime}
      />,
    );
    const ticker = screen.getByRole("button", {
      name: "Replay from race control message: GREEN FLAG",
    });
    hoverTimingHistory(ticker);
    fireEvent.focus(ticker);
    fireEvent.click(ticker);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onJumpToSessionTime).toHaveBeenCalledWith(10_000);
  });

  it("shows all elapsed messages without a limit, newest first", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00.000Z");
    const raceControl = Array.from({ length: 25 }, (_, index) => ({
      date: new Date(sessionStartMs + index * 1000).toISOString(),
      message: `Control message ${index}`,
      flag: null,
    })) as RaceControl[];
    render(
      <SessionInfoBar
        laps={[]}
        raceControl={raceControl}
        sessionTimeMs={22_000}
        sessionStartMs={sessionStartMs}
        onJumpToSessionTime={vi.fn()}
      />,
    );

    hoverTimingHistory(screen.getByRole("button", {
      name: "Replay from race control message: Control message 22",
    }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getAllByText(/^Control message /).map((row) => row.textContent))
      .toEqual(Array.from({ length: 23 }, (_, index) => `Control message ${22 - index}`));
    expect(within(dialog).getByText("23 messages")).toBeInTheDocument();
    expect(within(dialog).getAllByText("Session")).toHaveLength(1);
  });

  it("shows message age and same-instant count, and replays from the message on click", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00.000Z");
    const onJumpToSessionTime = vi.fn();
    const raceControl = [
      {
        date: "2024-01-01T00:01:00.000Z",
        flag: "GREEN",
        lap_number: 2,
        message: "GREEN LIGHT - PIT EXIT OPEN",
      },
      {
        date: "2024-01-01T00:01:00.000Z",
        flag: null,
        lap_number: 2,
        message: "DRS ENABLED",
      },
    ] as RaceControl[];

    const { rerender } = render(
      <SessionInfoBar
        laps={[] as Lap[]}
        raceControl={raceControl}
        sessionTimeMs={72_000}
        sessionStartMs={sessionStartMs}
        onJumpToSessionTime={onJumpToSessionTime}
      />,
    );

    expect(screen.getByText("GREEN LIGHT - PIT EXIT OPEN")).toHaveClass("text-fg/90");
    expect(screen.getByText("12s ago")).toBeInTheDocument();
    expect(screen.getByText("+1")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Replay from race control message: GREEN LIGHT - PIT EXIT OPEN",
      }),
    );
    expect(onJumpToSessionTime).toHaveBeenCalledWith(60_000);

    rerender(
      <SessionInfoBar
        laps={[] as Lap[]}
        raceControl={raceControl}
        sessionTimeMs={60_000 + 5 * 60_000}
        sessionStartMs={sessionStartMs}
      />,
    );

    expect(screen.getByText("5m ago")).toBeInTheDocument();
    expect(within(screen.getByRole("button", { name: "Show recent race control messages" }))
      .getByText("GREEN LIGHT - PIT EXIT OPEN")).toHaveClass("text-fg/60");
    expect(
      screen.queryByRole("button", { name: /Replay from race control/ }),
    ).not.toBeInTheDocument();
  });
});
