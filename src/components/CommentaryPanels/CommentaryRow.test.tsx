import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SAMPLE_DRIVER } from "../../../.storybook/fixtures";
import { CommentaryDriver, CommentaryRow } from "./CommentaryRow";

describe("CommentaryRow", () => {
  it("renders time, badge, title, meta and a jump button", () => {
    const onJump = vi.fn();
    const { container } = render(
      <CommentaryRow
        ms={83_000}
        badge={{ label: "Pit" }}
        accent="#ff8000"
        title="Pit stop"
        meta={<span>Stop 2.4</span>}
        jumpLabel="pit stop for NOR"
        onJump={onJump}
      />,
    );

    expect(screen.getByText("01:23")).toBeInTheDocument();
    expect(screen.getByText("Pit")).toHaveAttribute("data-commentary-badge");
    expect(screen.getByText("Stop 2.4")).toBeInTheDocument();
    expect(container.querySelector("[data-commentary-accent]")).toHaveStyle({
      backgroundColor: "rgb(255, 128, 0)",
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Jump to pit stop for NOR at 01:23" }),
    );
    expect(onJump).toHaveBeenCalledWith(83_000);
  });

  it("seeks from anywhere on a clickable row and dims upcoming items", () => {
    const onJump = vi.fn();
    render(
      <CommentaryRow
        ms={5_000}
        badge={{ label: "Lead" }}
        title="VER takes the lead"
        rowClickable
        upcoming
        onJump={onJump}
      />,
    );

    const row = screen.getByRole("button");
    expect(row).toHaveClass("opacity-50");
    fireEvent.click(screen.getByText("VER takes the lead"));
    expect(onJump).toHaveBeenCalledWith(5_000);
  });

  it("shows a driver profile and falls back when the photo or driver is missing", () => {
    const driver = { ...SAMPLE_DRIVER, team_colour: "3671C6", headshot_url: "https://example.test/driver.png" };
    const { rerender } = render(
      <CommentaryDriver driver={driver} driverNumber={7} showName showProfile />,
    );

    const photo = screen.getByRole("img", { name: "Alex Apex" });
    expect(photo).toHaveAttribute("src", driver.headshot_url);
    expect(photo.nextElementSibling).toHaveStyle({ background: "#3671C6" });
    expect(screen.getByText("APE")).toBeInTheDocument();
    expect(screen.getByText("Alex Apex")).toBeInTheDocument();

    fireEvent.error(photo);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getAllByText("APE").some((el) => !el.closest("[aria-hidden]"))).toBe(true);

    rerender(<CommentaryDriver driverNumber={44} showProfile />);
    const number = screen.getByText("44");
    expect(number.previousElementSibling).toHaveStyle({ background: "#888888" });
  });
});
