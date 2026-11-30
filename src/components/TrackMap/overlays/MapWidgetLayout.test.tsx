import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MapWidget, MapWidgetGrid } from "./MapWidgetLayout";
import { useMapWidgetLayout } from "./useMapWidgetLayout";

function Example({ view = "2d", compact = false, twoWidgets = false, onControl }: { view?: "2d" | "3d"; compact?: boolean; twoWidgets?: boolean; onControl?: () => void }) {
  const layout = useMapWidgetLayout(view, compact);
  return (
    <div ref={layout.rootRef} data-testid="map">
      <button onClick={layout.reset}>Reset</button>
      <MapWidgetGrid layout={layout} />
      <MapWidget layout={layout} id="weather" label="weather"><span>Weather</span>{onControl && <button onClick={onControl}>Control</button>}</MapWidget>
      {twoWidgets && <MapWidget layout={layout} id="clock" label="clock"><span>Clock</span></MapWidget>}
    </div>
  );
}

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) };
}

function mockGeometry() {
  const root = screen.getByTestId("map");
  const widget = screen.getByText("Weather").parentElement!;
  vi.spyOn(root, "getBoundingClientRect").mockImplementation(() => rect(10, 20, 500, 300));
  vi.spyOn(widget, "getBoundingClientRect").mockImplementation(() => {
    const match = widget.style.transform.match(/translate\(([-.\d]+)px, ([-.\d]+)px\)/);
    return rect(110 + Number(match?.[1] ?? 0), 120 + Number(match?.[2] ?? 0), 100, 50);
  });
  return widget;
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("PointerEvent", MouseEvent);
  Object.defineProperty(HTMLElement.prototype, "setPointerCapture", { configurable: true, value: vi.fn() });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("map widget layout", () => {
  it("shows a grid during dragging, snaps to it, persists the position and resets it", () => {
    const { unmount } = render(<Example />);
    const widget = mockGeometry();
    const handle = screen.getByRole("group", { name: "Move weather" });
    expect(screen.queryByTestId("map-widget-grid")).not.toBeInTheDocument();
    fireEvent.pointerDown(handle, { button: 0, clientX: 120, clientY: 130 });
    expect(screen.queryByTestId("map-widget-grid")).not.toBeInTheDocument();
    fireEvent.pointerMove(handle, { clientX: 155, clientY: 181 });
    expect(screen.getByTestId("map-widget-grid")).toHaveStyle({ backgroundSize: "8px 8px" });
    expect(widget.style.transform).toBe("translate(36px, 52px)");
    fireEvent.pointerUp(handle);
    expect(screen.queryByTestId("map-widget-grid")).not.toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem("f1-replay:map-widgets:2d:desktop")!)).toEqual({ weather: { x: 0.34, y: 0.608 } });
    fireEvent.click(screen.getByText("Reset"));
    expect(widget.style.transform).toBe("translate(0px, 0px)");
    unmount();
    render(<Example />);
    expect(screen.getByRole("group", { name: "Move weather" })).toBeInTheDocument();
  });

  it("clamps dragging to the map and removes the grid on cancellation", () => {
    render(<Example />);
    const widget = mockGeometry();
    const handle = screen.getByRole("group", { name: "Move weather" });
    fireEvent.pointerDown(handle, { button: 0, clientX: 120, clientY: 130 });
    fireEvent.pointerMove(handle, { clientX: 1200, clientY: 1300 });
    expect(widget.style.transform).toBe("translate(300px, 150px)");
    fireEvent.pointerCancel(handle);
    expect(screen.queryByTestId("map-widget-grid")).not.toBeInTheDocument();
  });

  it("aligns different widgets to the same grid row", () => {
    render(<Example twoWidgets />);
    mockGeometry();
    const clock = screen.getByText("Clock").parentElement!;
    vi.spyOn(clock, "getBoundingClientRect").mockImplementation(() => {
      const match = clock.style.transform.match(/translate\(([-.\d]+)px, ([-.\d]+)px\)/);
      return rect(310 + Number(match?.[1] ?? 0), 120 + Number(match?.[2] ?? 0), 100, 50);
    });
    const weatherHandle = screen.getByRole("group", { name: "Move weather" });
    fireEvent.pointerDown(weatherHandle, { button: 0, clientX: 120, clientY: 130 });
    fireEvent.pointerMove(weatherHandle, { clientX: 120, clientY: 169 });
    fireEvent.pointerUp(weatherHandle);
    const clockHandle = screen.getByRole("group", { name: "Move clock" });
    fireEvent.pointerDown(clockHandle, { button: 0, clientX: 320, clientY: 130 });
    fireEvent.pointerMove(clockHandle, { clientX: 320, clientY: 168 });
    fireEvent.pointerUp(clockHandle);
    const positions = JSON.parse(localStorage.getItem("f1-replay:map-widgets:2d:desktop")!);
    expect(positions.weather.y).toBe(0.544);
    expect(positions.clock.y).toBe(positions.weather.y);
  });

  it("moves by keyboard and keeps desktop, compact and 3D layouts separate", () => {
    const { rerender } = render(<Example />);
    const widget = mockGeometry();
    fireEvent.keyDown(screen.getByRole("group", { name: "Move weather" }), { key: "ArrowRight" });
    expect(parseFloat(widget.style.transform.slice("translate(".length))).toBeCloseTo(12);
    expect(JSON.parse(localStorage.getItem("f1-replay:map-widgets:2d:desktop")!).weather.x).toBeCloseTo(0.28);
    fireEvent.keyDown(screen.getByRole("group", { name: "Move weather" }), { key: "ArrowRight" });
    expect(parseFloat(widget.style.transform.slice("translate(".length))).toBeCloseTo(20);
    rerender(<Example compact />);
    expect(widget.style.transform).toBe("translate(0px, 0px)");
    fireEvent.keyDown(screen.getByRole("group", { name: "Move weather" }), { key: "ArrowDown" });
    expect(localStorage.getItem("f1-replay:map-widgets:2d:compact")).not.toBeNull();
    rerender(<Example />);
    expect(parseFloat(widget.style.transform.slice("translate(".length))).toBeCloseTo(20);
    expect(localStorage.getItem("f1-replay:map-widgets:3d:desktop")).toBeNull();
  });

  it("keeps moved 3D widgets clear of the attribution area", () => {
    render(<Example view="3d" />);
    const widget = mockGeometry();
    const handle = screen.getByRole("group", { name: "Move weather" });
    fireEvent.pointerDown(handle, { button: 0, clientX: 120, clientY: 130 });
    fireEvent.pointerMove(handle, { clientX: 120, clientY: 1300 });
    expect(widget.style.transform).toBe("translate(4px, 114px)");
  });

  it("keeps widget controls clickable, but does not activate them after a drag", () => {
    const onControl = vi.fn();
    render(<Example onControl={onControl} />);
    mockGeometry();
    const button = screen.getByRole("button", { name: "Control" });
    fireEvent.pointerDown(button, { button: 0, clientX: 120, clientY: 130 });
    fireEvent.pointerMove(button, { clientX: 122, clientY: 132 });
    expect(screen.queryByTestId("map-widget-grid")).not.toBeInTheDocument();
    fireEvent.pointerUp(button);
    fireEvent.click(button, { detail: 1 });
    expect(onControl).toHaveBeenCalledOnce();
    fireEvent.pointerDown(button, { button: 0, clientX: 120, clientY: 130 });
    fireEvent.pointerMove(button, { clientX: 155, clientY: 181 });
    fireEvent.pointerUp(button);
    fireEvent.click(button, { detail: 1 });
    expect(onControl).toHaveBeenCalledOnce();
    fireEvent.keyDown(button, { key: "ArrowRight" });
    expect(JSON.parse(localStorage.getItem("f1-replay:map-widgets:2d:desktop")!).weather.x).toBe(0.34);
  });

  it("restores a saved layout after remount", () => {
    localStorage.setItem("f1-replay:map-widgets:2d:desktop", JSON.stringify({ weather: { x: 1, y: 1 } }));
    let notify: () => void = () => undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: ConstructorParameters<typeof ResizeObserver>[0]) { notify = () => callback([], this); }
      observe() {}
      unobserve() {}
      disconnect() {}
    });
    render(<Example />);
    const widget = mockGeometry();
    act(() => notify());
    expect(widget.style.transform).toBe("translate(300px, 150px)");
  });
});
