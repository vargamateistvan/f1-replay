import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { DriverActionChart } from "./DriverActionChart";
import type { DriverActionSample } from "@/utils/driverAction";

function sample(
  distM: number,
  throttle: number,
  brake: number,
  speed: number,
): DriverActionSample {
  return { distM, throttle, brake, speed };
}

const lanes = [
  {
    label: "ANT",
    color: "#39b54a",
    samples: [
      sample(0, 100, 0, 300),
      sample(100, 100, 0, 305),
      sample(180, 0, 60, 140),
      sample(240, 0, 0, 120),
      sample(300, 40, 0, 130),
      sample(360, 100, 0, 160),
    ],
  },
];

describe("DriverActionChart", () => {
  it("draws a driver's action band and the state legend", () => {
    const { container } = render(
      <DriverActionChart
        lanes={lanes}
        xData={[0, 100, 200, 360]}
        cornerMarkers={[{ label: "T4", distance: 150 }]}
        distanceUnit="m"
        distanceScale={1}
      />,
    );

    expect(screen.getByRole("heading", { name: "State" })).toBeInTheDocument();
    expect(screen.getAllByText("ANT").length).toBeGreaterThan(0);
    expect(screen.getByText("Full throttle")).toBeInTheDocument();
    expect(screen.getByText("Clipping")).toBeInTheDocument();
    expect(screen.getByText("Lift & coast")).toBeInTheDocument();
    expect(screen.getByText("Brake")).toBeInTheDocument();
    expect(screen.getByText("T4")).toBeInTheDocument();
    expect(container.querySelector('[data-state="brake"]')).not.toBeNull();
    expect(container.querySelector('[data-state="fullThrottle"]')).not.toBeNull();
    expect(container.querySelector('[data-state="rolling"]')).not.toBeNull();
    expect(container.querySelector('[data-state="partialThrottle"]')).not.toBeNull();
  });

  it("reads the state under the cursor back to the shared hover", () => {
    const seen: Array<number | null> = [];
    render(
      <DriverActionChart
        lanes={lanes}
        xData={[0, 360]}
        onHoverX={(value) => seen.push(value)}
      />,
    );

    const plot = screen.getByTitle(/drag to zoom/i);
    plot.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        width: 360,
        height: 28,
        right: 360,
        bottom: 28,
        x: 0,
        y: 0,
        toJSON() {
          return {};
        },
      }) as DOMRect;
    fireEvent.pointerMove(plot, { clientX: 180, clientY: 10 });
    expect(seen.at(-1)).toBeCloseTo(180);
  });
});
