import { useState } from 'react'
import { ChevronLeftIcon, ChevronRightIcon, MoonIcon, SunIcon } from 'lucide-react'
import { CapacityGrid } from './CapacityGrid'
import { WeekRangePicker, type WeekRange } from './WeekRangePicker'
import { addDays, mondayOf, today } from './weeks'
import { applyTheme, initialTheme, type Theme } from './theme'
import { Button } from '@/components/ui/button'

// Opens on the weeks the hand-made seed rows cover.
const INITIAL_FROM = '2025-12-29'
const INITIAL_WEEKS = 8
const DAY_MS = 86_400_000

function weeksFrom(monday: string, weeks: number): WeekRange {
  return { from: monday, to: addDays(monday, weeks * 7 - 1) }
}

export function App() {
  const [range, setRange] = useState<WeekRange>(weeksFrom(INITIAL_FROM, INITIAL_WEEKS))
  const [theme, setTheme] = useState<Theme>(initialTheme)

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    applyTheme(next)
    setTheme(next)
  }

  const shift = (weeks: number) => setRange((r) => ({ from: addDays(r.from, weeks * 7), to: addDays(r.to, weeks * 7) }))
  const weekCount = Math.round((Date.parse(range.to) - Date.parse(range.from) + DAY_MS) / (7 * DAY_MS))

  return (
    <main className="flex min-h-dvh flex-col gap-4 p-4 sm:p-6 lg:h-dvh lg:overflow-hidden">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-semibold">Team capacity</h1>
          <p className="text-sm text-muted-foreground">
            Hours allocated / capacity per week, counting weekdays only. Click weekly hours to edit.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-muted-foreground">
            {weekCount} {weekCount === 1 ? 'week' : 'weeks'}, Monday to Sunday
          </p>
          <WeekRangePicker value={range} onChange={setRange} />
          <div className="flex gap-1">
            <Button variant="outline" size="icon" onClick={() => shift(-1)} aria-label="Previous week">
              <ChevronLeftIcon />
            </Button>
            <Button variant="outline" onClick={() => setRange(weeksFrom(mondayOf(today()), weekCount))}>
              This week
            </Button>
            <Button variant="outline" size="icon" onClick={() => shift(1)} aria-label="Next week">
              <ChevronRightIcon />
            </Button>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
          </Button>
        </div>
      </header>

      <CapacityGrid from={range.from} to={range.to} />
    </main>
  )
}
