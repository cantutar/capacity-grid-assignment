import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, fetchCapacity, updateWeeklyHours } from './api'

const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllGlobals()
})

async function saveError(): Promise<ApiError> {
  const error: unknown = await updateWeeklyHours(1, 32).catch((e: unknown) => e)
  if (!(error instanceof ApiError)) throw new Error(`expected an ApiError, got ${String(error)}`)
  return error
}

describe('request errors the manager reads', () => {
  it.each([
    {
      name: 'uses the server message from a JSON error body',
      response: () => Response.json({ error: 'weeklyHours must not exceed 168' }, { status: 400 }),
      message: 'weeklyHours must not exceed 168',
      status: 400,
    },
    {
      name: 'explains a non-JSON 502 from the proxy',
      response: () => new Response('<html>Bad Gateway</html>', { status: 502 }),
      message: 'The server is unavailable right now (502). Please try again.',
      status: 502,
    },
    {
      name: 'falls back to the status when a JSON body has no error',
      response: () => Response.json({}, { status: 500 }),
      message: 'The server is unavailable right now (500). Please try again.',
      status: 500,
    },
    {
      name: 'falls back to status and text for a non-JSON 4xx',
      response: () => new Response('nope', { status: 404, statusText: 'Not Found' }),
      message: 'Request failed (404 Not Found)',
      status: 404,
    },
  ])('$name', async ({ response, message, status }) => {
    fetchMock.mockResolvedValue(response())

    const error = await saveError()

    expect(error.message).toBe(message)
    expect(error.status).toBe(status)
  })

  it('turns a network failure into a status 0 error', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))

    const error = await saveError()

    expect(error.status).toBe(0)
    expect(error.message).toBe('Could not reach the server. Check your connection and try again.')
  })
})

describe('requests', () => {
  it('sends weekly hours as a JSON PATCH and returns the saved person', async () => {
    const saved = { id: 7, name: 'Sanne Lindqvist', weeklyHours: 30 }
    fetchMock.mockResolvedValue(Response.json(saved))

    await expect(updateWeeklyHours(7, 30)).resolves.toEqual(saved)

    expect(fetchMock).toHaveBeenCalledWith('/api/people/7', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ weeklyHours: 30 }),
    })
  })

  it('asks for the range in the query string and passes the abort signal', async () => {
    fetchMock.mockResolvedValue(Response.json({ from: '2026-01-05', to: '2026-01-11', weeks: ['2026-01-05'], people: [] }))
    const signal = new AbortController().signal

    await fetchCapacity('2026-01-05', '2026-01-11', signal)

    expect(fetchMock).toHaveBeenCalledWith('/api/capacity?from=2026-01-05&to=2026-01-11', { signal })
  })
})
