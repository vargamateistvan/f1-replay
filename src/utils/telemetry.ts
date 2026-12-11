import type { TelemetrySample } from '@/hooks/useCarDataForLap'

/** Interpolate telemetry at a lap-relative time (seconds from lap start). */
export function interpolateTelemetryAtTime(
  samples: TelemetrySample[],
  timeS: number,
): TelemetrySample | null {
  if (samples.length === 0) return null
  const last = samples[samples.length - 1]!
  if (timeS >= last.timeS) return last
  const first = samples[0]!
  if (timeS <= first.timeS) return first

  let lo = 0
  let hi = samples.length - 1
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (samples[mid]!.timeS < timeS) lo = mid + 1
    else hi = mid
  }

  const right = samples[lo]!
  const left = samples[Math.max(0, lo - 1)]!
  const span = Math.max(1e-6, right.timeS - left.timeS)
  const alpha = Math.max(0, Math.min(1, (timeS - left.timeS) / span))
  const lerp = (a: number, b: number) => a + (b - a) * alpha

  return {
    distM: lerp(left.distM, right.distM),
    timeS: lerp(left.timeS, right.timeS),
    speed: lerp(left.speed, right.speed),
    throttle: lerp(left.throttle, right.throttle),
    brake: lerp(left.brake, right.brake),
    rpm: lerp(left.rpm, right.rpm),
    gear: Math.round(lerp(left.gear, right.gear)),
    drs: lerp(left.drs, right.drs),
  }
}

/** Map distance along the lap to lap-relative time (seconds). */
export function timeSForDistM(
  samples: TelemetrySample[],
  targetDistM: number,
): number | null {
  if (samples.length === 0) return null
  const last = samples[samples.length - 1]!
  if (targetDistM >= last.distM) return last.timeS
  if (targetDistM <= samples[0]!.distM) return samples[0]!.timeS

  let lo = 0
  let hi = samples.length - 1
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (samples[mid]!.distM < targetDistM) lo = mid + 1
    else hi = mid
  }

  const right = samples[lo]!
  const left = samples[Math.max(0, lo - 1)]!
  const span = Math.max(1e-6, right.distM - left.distM)
  const alpha = Math.max(0, Math.min(1, (targetDistM - left.distM) / span))
  return left.timeS + (right.timeS - left.timeS) * alpha
}

export function lapDurationSeconds(samples: TelemetrySample[]): number {
  if (samples.length === 0) return 0
  return samples[samples.length - 1]!.timeS
}

// Resample `other`'s samples onto `ref`'s distance axis via linear interpolation,
// so two laps sampled at different points can be compared point-for-point.
export function resampleToAxis(ref: TelemetrySample[], other: TelemetrySample[]): TelemetrySample[] {
  if (other.length === 0) return []
  const maxDist = other[other.length - 1]!.distM
  return ref.map((r) => {
    const d = Math.min(r.distM, maxDist)
    let lo = 0, hi = other.length - 1
    while (lo < hi - 1) {
      const mid = (lo + hi) >>> 1
      if (other[mid]!.distM <= d) lo = mid; else hi = mid
    }
    const a = other[lo]!, b = other[hi]!
    const alpha = b.distM === a.distM ? 0 : (d - a.distM) / (b.distM - a.distM)
    const lerp = (av: number, bv: number) => av + (bv - av) * alpha
    return {
      distM: r.distM,
      timeS: lerp(a.timeS, b.timeS),
      speed: lerp(a.speed, b.speed),
      throttle: lerp(a.throttle, b.throttle),
      brake: lerp(a.brake, b.brake),
      rpm: lerp(a.rpm, b.rpm),
      gear: Math.round(lerp(a.gear, b.gear)),
      drs: lerp(a.drs, b.drs),
    }
  })
}

// Δ time of `other` (already resampled onto ref's axis) vs `ref` at each point.
// Positive = `other` reached that distance sooner, i.e. `other` is ahead.
export function computeDelta(ref: TelemetrySample[], other: TelemetrySample[]): number[] {
  return ref.map((s, i) => s.timeS - (other[i]?.timeS ?? s.timeS))
}

// Centred moving-average low-pass for noisy traces (speed/throttle/brake/RPM).
export function smooth(values: number[], window = 5): number[] {
  if (values.length === 0) return values
  const half = Math.floor(window / 2)
  const out = new Array<number>(values.length)
  for (let i = 0; i < values.length; i++) {
    let sum = 0, cnt = 0
    for (let j = i - half; j <= i + half; j++) {
      if (j >= 0 && j < values.length) { sum += values[j]!; cnt++ }
    }
    out[i] = sum / cnt
  }
  return out
}
