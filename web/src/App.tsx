import { useState } from 'react'
import { CapacityGrid } from './CapacityGrid'
import { addDays, mondayOf, today } from './weeks'

// Opens on the weeks the hand-made seed rows cover.
const INITIAL_FROM = '2025-12-29'
const INITIAL_WEEKS = 4

type Range = { from: string; to: string }

function weeksFrom(monday: string, weeks: number): Range {
  return { from: monday, to: addDays(monday, weeks * 7 - 1) }
}

// Moving from past to keeps the range valid by making it a single week.
function withFrom(r: Range, from: string): Range {
  return { from, to: from > r.to ? addDays(from, 6) : r.to }
}

export function App() {
  const [range, setRange] = useState<Range>(weeksFrom(INITIAL_FROM, INITIAL_WEEKS))

  const shift = (weeks: number) => setRange((r) => ({ from: addDays(r.from, weeks * 7), to: addDays(r.to, weeks * 7) }))
  const weekCount = Math.round((Date.parse(range.to) - Date.parse(range.from) + 86_400_000) / (7 * 86_400_000))

  return (
    <main>
      <h1>Team capacity</h1>
      <div className="controls">
        <button type="button" onClick={() => shift(-1)} aria-label="Previous week">
          ← Week
        </button>
        <button type="button" onClick={() => shift(1)} aria-label="Next week">
          Week →
        </button>
        <button type="button" onClick={() => setRange(weeksFrom(mondayOf(today()), weekCount))}>
          This week
        </button>
        <label>
          From{' '}
          <input
            type="date"
            value={range.from}
            onChange={(e) => e.target.value && setRange((r) => withFrom(r, mondayOf(e.target.value)))}
          />
        </label>
        <label>
          To{' '}
          <input
            type="date"
            value={range.to}
            min={range.from}
            onChange={(e) => e.target.value && setRange((r) => ({ ...r, to: addDays(mondayOf(e.target.value), 6) }))}
          />
        </label>
        <span className="range">
          {weekCount} {weekCount === 1 ? 'week' : 'weeks'}, Monday to Sunday
        </span>
      </div>
      <p className="legend">
        <span className="cell over">Over capacity</span> <span className="cell full">90% or more</span>{' '}
        <span className="cell ok">Under</span> <span className="cell empty">Nothing allocated</span> Hours allocated / capacity,
        weekdays only. Click weekly hours to edit.
      </p>
      <CapacityGrid from={range.from} to={range.to} />
    </main>
  )
}
