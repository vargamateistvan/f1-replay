import { describe, expect, it } from 'vitest'
import { formatPitDuration } from './pit'

describe('formatPitDuration', () => {
  it('formats pit durations in seconds to one decimal place', () => {
    expect(formatPitDuration(2.456)).toBe('2.5')
    expect(formatPitDuration(12.345)).toBe('12.3')
    expect(formatPitDuration(22)).toBe('22.0')
    expect(formatPitDuration(0.123)).toBe('0.1')
    expect(formatPitDuration(-1)).toBe('0.0')
  })

  it('keeps longer stops in seconds', () => {
    expect(formatPitDuration(72.005)).toBe('72.0')
  })

  it('falls back for invalid values', () => {
    expect(formatPitDuration(null)).toBeNull()
    expect(formatPitDuration(Number.NaN)).toBeNull()
    expect(formatPitDuration(Number.POSITIVE_INFINITY)).toBeNull()
  })
})
