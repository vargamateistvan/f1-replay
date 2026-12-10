import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CommentaryJumpButton } from "./CommentaryJumpButton";

describe("CommentaryJumpButton", () => {
  it("seeks to the event without triggering the row's own click", () => {
    const onJump = vi.fn();
    const onRowClick = vi.fn();
    render(
      <div onClick={onRowClick}>
        <CommentaryJumpButton ms={83_000} label="Safety car" onJump={onJump} />
      </div>,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Jump to Safety car at 01:23" }),
    );

    expect(onJump).toHaveBeenCalledWith(83_000);
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it("clamps pre-session events to the session start", () => {
    const onJump = vi.fn();
    render(
      <CommentaryJumpButton
        ms={-5_000}
        label="Pit exit open"
        onJump={onJump}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Jump to Pit exit open at 00:00" }),
    );

    expect(onJump).toHaveBeenCalledWith(0);
  });

  it("shows a compact hover tooltip with the seek time only", () => {
    render(
      <CommentaryJumpButton ms={83_000} label="Safety car" onJump={vi.fn()} />,
    );
    const button = screen.getByRole("button", { name: "Jump to Safety car at 01:23" });
    expect(button).toHaveAttribute("title", "Jump to 01:23");
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    fireEvent.mouseEnter(button);
    const tooltip = screen.getByRole("tooltip");
    expect(tooltip).toHaveTextContent("Jump to 01:23");
    expect(within(tooltip).queryByText("Safety car")).not.toBeInTheDocument();
  });
});
