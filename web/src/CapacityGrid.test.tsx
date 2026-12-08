import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { CapacityResponse } from './api'
import { CapacityGrid } from './CapacityGrid'

const range = { from: '2026-01-05', to: '2026-01-18' }

// Three people chosen for the cases a manager cares about: over capacity in
// one week, exactly full (not over), and zero capacity with work assigned.
const seed: CapacityResponse = {
  from: range.from,
  to: range.to,
  weeks: ['2026-01-05', '2026-01-12'],
  people: [
    { id: 1, name: 'Dee Okafor', weeklyHours: 40, allocated: [45, 40], capacity: [40, 40] },
    { id: 2, name: 'Bo Lindqvist', weeklyHours: 40, allocated: [32, 0], capacity: [40, 40] },
    { id: 3, name: 'Eli Nakamura', weeklyHours: 0, allocated: [20, 0], capacity: [0, 0] },
  ],
}

const fetchMock = vi.fn<typeof fetch>()

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function renderGrid() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <CapacityGrid from={range.from} to={range.to} />
    </QueryClientProvider>,
  )
}

function rowFor(name: string): HTMLElement {
  const row = screen.getByRole('rowheader', { name }).closest('tr')
  if (!row) throw new Error(`no row for ${name}`)
  return row
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  // jsdom does no layout, so the row virtualizer would see a 0px viewport and
  // render no rows. Give elements a size so every test row is rendered.
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(800)
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200)
})

afterEach(() => {
  cleanup()
  fetchMock.mockReset()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('CapacityGrid', () => {
  it('shows a loading state, then one row per person with over-allocation marked', async () => {
    fetchMock.mockResolvedValue(json(seed))
    renderGrid()

    expect(screen.getByText(/loading capacity/i)).toBeTruthy()
    await screen.findByRole('rowheader', { name: 'Dee Okafor' })

    expect(within(rowFor('Dee Okafor')).getByText(/45 \/ 40/).textContent).toContain('over-allocated')
    // 40 of 40 is full, not over.
    expect(within(rowFor('Dee Okafor')).getByText('40 / 40').textContent).not.toContain('over-allocated')
    // Zero capacity with work assigned is over, never a division error.
    expect(within(rowFor('Eli Nakamura')).getByText(/20 \/ 0/).textContent).toContain('over-allocated')
    expect(within(rowFor('Bo Lindqvist')).queryByText(/over-allocated/)).toBeNull()
  })

  it('summarises who is over capacity across the loaded weeks', async () => {
    fetchMock.mockResolvedValue(json(seed))
    renderGrid()
    await screen.findByRole('rowheader', { name: 'Dee Okafor' })

    const card = (label: string) => screen.getByText(label).closest('[data-slot=card]')?.textContent
    expect(card('People')).toContain('3')
    expect(card('Over capacity in at least one week')).toContain('2')
    expect(card('Over-allocated person-weeks')).toContain('2')
  })

  it('narrows rows with the status and name filters, and resets them', async () => {
    fetchMock.mockResolvedValue(json(seed))
    renderGrid()
    await screen.findByRole('rowheader', { name: 'Dee Okafor' })

    fireEvent.click(screen.getByRole('button', { name: /over capacity/i }))
    await waitFor(() => expect(screen.queryByRole('rowheader', { name: 'Bo Lindqvist' })).toBeNull())
    expect(screen.getByRole('rowheader', { name: 'Dee Okafor' })).toBeTruthy()
    expect(screen.getByRole('rowheader', { name: 'Eli Nakamura' })).toBeTruthy()

    fireEvent.change(screen.getByRole('searchbox', { name: /search people/i }), { target: { value: 'eli' } })
    await waitFor(() => expect(screen.queryByRole('rowheader', { name: 'Dee Okafor' })).toBeNull())
    expect(screen.getByText('1 of 3 people')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /reset/i }))
    await screen.findByRole('rowheader', { name: 'Bo Lindqvist' })
    expect(screen.getByText('3 of 3 people')).toBeTruthy()
  })

  it('keeps the typed value and offers a retry when a save fails', async () => {
    fetchMock.mockImplementation((input, init) => {
      if (init?.method === 'PATCH') return Promise.resolve(json({ error: 'weeklyHours must not exceed 168' }, 400))
      return Promise.resolve(json(seed))
    })
    renderGrid()
    await screen.findByRole('rowheader', { name: 'Bo Lindqvist' })

    fireEvent.click(within(rowFor('Bo Lindqvist')).getByRole('button', { name: '40h' }))
    const input = screen.getByRole('spinbutton', { name: /weekly hours for bo lindqvist/i })
    fireEvent.change(input, { target: { value: '32' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('weeklyHours must not exceed 168')
    expect((screen.getByRole('spinbutton', { name: /weekly hours for bo lindqvist/i }) as HTMLInputElement).value).toBe('32')
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy()
    // The grid keeps the last saved numbers while the save is unresolved.
    expect(within(rowFor('Bo Lindqvist')).getByText('32 / 40')).toBeTruthy()
  })

  it('shows the server error with a way to try again when the range fails to load', async () => {
    fetchMock.mockResolvedValue(json({ error: 'range spans 157 weeks, the maximum is 106' }, 400))
    renderGrid()

    expect((await screen.findByText(/could not load capacity/i)).textContent).toBeTruthy()
    expect(screen.getByText(/the maximum is 106/)).toBeTruthy()
    expect(screen.getByRole('button', { name: /try again/i })).toBeTruthy()
  })
})
