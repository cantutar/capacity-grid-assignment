import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { WeekRangePicker, type WeekRange } from './WeekRangePicker'

const value: WeekRange = { from: '2026-01-05', to: '2026-01-18' }

function openPicker() {
  const onChange = vi.fn<(r: WeekRange) => void>()
  render(<WeekRangePicker value={value} onChange={onChange} />)
  fireEvent.click(screen.getByRole('button', { name: / to / }))
  return onChange
}

function clickDay(date: string) {
  const button = document.querySelector<HTMLButtonElement>(`[data-day="${date}"] button`)
  if (!button) throw new Error(`no day button for ${date}`)
  fireEvent.click(button)
}

afterEach(cleanup)

describe('WeekRangePicker', () => {
  it('snaps the first click to that whole week', () => {
    const onChange = openPicker()
    clickDay('2026-01-21')
    expect(onChange).toHaveBeenLastCalledWith({ from: '2026-01-19', to: '2026-01-25' })
    expect(screen.getByText('Now click the last week.')).toBeTruthy()
  })

  it('extends to the second week and closes', async () => {
    const onChange = openPicker()
    clickDay('2026-01-07')
    clickDay('2026-01-29')
    expect(onChange).toHaveBeenLastCalledWith({ from: '2026-01-05', to: '2026-02-01' })
    await vi.waitFor(() => expect(document.querySelector('[data-day]')).toBeNull())
  })

  it('accepts the weeks in either order', () => {
    const onChange = openPicker()
    clickDay('2026-01-29')
    clickDay('2026-01-07')
    expect(onChange).toHaveBeenLastCalledWith({ from: '2026-01-05', to: '2026-02-01' })
  })

  it('treats a Sunday as the end of its week, not the start of the next', () => {
    const onChange = openPicker()
    clickDay('2026-01-11')
    expect(onChange).toHaveBeenLastCalledWith({ from: '2026-01-05', to: '2026-01-11' })
  })
})
