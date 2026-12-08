import { Fragment, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type Column,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table'
import { useVirtualizer } from '@tanstack/react-virtual'
import { AlertCircleIcon, ArrowDownIcon, ArrowUpDownIcon, ArrowUpIcon } from 'lucide-react'
import type { CapacityResponse, PersonCapacity } from './api'
import { useCapacity, useUpdateWeeklyHours } from './useCapacity'
import { loadLevel, loadStyles, utilization } from './load'
import { formatWeek } from './weeks'
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'

type Props = {
  from: string
  to: string
}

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
        <Button size="sm" variant="outline" onClick={() => void refetch()}>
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
      <CapacityTable data={data} dimmed={isFetching} />
    </div>
  )
}

// Rows are virtualized: production rosters run to thousands of people, and a
// full two-year range is over 100 columns, so only the visible rows render.
const ROW_HEIGHT = 41

// Week columns sort by hours over capacity, so the most over-committed people
// come first when sorted descending.
function weekColumns(weeks: string[]): ColumnDef<PersonCapacity>[] {
  return weeks.map((week, i) => ({
    id: week,
    header: formatWeek(week),
    accessorFn: (p) => p.allocated[i] - p.capacity[i],
    sortDescFirst: true,
    cell: ({ row }) => <WeekCell allocated={row.original.allocated[i]} capacity={row.original.capacity[i]} />,
  }))
}

// The table element is written out instead of using the shadcn <Table>, which
// wraps it in its own overflow container: that would break the sticky header
// and first column inside this scroll area. Its parts are the shadcn ones.
function CapacityTable({ data, dimmed }: { data: CapacityResponse; dimmed: boolean }) {
  const [sorting, setSorting] = useState<SortingState>([])
  const scrollRef = useRef<HTMLDivElement>(null)

  const columns = useMemo<ColumnDef<PersonCapacity>[]>(
    () => [
      { id: 'name', accessorKey: 'name', header: 'Person' },
      {
        id: 'weeklyHours',
        accessorKey: 'weeklyHours',
        header: 'Weekly hours',
        cell: ({ row }) => (
          <TableCell className={bodyCell}>
            <WeeklyHoursEditor person={row.original} />
          </TableCell>
        ),
      },
      ...weekColumns(data.weeks),
    ],
    [data.weeks],
  )

  const table = useReactTable({
    data: data.people,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getRowId: (p) => String(p.id),
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  })

  const rows = table.getRowModel().rows
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  })
  const items = virtualizer.getVirtualItems()
  const padTop = items[0]?.start ?? 0
  const padBottom = virtualizer.getTotalSize() - (items.at(-1)?.end ?? 0)

  return (
    <div
      ref={scrollRef}
      className={cn('max-h-[72vh] w-fit max-w-full overflow-auto rounded-lg border transition-opacity', dimmed && 'opacity-60')}
    >
      <table className="w-max border-separate border-spacing-0 text-sm tabular-nums">
        <TableHeader>
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id} className="hover:bg-transparent">
              {group.headers.map((header) => (
                <TableHead
                  key={header.id}
                  scope="col"
                  title={isWeek(header.column.id) ? `Week of ${header.column.id}` : undefined}
                  className={cn(
                    'sticky top-0 z-20 border-b bg-muted px-1',
                    header.column.id === 'name' && 'left-0 z-30',
                    isWeek(header.column.id) && 'text-right',
                  )}
                >
                  <SortButton column={header.column}>{flexRender(header.column.columnDef.header, header.getContext())}</SortButton>
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {padTop > 0 && <tr style={{ height: padTop }} />}
          {items.map((item) => {
            const row = rows[item.index]
            return (
              <TableRow key={row.id} data-index={item.index} ref={virtualizer.measureElement} className="border-0">
                {row.getVisibleCells().map((cell) =>
                  cell.column.id === 'name' ? (
                    <TableHead key={cell.id} scope="row" className="sticky left-0 z-10 border-b bg-background px-3 font-normal">
                      {row.original.name}
                    </TableHead>
                  ) : (
                    <Fragment key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</Fragment>
                  ),
                )}
              </TableRow>
            )
          })}
          {padBottom > 0 && <tr style={{ height: padBottom }} />}
        </TableBody>
      </table>
    </div>
  )
}

function isWeek(columnId: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(columnId)
}

function SortButton({ column, children }: { column: Column<PersonCapacity>; children: ReactNode }) {
  const sorted = column.getIsSorted()
  const Icon = sorted === 'asc' ? ArrowUpIcon : sorted === 'desc' ? ArrowDownIcon : ArrowUpDownIcon
  return (
    <Button
      variant="ghost"
      size="sm"
      className={cn('w-full', isWeek(column.id) ? 'justify-end' : 'justify-start')}
      onClick={column.getToggleSortingHandler()}
      aria-label={`Sort by ${typeof children === 'string' ? children : column.id}`}
    >
      {children}
      <Icon data-icon="inline-end" className={cn(!sorted && 'opacity-40')} />
    </Button>
  )
}

const bodyCell = 'border-b px-3'

function WeekCell({ allocated, capacity }: { allocated: number; capacity: number }) {
  const level = loadLevel(allocated, capacity)
  const ratio = utilization(allocated, capacity)
  const label = ratio === null ? 'no capacity' : `${Math.round(ratio * 100)}%`
  return (
    <TableCell
      className={cn(bodyCell, 'text-right', loadStyles[level])}
      title={`${formatHours(allocated)}h allocated of ${formatHours(capacity)}h (${label})`}
    >
      {formatHours(allocated)} / {formatHours(capacity)}
      {level === 'over' && <span className="sr-only"> over-allocated</span>}
    </TableCell>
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
