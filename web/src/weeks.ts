// Date math on YYYY-MM-DD strings in UTC. new Date('YYYY-MM-DD') parsed and
// then read with local getters shifts by a day west of UTC, so every read
// and write here goes through the UTC accessors.

const DAY_MS = 24 * 60 * 60 * 1000

function parse(date: string): Date {
  return new Date(`${date}T00:00:00Z`)
}

function format(d: Date): string {
  return d.toISOString().slice(0, 10)
}

export function addDays(date: string, days: number): string {
  return format(new Date(parse(date).getTime() + days * DAY_MS))
}

export function mondayOf(date: string): string {
  const daysSinceMonday = (parse(date).getUTCDay() + 6) % 7
  return addDays(date, -daysSinceMonday)
}

export function today(): string {
  const now = new Date()
  return format(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())))
}

export function formatWeek(monday: string): string {
  return parse(monday).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' })
}

// Over means strictly more allocated than available: 40 of 40 is full, not over.
// Zero capacity with any allocation is over.
export function isOverAllocated(allocated: number, capacity: number): boolean {
  return allocated > capacity
}

// Returns null when there is no capacity to divide by.
export function utilization(allocated: number, capacity: number): number | null {
  return capacity > 0 ? allocated / capacity : null
}
