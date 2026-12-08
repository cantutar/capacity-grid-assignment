import { describe, expect, it } from 'vitest'
import { isOverAllocated, loadLevel, utilization } from './load'
import { addDays, mondayOf } from './weeks'

describe('week math on date strings', () => {
  it.each([
    ['2026-01-05', '2026-01-05'],
    ['2026-01-07', '2026-01-05'],
    ['2026-01-11', '2026-01-05'],
    ['2026-01-04', '2025-12-29'],
  ])('mondayOf(%s) is %s', (date, monday) => {
    expect(mondayOf(date)).toBe(monday)
  })

  it('crosses month, year and DST boundaries without drifting a day', () => {
    expect(addDays('2025-12-29', 7)).toBe('2026-01-05')
    expect(addDays('2026-03-23', 7)).toBe('2026-03-30')
    expect(addDays('2026-10-19', 14)).toBe('2026-11-02')
    expect(addDays('2026-01-05', -7)).toBe('2025-12-29')
  })
})

describe('over-allocation', () => {
  it('treats exactly full as not over', () => {
    expect(isOverAllocated(40, 40)).toBe(false)
    expect(isOverAllocated(45, 40)).toBe(true)
  })

  it('treats any allocation on zero capacity as over, without dividing by zero', () => {
    expect(isOverAllocated(20, 0)).toBe(true)
    expect(isOverAllocated(0, 0)).toBe(false)
    expect(utilization(20, 0)).toBeNull()
    expect(utilization(30, 40)).toBe(0.75)
  })

  it.each([
    [45, 40, 'over'],
    [20, 0, 'over'],
    [40, 40, 'full'],
    [36, 40, 'full'],
    [35, 40, 'ok'],
    [0, 40, 'empty'],
    [0, 0, 'empty'],
  ] as const)('loadLevel(%d, %d) is %s', (allocated, capacity, level) => {
    expect(loadLevel(allocated, capacity)).toBe(level)
  })
})
