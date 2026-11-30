import { describe, expect, it } from 'vitest'
import { formatPitDuration } from './pit'

describe('formatPitDuration', () => {
  it('formats pit-stop durations with milliseconds', () => {
    expect(formatPitDuration(2.456)).toBe('2:456')
    expect(formatPitDuration(12.345)).toBe('12:345')
  })

  it('formats longer stops with padded seconds and milliseconds', () => {
    expect(formatPitDuration(72.005)).toBe('1:12:005')
  })

  it('falls back for invalid values', () => {
    expect(formatPitDuration(null)).toBeNull()
    expect(formatPitDuration(Number.NaN)).toBeNull()
  })
})
