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

// The date picker works in local Dates at midnight; these convert at that
// boundary using local getters, so the picked day never shifts.
export function fromLocalDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function toLocalDate(date: string): Date {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function formatDay(date: string): string {
  return parse(date).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}
