# Decisions

Yours to write, not your AI's. Short is good — bullets are fine, and half a page is
plenty. We read this first.

## What did the spec not tell you?

There are things this brief doesn't specify. Which ones did you hit, what did you decide,
and why?

- **Do weekends count?** Monday to Friday only. On the hand-made rows that gives round numbers (Ana 40/40 in the week of 2025-12-29, 56/40 if weekends counted), and about 46k assignments end on a Saturday or Sunday, which reads like "until the end of the week". No holiday data, so 1 January counts as a working day.
- **What is a week?** ISO, Monday to Sunday. The API widens from/to to whole weeks and returns the range it used, so the client never guesses.
- **Capacity history.** weekly_hours has none, so one edit changes every week, past ones included. Capacity is still returned per week, so time off or holidays can vary it later without an API change.
- **After a save.** No optimistic update and no hand-patching of the cache: the save invalidates every cached range and the visible one refetches (~0.16 s for 4 weeks). Patching would copy the server's capacity rule into the client. The editor stays in "Saving" until fresh numbers arrive.
- **Failed save.** The typed value stays, the server's message shows inline with Retry and Cancel, and the grid keeps the last saved numbers.
- **"Their team".** The schema has no teams, so everyone is shown.
- **Scale.** Allocation is summed in SQL per person per week (overlap join plus a weekday count), with no per-day expansion. Requests are capped at about two years (106 weeks).

## What did you notice that looked wrong?

Anything in the output that didn't match what you expected. Whether you fixed it or left
it, we want to know you saw it.

- The seed splits each allocation into 15 rows (14 at x, one at 2x). They are summed as they are, never deduplicated.
- Eli Nakamura has 0 weekly hours and 20h allocated: shown as over, no divide by zero.
- Names sort by the database collation, so "Fatima Öztürk" comes after "Fatima Yilmaz". Left as is.
- The full seed range (83 weeks x 500 people) was slow to render as a plain table (~3.8 s), so the grid now virtualizes rows.
- Every cell was cross-checked against a separate day-by-day query: 41,500 cells, 0 mismatches.
- On Windows, the Vite dev server inside the web container misses file changes from the bind mount, so hot reload silently serves stale code until the container restarts. I ran the dev server on the host (`npm ci && npm run dev` in web/, API still in Compose) instead of changing the fixed run setup.

## What did the AI get wrong that you caught?

One concrete example. Every real session has one.

- Its first grid used keepPreviousData to keep the old range on screen while the next one loads, but only showed an error when there was no data at all. A failed load after navigating would have silently left the previous weeks on screen under the new dates. Fixed: the error now shows above the old grid and says it is the last range that loaded.

## What would you do differently with a week?

- Page people in the API (the grid virtualizes rows, but the payload still holds everyone)
- A team filter
- An index on assignments (person_id, start_date, end_date), or a weekly rollup table
- Capacity history (dated weekly_hours), plus time off and holidays
- A drill-down showing which assignments make up a cell
