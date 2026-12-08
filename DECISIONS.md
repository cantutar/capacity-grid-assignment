# Decisions

Yours to write, not your AI's. Short is good — bullets are fine, and half a page is
plenty. We read this first.

## What did the spec not tell you?

There are things this brief doesn't specify. Which ones did you hit, what did you decide,
and why?

- **Do weekends count?** Monday to Friday only. On the hand-made rows that gives round numbers (Ana 40/40 in the week of 2025-12-29, 56/40 if weekends counted), and about 46k assignments end on a Saturday or Sunday, which reads like "until the end of the week". No holiday data, so 1 January counts as a working day.
- **What is a week?** ISO, Monday to Sunday. The API widens from/to to whole weeks and returns the range it used, so the client never guesses.
- **Capacity history.** weekly_hours has none, so one edit changes every week, past ones included. Capacity is still returned per week, so time off or holidays can vary it later without an API change.
- **After a save.** No optimistic update and no hand-patching of the cache: the save invalidates every cached range and the visible one refetches (about 20 ms for 8 weeks). Patching would copy the server's capacity rule into the client. The editor stays in "Saving" until fresh numbers arrive.
- **Failed save.** The typed value stays, the server's message shows inline with Retry and Cancel, and the grid keeps the last saved numbers.
- **"Their team".** The schema has no teams, so everyone is shown.
- **Scale.** Allocation is summed in SQL per person per week (overlap join plus a weekday count), with no per-day expansion. Requests are capped at about two years (106 weeks).
- **Filters live in the client.** Name, weekly hours and load status ("over", "90% or more", "nothing allocated" in the loaded weeks) filter the 500 loaded rows with TanStack Table. Fine at this size; with thousands of people they belong in the API next to paging.
- **Date range.** The picker selects whole weeks (first click, then last), because the API answers in weeks anyway.
- **Phones and dark mode.** Managers check this on the go too: below 640px the page scrolls, the grid keeps a pinned, narrower name column, the filters scroll sideways instead of widening the page, and the picker shows one month. Dark mode follows the OS unless toggled. Next on mobile: a more compact header and date controls.

## What did you notice that looked wrong?

Anything in the output that didn't match what you expected. Whether you fixed it or left
it, we want to know you saw it.

- The seed splits each allocation into 15 rows (14 at x, one at 2x). They are summed as they are, never deduplicated.
- Eli Nakamura has 0 weekly hours and 20h allocated: shown as over, no divide by zero.
- Names sort by the database collation, so "Fatima Öztürk" comes after "Fatima Yilmaz". Left as is.
- The full seed range (83 weeks x 500 people) was slow to render as a plain table (~3.8 s), so the grid now virtualizes rows. Scrolling still stuttered (37 ms per frame); memoized rows and a fixed row height brought it to about 9 ms.
- Every request took about 0.33 s, even for one week. EXPLAIN ANALYZE: Postgres JIT-compiled the query for about 200 ms because the planner guessed 1000 rows for the week series. The series now carries the real week count and the API turns JIT off for its connections: 8 weeks went from 340 ms to 19 ms, two years from 330 ms to 182 ms.
- govulncheck flagged GO-2026-6629 in golang.org/x/text (reachable through pgx). Bumped to the fixed version.
- Every cell was cross-checked against a separate day-by-day query: 41,500 cells, 0 mismatches.
- On Windows, the Vite dev server inside the web container misses file changes from the bind mount, so hot reload silently serves stale code until the container restarts. I ran the dev server on the host (`npm ci && npm run dev` in web/, API still in Compose) instead of changing the fixed run setup.

## What did the AI get wrong that you caught?

One concrete example. Every real session has one.

- Its first grid used keepPreviousData to keep the old range on screen while the next one loads, but only showed an error when there was no data at all. A failed load after navigating would have silently left the previous weeks on screen under the new dates. Fixed: the error now shows above the old grid and says it is the last range that loaded.
- Its first filters rebuilt the TanStack filter state on every render, which froze the grid on a filter click. It also reported the double scrollbar as fixed when it wasn't; checking in the browser showed screen-reader-only labels escaping the scroll box.

## What would you do differently with a week?

In order of value:

- **Playwright end-to-end tests.** Unit and component tests cover the rules and the UI pieces, and the API is tested against the real database, but nothing drives the real stack: pick a range, edit hours, see every week change, watch a failed save. That is the flow most likely to break and the cheapest to protect.
- **Capacity history.** Today one edit to weekly hours rewrites every past week too. For a manager that means old reports quietly change, which is a real bug, not a missing feature. Dated weekly_hours (valid from) plus time off and holidays.
- **Move filtering and paging to the API, at Toggl scale.** With 500 people the whole range is about 300 KB and filtering in the browser is instant, so I kept it client side on purpose; doing it server side here would add API surface and tests for no visible gain. With thousands of people per organisation the payload, not the render, becomes the cost: page people, filter by status and hours in SQL, and keep the same response shape.
- **Make long ranges cheap.** The query joins every week against every earlier assignment. Expanding each overlapping assignment into its own weeks, or a weekly rollup table updated on write, keeps two-year reports flat as data grows.
- **More precise cache updates.** A save invalidates every cached range. Simple and always correct here, but on a team overview page where the same person appears in several views I would invalidate by person and range instead.
- **Richer filtering and display controls:** a team filter once teams exist, show or hide columns (for example weekly hours, or past weeks), filter by a single week instead of the whole range, and keep filters in the URL so a manager can share a view.
- **A drill-down** showing which assignments make up a cell.
