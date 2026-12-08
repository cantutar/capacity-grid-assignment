import { useState, type FormEvent } from 'react'
import { AlertCircleIcon } from 'lucide-react'
import type { PersonCapacity } from './api'
import { useCapacity, useUpdateWeeklyHours } from './useCapacity'
import { formatWeek, isOverAllocated, utilization } from './weeks'
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'

type Props = {
  from: string
  to: string
}

// The grid uses plain table elements rather than the shadcn Table: that
// component wraps the table in its own overflow container, which breaks the
// sticky header and first column inside this scroll area.
export function CapacityGrid({ from, to }: Props) {
  const { data, error, isPending, isFetching, refetch } = useCapacity(from, to)

  if (isPending) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner /> Loading capacity…
      </p>
    )
  }

  const errorAlert = error && (
    <Alert variant="destructive" className="mb-3">
      <AlertCircleIcon />
      <AlertTitle>Could not load capacity</AlertTitle>
      <AlertDescription>
        {error.message}
        {data && ' The grid below shows the last range that loaded.'}
      </AlertDescription>
      <AlertAction>
        <Button size="sm" variant="outline" onClick={() => refetch()}>
          Try again
        </Button>
      </AlertAction>
    </Alert>
  )
  if (!data) return errorAlert
  if (data.people.length === 0) return <p className="text-sm text-muted-foreground">No people to show.</p>

  return (
    <div aria-busy={isFetching}>
      {errorAlert}
      <div className={cn('max-h-[72vh] w-fit max-w-full overflow-auto rounded-lg border transition-opacity', isFetching && 'opacity-60')}>
        <table className="w-max border-separate border-spacing-0 text-sm tabular-nums">
          <thead>
            <tr>
              <th scope="col" className={cn(headCell, 'left-0 z-30 text-left')}>
                Person
              </th>
              <th scope="col" className={cn(headCell, 'text-left')}>
                Weekly hours
              </th>
              {data.weeks.map((week) => (
                <th scope="col" key={week} title={`Week of ${week}`} className={cn(headCell, 'text-right')}>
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
    </div>
  )
}

const headCell = 'sticky top-0 z-20 border-b bg-muted px-3 py-2 font-medium whitespace-nowrap'
const bodyCell = 'border-b px-3 py-1.5 whitespace-nowrap'

function PersonRow({ person, weeks }: { person: PersonCapacity; weeks: string[] }) {
  return (
    <tr className="hover:[&>*]:bg-muted/50">
      <th scope="row" className={cn(bodyCell, 'sticky left-0 z-10 bg-background text-left font-normal')}>
        {person.name}
      </th>
      <td className={bodyCell}>
        <WeeklyHoursEditor person={person} />
      </td>
      {weeks.map((week, i) => (
        <WeekCell key={week} allocated={person.allocated[i]} capacity={person.capacity[i]} />
      ))}
    </tr>
  )
}

export type Load = 'over' | 'full' | 'ok' | 'empty'

export function loadLevel(allocated: number, capacity: number): Load {
  if (isOverAllocated(allocated, capacity)) return 'over'
  if (allocated === 0) return 'empty'
  const ratio = utilization(allocated, capacity)
  return ratio !== null && ratio >= 0.9 ? 'full' : 'ok'
}

export const loadStyles: Record<Load, string> = {
  over: 'bg-destructive/15 font-semibold text-destructive',
  full: 'bg-amber-500/15',
  ok: '',
  empty: 'text-muted-foreground/60',
}

function WeekCell({ allocated, capacity }: { allocated: number; capacity: number }) {
  const level = loadLevel(allocated, capacity)
  const ratio = utilization(allocated, capacity)
  const label = ratio === null ? 'no capacity' : `${Math.round(ratio * 100)}%`
  return (
    <td
      className={cn(bodyCell, 'text-right', loadStyles[level])}
      title={`${formatHours(allocated)}h allocated of ${formatHours(capacity)}h (${label})`}
    >
      {formatHours(allocated)} / {formatHours(capacity)}
      {level === 'over' && <span className="sr-only"> over-allocated</span>}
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
      <Button variant="ghost" size="sm" onClick={() => setDraft(String(person.weeklyHours))} title="Edit weekly hours">
        {formatHours(person.weeklyHours)}h
      </Button>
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
    <form className="flex items-center gap-1" onSubmit={submit}>
      <Input
        type="number"
        min={0}
        max={168}
        step={0.5}
        value={draft}
        autoFocus
        disabled={mutation.isPending}
        aria-label={`Weekly hours for ${person.name}`}
        aria-invalid={mutation.isError}
        className="h-7 w-20"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && cancel()}
      />
      <Button type="submit" size="sm" disabled={mutation.isPending}>
        {mutation.isPending && <Spinner data-icon="inline-start" />}
        {mutation.isPending ? 'Saving' : mutation.isError ? 'Retry' : 'Save'}
      </Button>
      <Button type="button" size="sm" variant="outline" onClick={cancel} disabled={mutation.isPending}>
        Cancel
      </Button>
      {mutation.isError && (
        <span className="text-xs text-destructive" role="alert">
          Not saved: {mutation.error.message}
        </span>
      )}
    </form>
  )
}

function formatHours(h: number): string {
  return Number.isInteger(h) ? String(h) : h.toFixed(1)
}
