import { Fragment, memo, useDeferredValue, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
  type Column,
  type ColumnDef,
  type ColumnFiltersState,
  type FilterFn,
  type Row,
  type SortingState,
} from '@tanstack/react-table'
import { useVirtualizer } from '@tanstack/react-virtual'
import { AlertCircleIcon, ArrowDownIcon, ArrowUpDownIcon, ArrowUpIcon, SearchIcon, XIcon } from 'lucide-react'
import type { CapacityResponse, PersonCapacity } from './api'
import { useCapacity, useUpdateWeeklyHours } from './useCapacity'
import { isOverAllocated, loadLevel, loadStyles, utilization } from './load'
import { formatWeek } from './weeks'
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useMediaQuery } from './useMediaQuery'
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
    <div className="flex min-h-0 flex-1 flex-col gap-4" aria-busy={isFetching}>
      {errorAlert}
      <Summary data={data} />
      <CapacityTable data={data} dimmed={isFetching} />
    </div>
  )
}

// Totals for the loaded range, so a manager sees the size of the problem
// before scanning rows. Derived from the same numbers the grid shows.
function Summary({ data }: { data: CapacityResponse }) {
  const totals = useMemo(() => {
    let allocated = 0
    let capacity = 0
    let overWeeks = 0
    let overPeople = 0
    for (const p of data.people) {
      let over = false
      p.allocated.forEach((a, i) => {
        allocated += a
        capacity += p.capacity[i]
        if (isOverAllocated(a, p.capacity[i])) {
          overWeeks++
          over = true
        }
      })
      if (over) overPeople++
    }
    return { allocated, capacity, overWeeks, overPeople, ratio: utilization(allocated, capacity) }
  }, [data])

  const stats = [
    { label: 'People', value: data.people.length.toLocaleString() },
    { label: 'Over capacity in at least one week', value: totals.overPeople.toLocaleString(), alert: totals.overPeople > 0 },
    { label: 'Over-allocated person-weeks', value: totals.overWeeks.toLocaleString(), alert: totals.overWeeks > 0 },
    {
      label: `Team utilization (${Math.round(totals.allocated).toLocaleString()}h of ${Math.round(totals.capacity).toLocaleString()}h)`,
      value: totals.ratio === null ? 'n/a' : `${Math.round(totals.ratio * 100)}%`,
    },
  ]
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {stats.map((s) => (
        <Card key={s.label}>
          <CardHeader>
            <CardDescription>{s.label}</CardDescription>
            <CardTitle className={cn('text-2xl tabular-nums', s.alert && 'text-destructive')}>{s.value}</CardTitle>
          </CardHeader>
        </Card>
      ))}
    </div>
  )
}

// The dots on the status filter buttons double as the colour legend.
const statusDot: Record<Exclude<StatusFilter, 'all'>, string> = {
  over: 'bg-destructive',
  full: 'bg-amber-500',
  unallocated: 'bg-muted-foreground/40',
}

// Rows are virtualized: production rosters run to thousands of people, and a
// full two-year range is over 100 columns, so only the visible rows render.
// Rows have a fixed height, so the virtualizer never measures them.
const ROW_HEIGHT = 45

type StatusFilter = 'all' | 'over' | 'full' | 'unallocated'

const statusFilters: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'Everyone' },
  { value: 'over', label: 'Over capacity' },
  { value: 'full', label: '90% or more' },
  { value: 'unallocated', label: 'Nothing allocated' },
]

// The hidden status column summarises a person across the loaded weeks, so the
// status filter is an ordinary TanStack column filter.
type RangeStatus = { anyOver: boolean; anyFull: boolean; none: boolean }

function rangeStatus(p: PersonCapacity): RangeStatus {
  const levels = p.allocated.map((a, i) => loadLevel(a, p.capacity[i]))
  return {
    anyOver: levels.includes('over'),
    anyFull: levels.some((l) => l === 'over' || l === 'full'),
    none: levels.every((l) => l === 'empty'),
  }
}

const matchesStatus: FilterFn<PersonCapacity> = (row, columnId, filter: StatusFilter) => {
  const s = row.getValue<RangeStatus>(columnId)
  if (filter === 'over') return s.anyOver
  if (filter === 'full') return s.anyFull
  if (filter === 'unallocated') return s.none
  return true
}

const hiddenColumns = { status: false }

// Week columns sort by hours over capacity, so the most over-committed people
// come first when sorted descending.
function weekColumns(weeks: string[]): ColumnDef<PersonCapacity>[] {
  return weeks.map((week, i) => ({
    id: week,
    header: formatWeek(week),
    accessorFn: (p) => p.allocated[i] - p.capacity[i],
    sortDescFirst: true,
    size: 110,
    cell: ({ row }) => <WeekCell allocated={row.original.allocated[i]} capacity={row.original.capacity[i]} />,
  }))
}

// The table element is written out instead of using the shadcn <Table>, which
// wraps it in its own overflow container: that would break the sticky header
// and first column inside this scroll area. Its parts are the shadcn ones.
function CapacityTable({ data, dimmed }: { data: CapacityResponse; dimmed: boolean }) {
  const [sorting, setSorting] = useState<SortingState>([])
  const [search, setSearch] = useState('')
  // The input updates on every keystroke; filtering thousands of rows follows
  // at lower priority, without the fixed delay a debounce would add.
  const deferredSearch = useDeferredValue(search)
  const [status, setStatus] = useState<StatusFilter>('all')
  const [hours, setHours] = useState<number | null>(null)

  const hourItems = useMemo(
    () => [
      { value: 'all', label: 'Any hours' },
      ...[...new Set(data.people.map((p) => p.weeklyHours))]
        .sort((a, b) => b - a)
        .map((h) => ({ value: String(h), label: `${formatHours(h)}h a week` })),
    ],
    [data.people],
  )
  // Memoized so TanStack sees a stable filter state; a new array every render
  // makes it recompute the filtered rows on each render.
  const columnFilters = useMemo<ColumnFiltersState>(
    () => [
      ...(deferredSearch ? [{ id: 'name', value: deferredSearch }] : []),
      ...(status !== 'all' ? [{ id: 'status', value: status }] : []),
      ...(hours !== null ? [{ id: 'weeklyHours', value: hours }] : []),
    ],
    [deferredSearch, status, hours],
  )
  const filtered = columnFilters.length > 0
  const resetFilters = () => {
    setSearch('')
    setStatus('all')
    setHours(null)
  }
  const scrollRef = useRef<HTMLDivElement>(null)

  const wide = useMediaQuery('(min-width: 640px)')
  const columns = useMemo<ColumnDef<PersonCapacity>[]>(
    () => [
      { id: 'name', accessorKey: 'name', header: 'Person', filterFn: 'includesString', size: wide ? 220 : 136 },
      { id: 'status', accessorFn: rangeStatus, filterFn: matchesStatus, enableSorting: false },
      {
        id: 'weeklyHours',
        accessorKey: 'weeklyHours',
        header: 'Weekly hours',
        filterFn: 'equals',
        size: 230,
        cell: ({ row }) => (
          <TableCell className={cn(bodyCell, 'overflow-hidden')}>
            <WeeklyHoursEditor person={row.original} />
          </TableCell>
        ),
      },
      ...weekColumns(data.weeks),
    ],
    [data.weeks, wide],
  )

  const table = useReactTable({
    data: data.people,
    columns,
    state: { sorting, columnFilters, columnVisibility: hiddenColumns },
    onSortingChange: setSorting,
    getRowId: (p) => String(p.id),
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
  })

  const rows = table.getRowModel().rows
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    getItemKey: (i) => rows[i].id,
    overscan: 8,
    // The TanStack Virtual docs recommend this for jank on rapid scrolling:
    // scroll updates render in React's normal batching instead of flushSync.
    useFlushSync: false,
  })
  const items = virtualizer.getVirtualItems()
  const padTop = items[0]?.start ?? 0
  const padBottom = virtualizer.getTotalSize() - (items.at(-1)?.end ?? 0)

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-64">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Search people"
            aria-label="Search people by name"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8"
          />
        </div>
        {/* Scrolls sideways on phones instead of widening the page. */}
        <div className="max-w-full overflow-x-auto">
          <ToggleGroup
            variant="outline"
            size="sm"
            spacing={0}
            aria-label="Filter by load in the selected weeks"
            value={[status]}
            onValueChange={(v) => setStatus((v[0] as StatusFilter | undefined) ?? 'all')}
          >
            {statusFilters.map((f) => (
              <ToggleGroupItem key={f.value} value={f.value}>
                {f.value !== 'all' && <span aria-hidden className={cn('size-2 rounded-full', statusDot[f.value])} />}
                {f.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <Select
          items={hourItems}
          value={hours === null ? 'all' : String(hours)}
          onValueChange={(v) => setHours(v === null || v === 'all' ? null : Number(v))}
        >
          <SelectTrigger size="sm" aria-label="Filter by weekly hours" className="w-32">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {hourItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        {filtered && (
          <Button variant="ghost" size="sm" onClick={resetFilters}>
            <XIcon data-icon="inline-start" />
            Reset
          </Button>
        )}
        <span className="ml-auto text-xs text-muted-foreground">
          {rows.length.toLocaleString()} of {data.people.length.toLocaleString()} people
        </span>
      </div>
      <div
        ref={scrollRef}
        className={cn('relative h-[70dvh] overflow-auto rounded-lg border transition-opacity lg:h-auto lg:min-h-0 lg:flex-1', dimmed && 'opacity-60')}
      >
      {/* Fixed layout with explicit widths: with automatic layout the columns
          resized to whichever rows the virtualizer had rendered, so they
          jumped while scrolling. */}
      <table
        className="min-w-full table-fixed border-separate border-spacing-0 text-sm tabular-nums"
        style={{ width: table.getTotalSize() }}
      >
        <colgroup>
          {table.getVisibleLeafColumns().map((column) => (
            <col key={column.id} style={{ width: column.getSize() }} />
          ))}
        </colgroup>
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
          {items.map((item) => (
            <GridRow key={rows[item.index].id} row={rows[item.index]} index={item.index} />
          ))}
          {padBottom > 0 && <tr style={{ height: padBottom }} />}
        </TableBody>
      </table>
      </div>
    </div>
  )
}

// Memoized so scrolling, which re-renders the table with a new window of
// rows, only renders rows that just came into view. TanStack keeps Row
// objects stable until the data, sorting or filters change.
const GridRow = memo(function GridRow({ row, index }: { row: Row<PersonCapacity>; index: number }) {
  return (
    <TableRow data-index={index} style={{ height: ROW_HEIGHT }} className="border-0">
      {row.getVisibleCells().map((cell) =>
        cell.column.id === 'name' ? (
          <TableHead key={cell.id} scope="row" className="sticky left-0 z-10 border-b bg-background truncate px-3 font-normal" title={row.original.name}>
            {row.original.name}
          </TableHead>
        ) : (
          <Fragment key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</Fragment>
        ),
      )}
    </TableRow>
  )
})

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
      <Button type="button" size="icon-sm" variant="outline" onClick={cancel} disabled={mutation.isPending} aria-label="Cancel">
        <XIcon />
      </Button>
      {/* Truncated to keep the row height fixed; the full message is in the title. */}
      {mutation.isError && (
        <span className="min-w-0 truncate text-xs text-destructive" role="alert" title={mutation.error.message}>
          Not saved: {mutation.error.message}
        </span>
      )}
    </form>
  )
}

function formatHours(h: number): string {
  return Number.isInteger(h) ? String(h) : h.toFixed(1)
}
