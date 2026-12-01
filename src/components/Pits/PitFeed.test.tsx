import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Driver, Pit, Stint } from "@/api/types";
import type { PitBattle } from "@/utils/undercut";
import { PitFeed } from "./PitFeed";

const drivers: Driver[] = [
  {
    driver_number: 1,
    broadcast_name: "M VERSTAPPEN",
    full_name: "Max Verstappen",
    name_acronym: "VER",
    team_name: "Red Bull Racing",
    team_colour: "3671C6",
    first_name: "Max",
    last_name: "Verstappen",
    headshot_url: null,
    country_code: "NED",
    session_key: 1,
    meeting_key: 1,
  },
];

const pits: Pit[] = [
  {
    date: "2024-01-01T00:10:00Z",
    driver_number: 1,
    lap_number: 10,
    meeting_key: 1,
    stop_duration: 2.5,
    lane_duration: 22,
    pit_duration: null,
    session_key: 1,
  },
];

const stints: Stint[] = [
  {
    compound: "MEDIUM",
    driver_number: 1,
    lap_end: 10,
    lap_start: 1,
    meeting_key: 1,
    session_key: 1,
    stint_number: 1,
    tyre_age_at_start: 0,
  },
  {
    compound: "SOFT",
    driver_number: 1,
    lap_end: 20,
    lap_start: 11,
    meeting_key: 1,
    session_key: 1,
    stint_number: 2,
    tyre_age_at_start: 2,
  },
];

function renderPitFeed(feedStints: Stint[], onJump?: (ms: number) => void) {
  render(
    <PitFeed
      entries={pits}
      stints={feedStints}
      drivers={drivers}
      sessionTimeMs={0}
      sessionStartMs={Date.parse("2024-01-01T00:00:00Z")}
      showAllItems
      sessionType="Race"
      onJump={onJump}
    />,
  );
}

describe("PitFeed", () => {
  it("shows the leaderboard tyre badge for the stint after each stop", () => {
    renderPitFeed(stints);

    expect(screen.getByText("Stop 2.5")).toBeInTheDocument();
    expect(screen.getByText("Lane 22.0")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
    expect(screen.getByText("S")).toBeInTheDocument();
    expect(screen.getByTitle("SOFT · 2 laps old")).toBeInTheDocument();
    expect(screen.queryByText("M")).not.toBeInTheDocument();
  });

  it("omits tyre details when no following stint is available", () => {
    renderPitFeed(stints.slice(0, 1));

    expect(screen.queryByTitle(/lap.*old/)).not.toBeInTheDocument();
  });

  it("seeks to the pit stop from its link button", () => {
    const onJump = vi.fn();
    renderPitFeed(stints, onJump);

    fireEvent.click(
      screen.getByRole("button", { name: "Jump to pit stop for VER at 10:00" }),
    );

    expect(onJump).toHaveBeenCalledWith(600_000);
  });

  it("hides the link button when no jump handler is given", () => {
    renderPitFeed(stints);

    expect(
      screen.queryByRole("button", { name: /Jump to/ }),
    ).not.toBeInTheDocument();
  });

  it("removes standalone feed spacing and borders when embedded", () => {
    render(
      <PitFeed
        entries={pits}
        stints={stints}
        drivers={drivers}
        sessionTimeMs={0}
        sessionStartMs={Date.parse("2024-01-01T00:00:00Z")}
        showAllItems
        compact
        showLapHeaders={false}
        embedded
      />,
    );

    const row = screen.getByText("VER").closest("[data-commentary-row]");
    expect(row).not.toBeNull();
    expect(row?.closest(".panel-scroll")).toBeNull();
    expect(row?.parentElement?.parentElement).not.toHaveClass("border");
  });
});

describe("PitFeed pit battles", () => {
  const battle: PitBattle = {
    id: "pit-battle-1-16-10",
    kind: "undercut",
    attacker: 1,
    defender: 16,
    firstStopper: 1,
    firstStopLap: 10,
    firstStopMs: 600_000,
    attackerDeficitS: 1.5,
    rivalStopLap: null,
    status: "pending",
    attackerAheadAfter: null,
    attackerGainS: null,
    resolvedMs: null,
    neutralised: false,
  };

  function renderWith(pitBattles: PitBattle[]) {
    render(
      <PitFeed
        entries={pits}
        pitBattles={pitBattles}
        stints={stints}
        drivers={drivers}
        sessionTimeMs={0}
        sessionStartMs={Date.parse("2024-01-01T00:00:00Z")}
        showAllItems
        sessionType="Race"
      />,
    );
  }

  it("shows a pending undercut on the first stopper's row", () => {
    renderWith([battle]);
    expect(screen.getByText("Undercut on")).toBeInTheDocument();
    expect(screen.getByText("16 still out")).toBeInTheDocument();
  });

  it("headlines the outcome and the seconds gained once resolved", () => {
    renderWith([
      {
        ...battle,
        status: "resolved",
        rivalStopLap: 11,
        attackerAheadAfter: true,
        attackerGainS: 2.3,
        resolvedMs: 720_000,
        neutralised: true,
      },
    ]);
    expect(screen.getByText("Undercut worked")).toBeInTheDocument();
    expect(screen.getByText("+2.3 s")).toBeInTheDocument();
    expect(screen.getByText("SC/VSC")).toBeInTheDocument();
  });
});
