import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { CatchupSummary } from "@/components/CatchupSummary/CatchupSummary";
import { mountRadioAudioHost } from "@/test/radioTestUtils";
import type { Driver } from "@/api/types";
import { RADIO_WAVE_BAR_HEIGHTS } from "@/constants";
import { useSettings } from "@/stores/settings";
import type { CatchupSummary as CatchupSummaryData } from "@/hooks/useCatchupSummary";

vi.mock("@/lib/audio", () => ({
  getAudioContext: () => null,
  loadSample: () => Promise.resolve(null),
  playSample: vi.fn(),
}));

const drivers: Driver[] = [
  {
    driver_number: 1,
    name_acronym: "VER",
    full_name: "Max Verstappen",
    team_colour: "3671C6",
  },
  {
    driver_number: 16,
    name_acronym: "LEC",
    full_name: "Charles Leclerc",
    team_colour: "E8002D",
  },
] as unknown as Driver[];

describe("CatchupSummary", () => {
  it("renders headline/notable events and supports dismiss actions", () => {
    const onDismiss = vi.fn();
    render(
      <CatchupSummary
        summary={
          {
            fromMs: 0,
            toMs: 120_000,
            events: [
              {
                id: "f1",
                ms: 10_000,
                kind: "fastest_lap",
                payload: { driverNumber: 1, lapTime: 88.123 },
              },
              {
                id: "o1",
                ms: 20_000,
                kind: "overtake",
                payload: { overtaking: 1, overtaken: 16, position: 2 },
              },
              {
                id: "p1",
                ms: 25_000,
                kind: "penalty",
                payload: { message: "Car 16 receives 5 second time penalty" },
              },
              {
                id: "fl1",
                ms: 30_000,
                kind: "flag",
                payload: { flag: "RED", message: "Red flag", lapNumber: 5 },
              },
              {
                id: "pit1",
                ms: 35_000,
                kind: "pit",
                payload: { driverNumber: 16, lap: 5 },
              },
            ],
          } as CatchupSummaryData
        }
        drivers={drivers}
        onDismiss={onDismiss}
      />,
    );

    expect(screen.getByText("While you were away")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveClass(
      "w-[min(420px,92vw)]",
      "sm:w-[min(720px,92vw)]",
      "max-h-[75dvh]",
    );
    expect(screen.getByText(/1 pit stop/)).toBeInTheDocument();
    expect(screen.getByText("FASTEST")).toBeInTheDocument();
    expect(screen.getByText("PENALTY")).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: "Dismiss" })[0]!);
    expect(onDismiss).toHaveBeenCalled();
  });

  it("renders long event messages inline without tooltip", () => {
    render(
      <CatchupSummary
        summary={
          {
            fromMs: 0,
            toMs: 45_000,
            events: [
              {
                id: "penalty-long",
                ms: 25_000,
                kind: "penalty",
                payload: {
                  message:
                    "Car 16 receives a five second time penalty for leaving the track and gaining a lasting advantage at Turn 12",
                },
              },
            ],
          } as CatchupSummaryData
        }
        drivers={drivers}
        onDismiss={vi.fn()}
      />,
    );

    expect(
      screen.getByText(
        /Car 16 receives a five second time penalty for leaving the track/i,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("groups radio events by lap without repeating the lap in row details", () => {
    render(
      <CatchupSummary
        summary={
          {
            fromMs: 0,
            toMs: 45_000,
            events: [
              {
                id: "radio-1",
                ms: 25_000,
                kind: "radio",
                payload: {
                  driverNumber: 1,
                  recordingUrl: "https://example.com/radio.mp3",
                  lapNumber: 7,
                },
              },
            ],
          } as CatchupSummaryData
        }
        drivers={drivers}
        onDismiss={vi.fn()}
      />,
    );

    expect(screen.getByText("RADIO")).toBeInTheDocument();
    expect(screen.getByText("Lap 7")).toBeInTheDocument();
    expect(
      screen.getByText("RADIO").closest("[data-commentary-row]"),
    ).not.toHaveTextContent("Lap 7");
  });

  it("fills the radio button with playback progress like other radio players", () => {
    mountRadioAudioHost();
    render(
      <CatchupSummary
        summary={
          {
            fromMs: 0,
            toMs: 45_000,
            events: [
              {
                id: "radio-1",
                ms: 25_000,
                kind: "radio",
                payload: {
                  driverNumber: 1,
                  recordingUrl: "https://example.com/radio.mp3",
                },
              },
            ],
          } as CatchupSummaryData
        }
        drivers={drivers}
        onDismiss={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    const stopButton = screen.getByRole("button", { name: "Stop" });
    // The dialog is portalled to document.body.
    const audio = document.body.querySelector("audio");
    expect(audio).not.toBeNull();
    Object.defineProperty(audio, "duration", { configurable: true, value: 10 });
    Object.defineProperty(audio, "currentTime", { configurable: true, value: 5 });
    fireEvent.timeUpdate(audio!);

    const fill = stopButton.querySelector("[data-progress]") as HTMLElement;
    expect(fill).toHaveAttribute("data-progress", "50");
    expect(fill).toHaveStyle({ width: "50%" });
    expect(fill.querySelectorAll(".rounded-sm")).toHaveLength(RADIO_WAVE_BAR_HEIGHTS.length);
  });
});

describe("CatchupSummary — rework", () => {
  // Saved defaults hide pits/flags; show every kind present.
  beforeEach(() => {
    useSettings.setState({ catchupSummaryDefaultFilters: [] });
  });

  const summary = {
    fromMs: 60_000,
    toMs: 420_000,
    events: [
      {
        id: "pit1",
        ms: 120_000,
        kind: "pit",
        payload: { driverNumber: 16, lapNumber: 12, pitDuration: 23.54 },
      },
      {
        id: "fl1",
        ms: 300_000,
        kind: "flag",
        payload: {
          flag: "YELLOW",
          message: "Yellow in sector 2",
          lapNumber: 15,
        },
      },
      {
        id: "pit2",
        ms: 302_000,
        kind: "pit",
        payload: { driverNumber: 1, lapNumber: 15, pitDuration: null },
      },
    ],
  } as unknown as CatchupSummaryData;

  it("shows the skipped lap range and groups events by lap", () => {
    render(
      <CatchupSummary
        summary={summary}
        drivers={drivers}
        onDismiss={vi.fn()}
      />,
    );
    expect(screen.getByText(/Lap 12–15 · 6 min/)).toBeInTheDocument();
    expect(screen.getByText("Lap 12")).toBeInTheDocument();
    expect(screen.getByText("23.5 stop")).toBeInTheDocument();
    const lap15Group = screen.getByText("Lap 15").parentElement;
    expect(lap15Group?.querySelectorAll("[data-commentary-row]")).toHaveLength(2);
  });

  it("jumps to just before an event and closes when its timestamp is clicked", () => {
    const onJump = vi.fn();
    const onDismiss = vi.fn();
    render(
      <CatchupSummary
        summary={summary}
        drivers={drivers}
        onDismiss={onDismiss}
        onJumpToSessionTime={onJump}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Replay from 02:00" }));
    expect(onJump).toHaveBeenCalledWith(115_000);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("renders plain timestamps without a jump handler", () => {
    render(
      <CatchupSummary
        summary={summary}
        drivers={drivers}
        onDismiss={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: /Replay from/ })).toBeNull();
    expect(screen.getByText("02:00")).toBeInTheDocument();
  });

  it("dismisses on Escape", () => {
    const onDismiss = vi.fn();
    render(
      <CatchupSummary
        summary={summary}
        drivers={drivers}
        onDismiss={onDismiss}
      />,
    );
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("filters rows by chip and keeps at least one kind active", () => {
    render(
      <CatchupSummary
        summary={summary}
        drivers={drivers}
        onDismiss={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "2 pit stops" }));
    expect(screen.queryByText("PIT")).toBeNull();
    expect(screen.getByText("Yellow in sector 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "2 pit stops" })).toHaveClass(
      "text-muted",
    );
    const flagChip = screen.getByRole("button", { name: "1 flag" });
    expect(flagChip).toHaveClass("bg-orange-tint", "text-orange-fg");
    fireEvent.click(flagChip);
    expect(flagChip).toHaveAttribute("aria-pressed", "true");
    expect(flagChip).toHaveClass("bg-orange-tint", "text-orange-fg");
  });
});

describe("CatchupSummary — placement", () => {
  it("is a centred modal that dismisses on backdrop click only", () => {
    const onDismiss = vi.fn();
    render(
      <CatchupSummary
        summary={
          {
            fromMs: 0,
            toMs: 120_000,
            events: [],
          } as unknown as CatchupSummaryData
        }
        drivers={drivers}
        onDismiss={onDismiss}
      />,
    );
    fireEvent.click(screen.getByRole("dialog"));
    expect(onDismiss).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("catchup-backdrop"));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

describe("CatchupSummary placement", () => {
  it("renders on document.body so ancestor transforms can't offset it", () => {
    const { container } = render(
      <div style={{ transform: "translateY(0px)" }}>
        <CatchupSummary
          summary={{ fromMs: 0, toMs: 45_000, events: [] } as unknown as CatchupSummaryData}
          drivers={[]}
          onDismiss={vi.fn()}
        />
      </div>,
    );
    const backdrop = screen.getByTestId("catchup-backdrop");
    expect(container.contains(backdrop)).toBe(false);
    expect(backdrop.parentElement).toBe(document.body);
  });
});
