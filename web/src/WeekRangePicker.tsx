import { useState } from 'react'
import { useMediaQuery } from './useMediaQuery'
import { CalendarIcon } from 'lucide-react'
import { addDays, formatDay, fromLocalDate, mondayOf, toLocalDate } from './weeks'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

export type WeekRange = { from: string; to: string }

// Picks whole weeks, matching what the API returns. The first click selects
// that day's week and the second click extends to the other day's week, in
// either direction; then the popover closes. Two explicit clicks avoid the
// day picker's default of only moving the end of an existing range.
export function WeekRangePicker({ value, onChange }: { value: WeekRange; onChange: (r: WeekRange) => void }) {
  const [open, setOpen] = useState(false)
  const [anchor, setAnchor] = useState<string | null>(null)
  // Two months side by side do not fit a phone screen.
  const months = useMediaQuery('(min-width: 640px)') ? 2 : 1

  const pick = (day: Date) => {
    const monday = mondayOf(fromLocalDate(day))
    if (anchor === null) {
      setAnchor(monday)
      onChange({ from: monday, to: addDays(monday, 6) })
      return
    }
    const [first, last] = anchor <= monday ? [anchor, monday] : [monday, anchor]
    onChange({ from: first, to: addDays(last, 6) })
    setAnchor(null)
    setOpen(false)
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        setAnchor(null)
      }}
    >
      <PopoverTrigger render={<Button variant="outline" className="min-w-64 justify-start font-normal" />}>
        <CalendarIcon data-icon="inline-start" />
        {formatDay(value.from)} to {formatDay(value.to)}
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="end">
        <Calendar
          mode="range"
          numberOfMonths={months}
          weekStartsOn={1}
          defaultMonth={toLocalDate(value.from)}
          selected={{ from: toLocalDate(value.from), to: toLocalDate(value.to) }}
          onDayClick={pick}
        />
        <p className="border-t px-3 py-2 text-xs text-muted-foreground">
          {anchor === null ? 'Click the first week, then the last.' : 'Now click the last week.'}
        </p>
      </PopoverContent>
    </Popover>
  )
}
