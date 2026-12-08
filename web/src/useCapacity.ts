import { keepPreviousData, queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchCapacity, updateWeeklyHours } from './api'

const capacityKey = ['capacity'] as const

export function capacityQueryOptions(from: string, to: string) {
  return queryOptions({
    queryKey: [...capacityKey, from, to],
    queryFn: ({ signal }) => fetchCapacity(from, to, signal),
    // Keep the previous range on screen while the next one loads, so moving
    // a week does not blank the grid.
    placeholderData: keepPreviousData,
  })
}

export function useCapacity(from: string, to: string) {
  return useQuery(capacityQueryOptions(from, to))
}

// After a save, every cached range is stale: weekly hours have no history, so
// capacity changes in every week. Rather than patch the cache with a copy of
// the server's capacity rule, invalidate all ranges and let the server
// recompute. Only the visible range refetches now; others refetch when shown.
export function useUpdateWeeklyHours() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, weeklyHours }: { id: number; weeklyHours: number }) => updateWeeklyHours(id, weeklyHours),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: capacityKey }),
  })
}
