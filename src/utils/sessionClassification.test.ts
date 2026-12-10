import { describe, expect, it } from "vitest";
import type { Driver, SessionResult } from "@/api/types";
import {
  constructorSessionStandings,
  formatFinishingTime,
  raceGapToLeaderDisplay,
  raceIntervalToAhead,
} from "@/utils/sessionClassification";

const raceRow = (partial: Partial<SessionResult>): SessionResult =>
  ({
    dnf: false,
    dns: false,
    dsq: false,
    meeting_key: 1,
    session_key: 1,
    number_of_laps: 57,
    points: 0,
    ...partial,
  }) as SessionResult;

describe("formatFinishingTime", () => {
  it("formats without a leading zero on hours", () => {
    expect(formatFinishingTime(5504.742)).toBe("1:31:44:742");
    expect(formatFinishingTime([5041.25])).toBe("1:24:01:250");
  });
});

describe("raceIntervalToAhead", () => {
  it("subtracts consecutive leader gaps", () => {
    const sorted = [
      raceRow({ position: 1, driver_number: 1, gap_to_leader: 0, duration: 5504.742 }),
      raceRow({ position: 2, driver_number: 11, gap_to_leader: 22.457, duration: 5527.199 }),
      raceRow({ position: 3, driver_number: 55, gap_to_leader: 25.11, duration: 5529.852 }),
    ];
    expect(raceIntervalToAhead(sorted, 0)).toBeNull();
    expect(raceIntervalToAhead(sorted, 1)).toBe("+22.457");
    expect(raceIntervalToAhead(sorted, 2)).toBe("+2.653");
  });
});

describe("raceGapToLeaderDisplay", () => {
  it("omits the leader and formats strings", () => {
    expect(raceGapToLeaderDisplay(raceRow({ position: 1, gap_to_leader: 0 }))).toBeNull();
    expect(
      raceGapToLeaderDisplay(raceRow({ position: 2, gap_to_leader: "+1 LAP" })),
    ).toBe("+1 LAP");
  });
});

describe("constructorSessionStandings", () => {
  const drivers = [
    { driver_number: 1, team_name: "Red Bull Racing", team_colour: "3671C6" },
    { driver_number: 11, team_name: "Red Bull Racing", team_colour: "3671C6" },
    { driver_number: 16, team_name: "Ferrari", team_colour: "E8002D" },
  ] as Driver[];

  it("sums driver points per constructor", () => {
    const results = [
      raceRow({ position: 1, driver_number: 1, points: 25 }),
      raceRow({ position: 2, driver_number: 11, points: 18 }),
      raceRow({ position: 3, driver_number: 16, points: 15 }),
    ];
    expect(constructorSessionStandings(results, drivers, "Race")).toEqual([
      { position: 1, name: "Red Bull Racing", color: "3671C6", points: 43 },
      { position: 2, name: "Ferrari", color: "E8002D", points: 15 },
    ]);
  });
});