import { useSyncExternalStore } from 'react'

// Re-renders when the query flips, e.g. when a phone rotates. Without
// matchMedia (tests, old browsers) it reports false, the narrow layout.
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      if (!window.matchMedia) return () => {}
      const list = window.matchMedia(query)
      list.addEventListener('change', onChange)
      return () => list.removeEventListener('change', onChange)
    },
    () => window.matchMedia?.(query).matches ?? false,
  )
}
