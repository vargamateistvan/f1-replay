import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { KeyMoments } from "@/components/KeyMoments/KeyMoments";
import type { Lap } from "@/api/types";
import { SAMPLE_DRIVER } from "../../../.storybook/fixtures";
import { buildKeyMoments } from "@/components/CommentaryPanels/keyMoments";

describe("KeyMoments", () => {
  it("shows driver profiles for generated moments and keeps the rows seekable", () => {
    const driver = { ...SAMPLE_DRIVER, headshot_url: "https://example.test/driver.png" };
    const moments = buildKeyMoments(
      [{ ms: 0, num: 1, position: 1 }, { ms: 10_000, num: 7, position: 1 }],
      [{
        id: "fastest",
        ms: 20_000,
        kind: "fastest_lap",
        priority: "low",
        payload: { driverNumber: 44, lapNumber: 2, lapTime: 90 },
      }], [], [driver], 0,
    );
    const onJump = vi.fn();
    render(
      <KeyMoments moments={moments} drivers={[driver]} sessionTimeMs={20_000} onJump={onJump} />,
    );
    const photo = screen.getByRole("img", { name: "Alex Apex" });
    expect(photo.nextElementSibling).toHaveStyle({ background: `#${driver.team_colour}` });
    fireEvent.click(screen.getByText("APE takes lead"));
    expect(onJump).toHaveBeenCalledWith(10_000);
    const fastest = screen.getByText("Fastest: 44");
    expect(fastest.previousElementSibling).toHaveStyle({ background: "#888888" });
    fireEvent.click(fastest);
    expect(onJump).toHaveBeenCalledWith(20_000);
  });

  it("covers empty state and jump interactions", () => {
    const onJump = vi.fn();
    const sessionStartMs = Date.parse("2024-01-01T00:00:00.000Z");
    const laps: Lap[] = [
      {
        lap_number: 1,
        date_start: "2024-01-01T00:00:00.000Z",
      },
      {
        lap_number: 2,
        date_start: "2024-01-01T00:00:20.000Z",
      },
    ] as Lap[];
    const { rerender } = render(
      <KeyMoments
        moments={[]}
        laps={[]}
        sessionStartMs={0}
        sessionTimeMs={0}
        onJump={onJump}
      />,
    );
    expect(
      screen.getByText(
        "No key moments yet — scrub forward or select a session",
      ),
    ).toBeInTheDocument();

    rerender(
      <KeyMoments
        moments={[
          {
            ms: 10_000,
            kind: "lead_change",
            label: "VER takes the lead",
            sublabel: "+0.220",
            color: "#e8002d",
          },
          {
            ms: 30_000,
            kind: "vsc",
            label: "VSC deployed",
            color: "#f5a623",
          },
        ]}
        laps={laps}
        sessionStartMs={sessionStartMs}
        sessionTimeMs={20_000}
        onJump={onJump}
      />,
    );

    expect(screen.getAllByText("Lap 1").length).toBeGreaterThan(0);
    expect(screen.queryByText("Lap 2")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("VER takes the lead"));
    expect(onJump).toHaveBeenCalledWith(10_000);
    expect(screen.getByText("+0.220")).toBeInTheDocument();
    expect(screen.queryByText("VSC")).not.toBeInTheDocument();
    expect(screen.queryByText("VSC deployed")).not.toBeInTheDocument();
  });

  it("groups practice key moments under one session header", () => {
    const onJump = vi.fn();
    const sessionStartMs = Date.parse("2024-01-01T00:00:00.000Z");
    const laps: Lap[] = [
      {
        lap_number: 1,
        date_start: "2024-01-01T00:00:00.000Z",
      },
      {
        lap_number: 2,
        date_start: "2024-01-01T00:01:00.000Z",
      },
    ] as Lap[];

    render(
      <KeyMoments
        moments={[
          {
            ms: 10_000,
            kind: "lead_change",
            label: "VER takes the lead",
            color: "#e8002d",
          },
          {
            ms: 70_000,
            kind: "vsc",
            label: "VSC deployed",
            color: "#f5a623",
          },
        ]}
        laps={laps}
        sessionType="Practice 3"
        sessionStartMs={sessionStartMs}
        sessionTimeMs={90_000}
        onJump={onJump}
      />,
    );

    expect(screen.getAllByText("Session")).toHaveLength(1);
    expect(screen.queryByText("Lap 1")).not.toBeInTheDocument();
    expect(screen.queryByText("Lap 2")).not.toBeInTheDocument();
  });
});
