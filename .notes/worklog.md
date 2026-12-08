# Worklog

Running notes on how this got built — decisions, assumptions, dead ends, and anything
left unfinished. Append as you go; a line or two per entry is right.

---

## Backend

- Seed shape: each allocation is split into 15 rows (14 at x, one at 2x) that add up to plain hours per day (for example 8h). Rows are summed as they are, never deduplicated. Values are hours, not day fractions.
- hours_per_day counts Monday to Friday only. Spec is silent; Mon-Fri gives round numbers on the hand-made rows (Ana 40/40 in week 2025-12-29, 56/40 if weekends counted) and ~46k assignments end on a Saturday or Sunday, which reads like "until end of week". No holiday data, so 2026-01-01 counts as a working day.
- Weeks are ISO, Monday to Sunday. The API widens from/to to whole weeks and returns the effective range plus the week list, so the client never guesses the boundaries.
- Allocation is aggregated per person per week in SQL (overlap join on weeks, weekday count from least/greatest), not by expanding days. Query is driven from people, so people with no assignments show as 0.
- weekly_hours has no history: one edit changes capacity for every week, past ones included. Capacity is still returned per week so time off or holidays can vary it later without an API change.
- Response uses parallel arrays (weeks[i] matches allocated[i] and capacity[i]) to keep the payload small. Full seed range (83 weeks, 500 people): ~260 KB, ~0.5 s end to end, query ~360 ms in EXPLAIN ANALYZE (index scan on (start_date, end_date) per week, 83 loops).
- Range is capped at 106 weeks (about two years, the production history). 400 with a readable message for bad dates, to before from, and over the cap.
- Deferred for production scale: paging or virtualizing people (thousands of rows), filtering by team (schema has no teams, so "their team" is everyone), and an index on assignments (person_id, start_date, end_date) or a weekly rollup table. Schema is fixed here, so index ideas stay as notes.
- PATCH /api/people/{id} takes {"weeklyHours": n}, 0 to 168, returns the updated person. 404 for an unknown id. Unknown fields rejected so a typo like "weekly_hours" is not a silent no-op.
- Integration test checks the hand-made rows (Sunday end, Fri to Mon across a weekend, overlaps, zero capacity) against the real query. Run it with:
  docker run --rm --network capacity-grid-assignment_default -v "$PWD/api:/src" -w /src -e TEST_DATABASE_URL=postgres://capacity:capacity@db:5432/capacity?sslmode=disable golang:1.26-alpine go test ./...
- My own slip, caught: an early awk check over the seed printed "end<start" over a count of end > start. No reversed ranges exist; the label was wrong.

## Frontend

- Added TanStack Query (installed with npm inside the web container, since compose runs npm). Query key is ['capacity', from, to].
- After a save: no optimistic update and no hand-patching of the cache. The mutation invalidates every cached capacity range and the visible one refetches. Reason: weekly_hours has no history, so one edit changes capacity in every week of every range, and patching the cache would copy the server's capacity rule into the client. Cost is one extra request (about 1/10 s for 4 weeks). The editor stays in "Saving..." until the refetch lands, so the manager never sees half-updated numbers.
- Failed save: the editor stays open with the typed value, shows the server's message inline, and offers Retry or Cancel. The grid keeps the last saved numbers. Verified by stopping the api container mid-session: 502, Retry after restart saved and refreshed the row.
- Navigation keeps the previous range on screen (keepPreviousData, dimmed) instead of blanking. A failed range load shows an error banner above the old grid, not a silently stale grid.
- Date math is on YYYY-MM-DD strings through UTC accessors; Vitest runs it with TZ=America/Los_Angeles to catch the classic off-by-one-day bug.
- Over-allocation is allocated > capacity (40/40 is full, not over). Zero capacity with any allocation is over and never divides by zero. Amber at 90% or more.
- 4xx queries are not retried (a bad range will not fix itself); others retry twice.
- Not done: row virtualization or paging for thousands of people, search/filter, a per-week drill-down of which assignments make up a cell.

## Verification

- Cross-checked the API against an independent per-day query (generate_series over each assignment's days, weekdays only, grouped by ISO week) for the full seed range: 41,500 cells, 0 mismatches.
- Full range: 1,626 over-allocated cells across 56 of 83 weeks, max 45h (Dee Okafor, week 2026-01-05, capacity 40). Every person has some allocation in the range.
- Name sort uses the database collation: "Fatima Öztürk" sorts after "Fatima Yilmaz". Left as is; a locale-aware sort belongs with a team or locale setting.
- Seed assignment dates run 2025-06-02 to 2027-01-03, so "This week" (December 2026) still shows data.

## Corrections and later checks

- Correction to the Frontend notes: the refetch after a save measured ~0.16 s for 4 weeks through the dev proxy (I had written 1/10 s before timing it). The TZ check is a manual run, not part of `npm test`: `docker compose exec -e TZ=America/Los_Angeles web npm test`.
- package-lock.json had lost its `libc` fields after an `npm i` on the Windows host, which Alpine needs to pick the right native optional packages. Restored the original lock and reinstalled inside the web container.
- Full seed range in the grid (83 weeks x 500 people, 41,500 cells) renders in ~3.8 s, no errors. Fine for the seed, too slow for thousands of people: row virtualization and paging people on the API are the first things to add.

## UI move to shadcn, and review fixes

- Moved the UI to shadcn (Base UI primitives, nova style) with Tailwind v4. The grid itself stays a plain table styled with Tailwind: the shadcn Table wraps the table in its own overflow container, which breaks the sticky header and first column.
- An independent review pass (fresh agent, no access to my reasoning) re-derived the numbers with its own per-day query: 0 mismatches. It found input-handling gaps, now fixed: ids over int4 gave 500 (now 400), trailing JSON after the body was accepted and body size was unbounded (now rejected, 1 KiB cap), years like 9999 produced a "to" in year 10000 (dates now limited to 1900 to 2200), and a client cancelling a capacity request (navigating away) was logged as an error with a 500 (now ignored).
- Left from that review: no server timeouts (http.ListenAndServe as the scaffold had it), and ids like "+5" or "005" parse as 5. Both harmless here; the first matters before production.

## Lint, TanStack Table, virtualization

- ESLint (typescript-eslint type-checked, react-hooks, react-refresh) added: `docker compose exec web npm run lint`. It found a floating promise in an onClick and non-component exports breaking fast refresh; load rules moved to load.ts with their own tests. shadcn's generated components/ui is excluded, since it is updated through the CLI.
- Grid moved to TanStack Table v8 with shadcn table parts, rows virtualized with TanStack Virtual. v9 of TanStack Table is out but its API is new to me, so I pinned v8 rather than guess. Full seed range now renders in ~1.3 s instead of ~3.8 s, with ~27 rows in the DOM; scrolled to row 500 and back to check.
- Sorting on every column. Week columns sort by hours over capacity (allocated minus capacity), so descending puts the most over-committed people first.
- One react-hooks warning stays: useReactTable is flagged as incompatible with React Compiler memoization. The project does not use the compiler, so it has no effect here.
- On Windows, Vite inside the container misses file changes from the bind mount; restarting the web container picks them up. Not an issue on macOS or Linux, and polling would mean touching the run setup, so I left it.
- golangci-lint: the v2.6 image is built with Go 1.25 and refuses a go 1.26 module. go vet and gofmt are clean.

## More tests (second agent pass)

- A separate agent added tests only, no production changes: PATCH and GET 400 paths with httptest (nil db, they return before the DB), the per-day oracle compared on five ranges (full seed, mid-week, single week, before and after the data), a PATCH that changes a past week's capacity and restores itself, and hook tests showing a save invalidates every cached range, stays pending until the refetch lands, and a failed save touches nothing. Go 18 to 64 test runs, web 14 to 25. It found no logic errors.
- Its notes I kept as known: JSON keys match case-insensitively in Go (`{"WEEKLYHOURS": 5}` is accepted), and Vitest globals are off, so component tests must call cleanup() themselves.
- npm audit reports vite 8.2.2 (pinned by the scaffold) and a few transitive packages. Left as is: the vite fix is outside the pinned version, and audit fixes from the Windows host rewrite the lock file.

## Filters, date picker, scroll performance

- Filters are TanStack column filters: name (deferred with useDeferredValue instead of a debounce, so typing never waits on a fixed delay), weekly hours, and a hidden "status" column that summarises a person across the loaded weeks (over, 90% or more, nothing allocated). Insight from the seed: with "Over capacity" and 40h, only one person remains; over-allocation is almost entirely part-timers planned like full-timers.
- A filter click froze the grid at first: the columnFilters array and columnVisibility object were rebuilt every render, so TanStack recomputed the row model each render while the virtualizer re-rendered. Both are now stable (useMemo and a module constant).
- The page had a second scrollbar: sr-only spans are position absolute, and the scroll box was not positioned, so they escaped it and stretched the page. The scroll box is now relative.
- Week range picker uses shadcn Calendar + Popover. First click picks a week, second click extends in either direction, both snapped to Monday to Sunday. The default range mode only moves the end of an existing range, which felt broken. The generated calendar.tsx imported cn from "cn"; fixed to "@/lib/utils".
- Scroll jank measured in the browser with a rAF loop: 37 ms average per frame, p95 146 ms. Fixes: memoized rows (TanStack keeps Row objects stable), fixed row height so the virtualizer never measures (the estimate had been 41 px against real 45 px rows), and useFlushSync: false as the TanStack Virtual docs suggest for rapid scrolling. Now 8.5 ms average at a normal scroll speed, 11.5 ms when scrolling fast.
- Grid component tests (Vitest + Testing Library): loading then rows, over-allocation marking incl. 40/40 not over and 0 capacity over, summary counts, filters and reset, failed save keeping the typed value with Retry, load error with Try again. jsdom has no layout, so the tests give elements a clientHeight for the virtualizer.

## Go tooling and query latency

- Ran go vet, go fix (Go 1.26 modernizers: `for range 30`, `new(37.5)` replacing a test helper), golangci-lint v2 (0 issues) and govulncheck. govulncheck found GO-2026-6629 in golang.org/x/text v0.39.0, reachable through pgxpool.New; bumped to v0.41.0. go mod tidy also dropped sqlx, which the starter required but nothing used.
- Every capacity request took about 0.33 s even for one week. EXPLAIN ANALYZE showed about 200 ms of JIT compilation: the planner guessed 1000 rows for the date generate_series, the estimated cost crossed jit_above_cost, and JIT then cost more than the query. Two fixes: the week series is an integer series with the real count (planner now estimates exactly), and the pool sets jit=off per connection, since this API serves short interactive queries. 8 weeks: 340 ms to 19 ms. 104 weeks: 330 ms to 182 ms. Golden and per-day oracle tests still pass.
- Left as is: the 104-week sort spills about 3 MB to disk at default work_mem, and the assignment join scans by start_date only. Next step if large ranges matter: expand each overlapping assignment into its own weeks instead of joining every week against every earlier assignment.

## Dark mode and small screens

- Dark mode uses the shadcn theme's `.dark` variables: a toggle in the header, the saved choice in localStorage, otherwise the OS setting. Cell colours were already alpha tints of theme tokens, so they needed no dark variants. `color-scheme: dark` so scrollbars follow.
- Below the lg breakpoint the page scrolls normally and the grid gets a fixed 70dvh box; on large screens it still fills the viewport. The picker shows one month under 640px. Checked at 500px wide: no horizontal page overflow, the name column stays pinned while the grid scrolls sideways.
- Weekly hours filter moved from a toggle group to a shadcn Select: the options come from the data and their number varies, which a row of toggles handles poorly. The CLI again generated select.tsx with `import { cn } from "cn"`; fixed to "@/lib/utils".
- Columns jumped sideways while scrolling: with automatic table layout, widths followed whichever rows the virtualizer had rendered (long names, bold over-allocated cells). The table now uses fixed layout with explicit widths from the TanStack column sizes; long names truncate with a title. Measured across 14 scroll positions: one set of widths.
- Phones (checked with a 390px mobile emulation): the fixed widths put a 220px sticky name column on a 390px screen, and the status filter row widened the page to 442px. The name column is 136px below 640px (useMediaQuery on useSyncExternalStore, so rotating re-renders; the picker uses it too), the filter row scrolls inside itself, and the hours editor uses an icon Cancel and a truncated error so it fits its column at any width.

## Superseded notes

- shadcn components/ui is no longer excluded from ESLint; only react-refresh/only-export-components is off there, since the CLI exports variant helpers next to components.
- golangci-lint v2 now runs with the local Go 1.26 toolchain (`go run .../golangci-lint/v2/cmd/golangci-lint@latest run`): 0 issues.
- The refetch after a save is now about 20 ms for 8 weeks (was ~0.16 s for 4 weeks), after the JIT fix.
