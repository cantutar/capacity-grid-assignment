import { useState } from 'react'
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { CapacityGrid } from './CapacityGrid'
import { loadStyles, type Load } from './load'
import { addDays, mondayOf, today } from './weeks'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

// Opens on the weeks the hand-made seed rows cover.
const INITIAL_FROM = '2025-12-29'
const INITIAL_WEEKS = 4
const DAY_MS = 86_400_000

type Range = { from: string; to: string }

function weeksFrom(monday: string, weeks: number): Range {
  return { from: monday, to: addDays(monday, weeks * 7 - 1) }
}

// Moving from past to keeps the range valid by making it a single week.
function withFrom(r: Range, from: string): Range {
  return { from, to: from > r.to ? addDays(from, 6) : r.to }
}

const legend: { level: Load; label: string }[] = [
  { level: 'over', label: 'Over capacity' },
  { level: 'full', label: '90% or more' },
  { level: 'ok', label: 'Under 90%' },
  { level: 'empty', label: 'Nothing allocated' },
]

export function App() {
  const [range, setRange] = useState<Range>(weeksFrom(INITIAL_FROM, INITIAL_WEEKS))

  const shift = (weeks: number) => setRange((r) => ({ from: addDays(r.from, weeks * 7), to: addDays(r.to, weeks * 7) }))
  const weekCount = Math.round((Date.parse(range.to) - Date.parse(range.from) + DAY_MS) / (7 * DAY_MS))

  return (
    <main className="flex flex-col gap-4 p-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold">Team capacity</h1>
        <p className="text-sm text-muted-foreground">
          Hours allocated / capacity per week, counting weekdays only. Click weekly hours to edit.
        </p>
      </header>

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex gap-1">
          <Button variant="outline" size="icon" onClick={() => shift(-1)} aria-label="Previous week">
            <ChevronLeftIcon />
          </Button>
          <Button variant="outline" size="icon" onClick={() => shift(1)} aria-label="Next week">
            <ChevronRightIcon />
          </Button>
          <Button variant="outline" onClick={() => setRange(weeksFrom(mondayOf(today()), weekCount))}>
            This week
          </Button>
        </div>
        <Field className="w-auto">
          <FieldLabel htmlFor="range-from">From</FieldLabel>
          <Input
            id="range-from"
            type="date"
            value={range.from}
            onChange={(e) => e.target.value && setRange((r) => withFrom(r, mondayOf(e.target.value)))}
          />
        </Field>
        <Field className="w-auto">
          <FieldLabel htmlFor="range-to">To</FieldLabel>
          <Input
            id="range-to"
            type="date"
            value={range.to}
            min={range.from}
            onChange={(e) => e.target.value && setRange((r) => ({ ...r, to: addDays(mondayOf(e.target.value), 6) }))}
          />
        </Field>
        <p className="pb-2 text-sm text-muted-foreground">
          {weekCount} {weekCount === 1 ? 'week' : 'weeks'}, Monday to Sunday
        </p>
      </div>

      <ul className="flex flex-wrap gap-2 text-xs">
        {legend.map(({ level, label }) => (
          <li key={level} className={cn('rounded-md border px-2 py-0.5', loadStyles[level])}>
            {label}
          </li>
        ))}
      </ul>

      <CapacityGrid from={range.from} to={range.to} />
    </main>
  )
}
