import { describe, expect, it } from "vitest";
import {
  classifyDriverActions,
  driverActionAt,
  driverActionSegments,
  type DriverActionSample,
} from "./driverAction";

function sample(
  distM: number,
  throttle: number,
  brake: number,
  speed: number,
): DriverActionSample {
  return { distM, throttle, brake, speed };
}

describe("classifyDriverActions", () => {
  it("marks full throttle when speed is steady or rising", () => {
    expect(
      classifyDriverActions([
        sample(0, 100, 0, 300),
        sample(10, 98, 0, 300),
        sample(20, 100, 0, 301),
      ]),
    ).toEqual(["fullThrottle", "fullThrottle", "fullThrottle"]);
  });

  it("marks clipping only when full throttle loses more than 0.5 km/h", () => {
    expect(
      classifyDriverActions([
        sample(0, 100, 0, 320),
        sample(10, 100, 0, 319.5),
        sample(20, 100, 0, 318),
      ]),
    ).toEqual(["fullThrottle", "fullThrottle", "clipping"]);
  });

  it("lets any brake application replace throttle", () => {
    expect(
      classifyDriverActions([sample(0, 100, 0.1, 200)]),
    ).toEqual(["brake"]);
  });

  it("treats a lift before the brakes as coast and the lift after them as rolling", () => {
    expect(
      classifyDriverActions([
        sample(0, 100, 0, 280),
        sample(10, 0, 0, 270),
        sample(20, 0, 80, 180),
        sample(30, 0, 0, 160),
        sample(40, 1, 0, 155),
        sample(50, 40, 0, 150),
        sample(60, 0, 0, 148),
      ]),
    ).toEqual([
      "fullThrottle",
      "liftCoast",
      "brake",
      "rolling",
      "rolling",
      "partialThrottle",
      "liftCoast",
    ]);
  });

  it("counts throttle between off and full, with no brake, as partial", () => {
    expect(classifyDriverActions([sample(0, 50, 0, 120)])).toEqual([
      "partialThrottle",
    ]);
  });
});

describe("driverActionSegments", () => {
  it("merges a run of the same state up to the last sample", () => {
    expect(
      driverActionSegments([
        sample(0, 100, 0, 200),
        sample(50, 100, 0, 210),
        sample(80, 0, 40, 140),
        sample(100, 0, 20, 110),
      ]),
    ).toEqual([
      { state: "fullThrottle", startM: 0, endM: 80 },
      { state: "brake", startM: 80, endM: 100 },
    ]);
  });

  it("drops a span that does not move forward", () => {
    expect(
      driverActionSegments([
        sample(10, 100, 0, 200),
        sample(10, 0, 0, 200),
      ]),
    ).toEqual([]);
  });
});

describe("driverActionAt", () => {
  const segments = driverActionSegments([
    sample(0, 100, 0, 200),
    sample(40, 0, 50, 120),
    sample(70, 30, 0, 100),
  ]);

  it("returns the state that covers a distance, excluding the span's end", () => {
    expect(driverActionAt(segments, 0)).toBe("fullThrottle");
    expect(driverActionAt(segments, 39.9)).toBe("fullThrottle");
    expect(driverActionAt(segments, 40)).toBe("brake");
    expect(driverActionAt(segments, 69.9)).toBe("brake");
    expect(driverActionAt(segments, 70)).toBe("brake");
  });

  it("returns null outside the lap", () => {
    expect(driverActionAt(segments, -1)).toBeNull();
    expect(driverActionAt([], 0)).toBeNull();
  });
});
