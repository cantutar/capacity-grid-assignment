import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { ApiError, type CapacityResponse } from './api'
import { useCapacity, useUpdateWeeklyHours } from './useCapacity'

const visible = { from: '2026-01-05', to: '2026-01-11' }
const visibleKey = ['capacity', visible.from, visible.to]
const otherKey = ['capacity', '2025-06-02', '2025-06-08']

function capacity(weeklyHours: number): CapacityResponse {
  return {
    from: visible.from,
    to: visible.to,
    weeks: [visible.from],
    people: [{ id: 1, name: 'Ana Ferreira', weeklyHours, allocated: [40], capacity: [weeklyHours] }],
  }
}

const fetchMock = vi.fn<typeof fetch>()

function path(input: Parameters<typeof fetch>[0]): string {
  return input instanceof Request ? input.url : input.toString()
}

function capacityGets(): number {
  return fetchMock.mock.calls.filter(([url]) => path(url).startsWith('/api/capacity')).length
}

let queryClient: QueryClient

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}

// The visible range is mounted through useCapacity; another range sits in the
// cache unmounted, as it would after the manager navigated away from it.
async function renderGridWithSave() {
  const view = renderHook(() => ({ grid: useCapacity(visible.from, visible.to), save: useUpdateWeeklyHours() }), { wrapper })
  await waitFor(() => expect(view.result.current.grid.isSuccess).toBe(true))
  queryClient.setQueryData(otherKey, capacity(40))
  return view
}

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  vi.stubGlobal('fetch', fetchMock)
})

// Vitest runs without globals here, so Testing Library cannot register its own
// cleanup: unmount explicitly or earlier hooks keep fetching into later tests.
afterEach(() => {
  cleanup()
  queryClient.clear()
  fetchMock.mockReset()
  vi.unstubAllGlobals()
})

describe('useUpdateWeeklyHours', () => {
  it('invalidates every cached capacity range and refetches the visible one', async () => {
    fetchMock.mockImplementation((url) =>
      Promise.resolve(
        path(url).startsWith('/api/people/')
          ? Response.json({ id: 1, name: 'Ana Ferreira', weeklyHours: 32 })
          : Response.json(capacity(capacityGets() > 1 ? 32 : 40)),
      ),
    )
    const { result } = await renderGridWithSave()

    await result.current.save.mutateAsync({ id: 1, weeklyHours: 32 })

    expect(capacityGets()).toBe(2)
    expect(queryClient.getQueryData<CapacityResponse>(visibleKey)?.people[0].capacity).toEqual([32])
    expect(queryClient.getQueryState(otherKey)?.isInvalidated).toBe(true)
  })

  it('stays pending until the refetched numbers have arrived', async () => {
    let releaseRefetch = () => {}
    fetchMock.mockImplementation((url) => {
      if (path(url).startsWith('/api/people/')) return Promise.resolve(Response.json({ id: 1, name: 'Ana Ferreira', weeklyHours: 32 }))
      if (capacityGets() === 1) return Promise.resolve(Response.json(capacity(40)))
      return new Promise((resolve) => {
        releaseRefetch = () => resolve(Response.json(capacity(32)))
      })
    })
    const { result } = await renderGridWithSave()

    result.current.save.mutate({ id: 1, weeklyHours: 32 })
    await waitFor(() => expect(capacityGets()).toBe(2))

    expect(result.current.save.isPending).toBe(true)
    expect(result.current.grid.data?.people[0].capacity).toEqual([40])

    releaseRefetch()
    await waitFor(() => expect(result.current.save.isSuccess).toBe(true))
    expect(result.current.grid.data?.people[0].capacity).toEqual([32])
  })

  it('leaves the cache alone when the save fails', async () => {
    fetchMock.mockImplementation((url) =>
      Promise.resolve(
        path(url).startsWith('/api/people/')
          ? Response.json({ error: 'weeklyHours must not exceed 168' }, { status: 400 })
          : Response.json(capacity(40)),
      ),
    )
    const { result } = await renderGridWithSave()

    const error: unknown = await result.current.save.mutateAsync({ id: 1, weeklyHours: 200 }).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 400, message: 'weeklyHours must not exceed 168' })
    expect(capacityGets()).toBe(1)
    expect(queryClient.getQueryState(visibleKey)?.isInvalidated).toBe(false)
    expect(queryClient.getQueryState(otherKey)?.isInvalidated).toBe(false)
  })
})

describe('useCapacity', () => {
  it('keeps the previous range on screen while the next one loads', async () => {
    let releaseNext = () => {}
    fetchMock.mockImplementation(() => {
      if (capacityGets() === 1) return Promise.resolve(Response.json(capacity(40)))
      return new Promise((resolve) => {
        releaseNext = () => resolve(Response.json({ ...capacity(40), from: '2026-01-12', to: '2026-01-18', weeks: ['2026-01-12'] }))
      })
    })
    const { result, rerender } = renderHook(({ from, to }) => useCapacity(from, to), { wrapper, initialProps: visible })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    rerender({ from: '2026-01-12', to: '2026-01-18' })
    await waitFor(() => expect(capacityGets()).toBe(2))

    expect(result.current.isPlaceholderData).toBe(true)
    expect(result.current.data?.weeks).toEqual([visible.from])

    releaseNext()
    await waitFor(() => expect(result.current.isPlaceholderData).toBe(false))
    expect(result.current.data?.weeks).toEqual(['2026-01-12'])
  })
})
