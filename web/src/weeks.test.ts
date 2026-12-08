import { describe, expect, it } from 'vitest'
import { formatDay, fromLocalDate, toLocalDate } from './weeks'

describe('date picker boundary', () => {
  it.each(['2026-01-05', '2025-12-31', '2026-03-29', '2026-10-25', '2024-02-29'])(
    'round-trips %s through a local Date without shifting a day',
    (date) => {
      expect(fromLocalDate(toLocalDate(date))).toBe(date)
    },
  )

  it('reads the local calendar day, not the UTC one', () => {
    // 23:30 local on 5 January is already 6 January in UTC east of Greenwich
    // and still 5 January west of it; the picked day is what the user saw.
    expect(fromLocalDate(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05')
    expect(fromLocalDate(new Date(2026, 0, 5, 0, 15))).toBe('2026-01-05')
  })

  it('formats the day of the string itself, whatever the time zone', () => {
    expect(formatDay('2026-01-05')).toBe(new Date(Date.UTC(2026, 0, 5)).toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }))
    expect(formatDay('2026-01-05')).toContain('2026')
  })
})
