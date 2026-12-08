// How loaded a person is in one week. The server owns the numbers; these
// rules only decide how a cell reads.

export type Load = 'over' | 'full' | 'ok' | 'empty'

// Over means strictly more allocated than available: 40 of 40 is full, not over.
// Zero capacity with any allocation is over.
export function isOverAllocated(allocated: number, capacity: number): boolean {
  return allocated > capacity
}

// Returns null when there is no capacity to divide by.
export function utilization(allocated: number, capacity: number): number | null {
  return capacity > 0 ? allocated / capacity : null
}

const FULL_AT = 0.9

export function loadLevel(allocated: number, capacity: number): Load {
  if (isOverAllocated(allocated, capacity)) return 'over'
  if (allocated === 0) return 'empty'
  const ratio = utilization(allocated, capacity)
  return ratio !== null && ratio >= FULL_AT ? 'full' : 'ok'
}

export const loadStyles: Record<Load, string> = {
  over: 'bg-destructive/15 font-semibold text-destructive',
  full: 'bg-amber-500/15',
  ok: '',
  empty: 'text-muted-foreground/60',
}
