import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { EventToastStack } from "@/components/EventToast/EventToastStack";
import type { Driver } from "@/api/types";
import type { ActiveToast } from "@/hooks/useEventToasts";

const drivers: Driver[] = [
  {
    driver_number: 1,
    name_acronym: "VER",
    full_name: "Max Verstappen",
    team_colour: "3671C6",
  },
] as unknown as Driver[];

describe("EventToastStack", () => {
  it.each([
    ["radio", { driverNumber: 1, recordingUrl: "", lapNumber: null }, "bg-surface/70"],
    ["flag", { flag: "YELLOW", message: "Yellow flag", lapNumber: 2 }, "bg-surface/70"],
    ["investigation", { flag: "", message: "Investigation", lapNumber: 2 }, "bg-surface/70"],
    ["penalty", { flag: "", message: "Penalty", lapNumber: 2 }, "bg-surface/70"],
    ["overtake", { overtaking: 1, overtaken: 2, position: 1 }, "bg-surface/70"],
    ["pit", { driverNumber: 1, lapNumber: 2, pitDuration: 20 }, "bg-surface/70"],
    ["undercut", { kind: "undercut", attacker: 1, defender: 2, firstStopLap: 2, attackerAheadAfter: true, attackerGainS: 1, neutralised: false }, "bg-surface/70"],
    ["fastest_lap", { driverNumber: 1, lapNumber: 2, lapTime: 90 }, "bg-purple-tint/70"],
  ] as const)("uses a translucent background for %s notifications", (kind, payload, background) => {
    const { container } = render(
      <EventToastStack
        toasts={[{
          addedAt: Date.now(),
          event: { id: kind, ms: 1000, kind, priority: "high", payload },
        } as ActiveToast]}
        drivers={drivers}
        onDismiss={vi.fn()}
      />,
    );
    const card = container.querySelector(`.${background.replace("/", "\\/")}`);
    expect(card).toHaveClass(background, "backdrop-blur-sm");
  });

  it("returns null with no toasts", () => {
    const { container } = render(
      <EventToastStack toasts={[]} drivers={drivers} onDismiss={vi.fn()} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders a flag toast and dismisses it", () => {
    const onDismiss = vi.fn();
    render(
      <EventToastStack
        toasts={
          [
            {
              addedAt: Date.now(),
              event: {
                id: "flag-1",
                ms: 1000,
                kind: "flag",
                priority: "high",
                payload: {
                  flag: "YELLOW",
                  message: "Yellow flag sector 2",
                  lapNumber: 2,
                },
              },
            },
          ] as ActiveToast[]
        }
        drivers={drivers}
        onDismiss={onDismiss}
      />,
    );

    expect(screen.getByText("YELLOW")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onDismiss).toHaveBeenCalledWith("flag-1");
  });

  it("places overlay notifications in the track-map corner", () => {
    render(
      <EventToastStack
        toasts={
          [
            {
              addedAt: Date.now(),
              event: {
                id: "flag-2",
                ms: 1000,
                kind: "flag",
                priority: "high",
                payload: {
                  flag: "RED",
                  message: "Red flag",
                  lapNumber: 3,
                },
              },
            },
          ] as ActiveToast[]
        }
        drivers={drivers}
        onDismiss={vi.fn()}
        layout="overlay"
      />,
    );

    expect(
      screen.getByRole("region", { name: "Live race notifications" }),
    ).toHaveClass(
      "right-2",
      "top-2",
    );
  });

  it.each([
    ["single-row", "md:top-12"],
    ["expanded", "md:top-28"],
  ] as const)("positions notifications below %s map controls", (mapControls, offset) => {
    render(
      <EventToastStack
        toasts={[{
          addedAt: Date.now(),
          event: {
            id: "flag",
            ms: 1000,
            kind: "flag",
            priority: "high",
            payload: { flag: "YELLOW", message: "Yellow flag", lapNumber: 2 },
          },
        }]}
        drivers={drivers}
        onDismiss={vi.fn()}
        mapControls={mapControls}
      />,
    );
    expect(screen.getByRole("region", { name: "Live race notifications" }))
      .toHaveClass("top-2", offset);
  });

  it("shows pit duration and tyre data inline with the driver", () => {
    render(
      <EventToastStack
        toasts={
          [
            {
              addedAt: Date.now(),
              event: {
                id: "pit-1",
                ms: 1000,
                kind: "pit",
                priority: "high",
                payload: {
                  driverNumber: 1,
                  lapNumber: 16,
                  pitDuration: 27.5,
                  tyreOff: { compound: "HARD", age: 6 },
                  tyreOn: null,
                },
              },
            },
          ] as ActiveToast[]
        }
        drivers={drivers}
        onDismiss={vi.fn()}
      />,
    );

    const tyre = screen.getByRole("img", { name: "Off: Hard after 6 laps" });
    const details = screen.getByText("VER").parentElement;

    expect(screen.getByText("Pit · L16")).toBeInTheDocument();
    expect(details).toHaveTextContent("27:500");
    expect(details).toContainElement(tyre);
    expect(details).toHaveClass("whitespace-nowrap");
    expect(tyre.parentElement).toBe(details);
  });

  it("renders radio toast and toggles play/stop", () => {
    render(
      <EventToastStack
        toasts={
          [
            {
              addedAt: Date.now(),
              event: {
                id: "radio-1",
                ms: 1000,
                kind: "radio",
                priority: "high",
                payload: {
                  driverNumber: 1,
                  recordingUrl: "https://example.com/radio.mp3",
                },
              },
            },
          ] as ActiveToast[]
        }
        drivers={drivers}
        onDismiss={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
  });
});
