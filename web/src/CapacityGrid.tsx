import { useState, type FormEvent } from 'react'
import type { PersonCapacity } from './api'
import { useCapacity, useUpdateWeeklyHours } from './useCapacity'
import { formatWeek, isOverAllocated, utilization } from './weeks'

type Props = {
  from: string
  to: string
}

// CapacityGrid renders one row per person and one column per week, showing
// allocated against capacity and highlighting over-allocation.
export function CapacityGrid({ from, to }: Props) {
  const { data, error, isPending, isFetching, refetch } = useCapacity(from, to)

  if (isPending) return <p className="status">Loading capacity…</p>
  const errorBanner = error && (
    <p className="status error" role="alert">
      Could not load capacity: {error.message}
      {data && ' The grid below shows the last range that loaded.'}{' '}
      <button type="button" onClick={() => refetch()}>
        Try again
      </button>
    </p>
  )
  if (!data) return errorBanner
  if (data.people.length === 0) return <p className="status">No people to show.</p>

  return (
    <div className={isFetching ? 'grid-wrap refreshing' : 'grid-wrap'} aria-busy={isFetching}>
      {errorBanner}
      <table>
        <thead>
          <tr>
            <th scope="col">Person</th>
            <th scope="col">Weekly hours</th>
            {data.weeks.map((week) => (
              <th scope="col" key={week} title={`Week of ${week}`}>
                {formatWeek(week)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.people.map((person) => (
            <PersonRow key={person.id} person={person} weeks={data.weeks} />
          ))}
        </tbody>
      </table>
    </div>
  )
}

function PersonRow({ person, weeks }: { person: PersonCapacity; weeks: string[] }) {
  return (
    <tr>
      <th scope="row">{person.name}</th>
      <td>
        <WeeklyHoursEditor person={person} />
      </td>
      {weeks.map((week, i) => (
        <WeekCell key={week} allocated={person.allocated[i]} capacity={person.capacity[i]} />
      ))}
    </tr>
  )
}

function WeekCell({ allocated, capacity }: { allocated: number; capacity: number }) {
  const over = isOverAllocated(allocated, capacity)
  const ratio = utilization(allocated, capacity)
  const level = over ? 'over' : ratio !== null && ratio >= 0.9 ? 'full' : allocated === 0 ? 'empty' : 'ok'
  const label = ratio === null ? 'no capacity' : `${Math.round(ratio * 100)}%`
  return (
    <td className={`cell ${level}`} title={`${formatHours(allocated)}h allocated of ${formatHours(capacity)}h (${label})`}>
      {formatHours(allocated)} / {formatHours(capacity)}
      {over && <span className="sr-only"> over-allocated</span>}
    </td>
  )
}

// Editing stays open on failure with the typed value kept, so the manager can
// retry or cancel; the grid keeps showing the last saved numbers meanwhile.
function WeeklyHoursEditor({ person }: { person: PersonCapacity }) {
  const [draft, setDraft] = useState<string | null>(null)
  const mutation = useUpdateWeeklyHours()

  if (draft === null) {
    return (
      <button type="button" className="hours-button" onClick={() => setDraft(String(person.weeklyHours))} title="Edit weekly hours">
        {formatHours(person.weeklyHours)}h
      </button>
    )
  }

  const cancel = () => {
    mutation.reset()
    setDraft(null)
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const weeklyHours = Number(draft)
    if (draft.trim() === '' || !Number.isFinite(weeklyHours)) return
    mutation.mutate({ id: person.id, weeklyHours }, { onSuccess: () => setDraft(null) })
  }

  return (
    <form className="hours-form" onSubmit={submit}>
      <input
        type="number"
        min={0}
        max={168}
        step={0.5}
        value={draft}
        autoFocus
        disabled={mutation.isPending}
        aria-label={`Weekly hours for ${person.name}`}
        aria-invalid={mutation.isError}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && cancel()}
      />
      <button type="submit" disabled={mutation.isPending}>
        {mutation.isPending ? 'Saving…' : mutation.isError ? 'Retry' : 'Save'}
      </button>
      <button type="button" onClick={cancel} disabled={mutation.isPending}>
        Cancel
      </button>
      {mutation.isError && (
        <span className="error" role="alert">
          Not saved: {mutation.error.message}
        </span>
      )}
    </form>
  )
}

function formatHours(h: number): string {
  return Number.isInteger(h) ? String(h) : h.toFixed(1)
}
