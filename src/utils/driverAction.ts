import {
  DRIVER_ACTION_BRAKE_MIN,
  DRIVER_ACTION_CLIP_DROP_KMH,
  DRIVER_ACTION_FULL_THROTTLE,
  DRIVER_ACTION_THROTTLE_OFF,
} from "@/constants";

/** What the driver is doing at one telemetry sample. */
export const DRIVER_ACTION_STATES = [
  "fullThrottle",
  "clipping",
  "liftCoast",
  "rolling",
  "brake",
  "partialThrottle",
] as const;

export type DriverActionState = (typeof DRIVER_ACTION_STATES)[number];

export interface DriverActionSample {
  distM: number;
  speed: number;
  throttle: number;
  brake: number;
}

export interface DriverActionSegment {
  state: DriverActionState;
  startM: number;
  endM: number;
}

/**
 * Classifies each sample the way a lap state chart does.
 * Brake wins over the pedal. Full throttle with a falling speed is clipping
 * (a depleted battery). Off-throttle before the brakes is lift and coast;
 * off-throttle immediately after the brakes, until the pedal returns, is rolling.
 */
export function classifyDriverActions(
  samples: readonly DriverActionSample[],
): DriverActionState[] {
  const states: DriverActionState[] = [];
  let afterBrake = false;

  for (let i = 0; i < samples.length; i++) {
    const sample = samples[i]!;
    if (sample.brake > DRIVER_ACTION_BRAKE_MIN) {
      states.push("brake");
      afterBrake = true;
      continue;
    }

    if (sample.throttle >= DRIVER_ACTION_FULL_THROTTLE) {
      const previous = samples[i - 1];
      const clipping =
        previous != null &&
        previous.speed - sample.speed > DRIVER_ACTION_CLIP_DROP_KMH;
      states.push(clipping ? "clipping" : "fullThrottle");
      afterBrake = false;
      continue;
    }

    if (sample.throttle <= DRIVER_ACTION_THROTTLE_OFF) {
      states.push(afterBrake ? "rolling" : "liftCoast");
      continue;
    }

    states.push("partialThrottle");
    afterBrake = false;
  }

  return states;
}

/** Collapses consecutive samples of the same state into distance spans. */
export function driverActionSegments(
  samples: readonly DriverActionSample[],
): DriverActionSegment[] {
  const states = classifyDriverActions(samples);
  const segments: DriverActionSegment[] = [];

  for (let i = 0; i < samples.length - 1; i++) {
    const state = states[i]!;
    const startM = samples[i]!.distM;
    const endM = samples[i + 1]!.distM;
    if (endM <= startM) continue;

    const last = segments[segments.length - 1];
    if (last && last.state === state && last.endM === startM) {
      last.endM = endM;
    } else {
      segments.push({ state, startM, endM });
    }
  }

  return segments;
}

/** State in effect at a distance. The span's end belongs to the next state. */
export function driverActionAt(
  segments: readonly DriverActionSegment[],
  distM: number,
): DriverActionState | null {
  for (const segment of segments) {
    if (distM >= segment.startM && distM < segment.endM) return segment.state;
  }
  const last = segments[segments.length - 1];
  if (last && distM === last.endM) return last.state;
  return null;
}
