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
