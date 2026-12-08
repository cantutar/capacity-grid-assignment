package main

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// seededDB connects to the seeded database, or skips the test when
// TEST_DATABASE_URL is not set (see .notes/worklog.md for the command).
func seededDB(t *testing.T) *pgxpool.Pool {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	db, err := pgxpool.New(context.Background(), dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	return db
}

// perDayQuery is an independent oracle for capacityQuery: it walks every day
// of every assignment by integer offset, keeps Monday to Friday, and buckets
// each day into its ISO week. It shares no week arithmetic with the real
// query, so it checks the overlap and least/greatest math. It does not check
// the Mon-Fri rule itself, which both encode on purpose.
const perDayQuery = `
SELECT a.person_id,
       to_char(day - (extract(isodow FROM day)::int - 1), 'YYYY-MM-DD') AS week_start,
       sum(a.hours_per_day)::float8
FROM assignments a
CROSS JOIN LATERAL generate_series(0, a.end_date - a.start_date) AS i
CROSS JOIN LATERAL (SELECT a.start_date + i AS day) d
WHERE a.end_date >= $1 AND a.start_date <= $2
  AND extract(isodow FROM day) < 6
  AND day BETWEEN $1 AND $2
GROUP BY 1, 2`

func TestLoadCapacityMatchesPerDayOracle(t *testing.T) {
	db := seededDB(t)
	ctx := context.Background()

	ranges := []struct {
		name     string
		from, to string
	}{
		{name: "full seed range", from: "2025-06-02", to: "2027-01-03"},
		{name: "starts and ends mid-week", from: "2025-12-31", to: "2026-02-11"},
		{name: "single week", from: "2026-03-11", to: "2026-03-11"},
		{name: "before the first assignment", from: "2025-05-01", to: "2025-06-15"},
		{name: "past the last assignment", from: "2026-12-20", to: "2027-02-01"},
	}
	for _, r := range ranges {
		t.Run(r.name, func(t *testing.T) {
			rng, err := parseWeekRange(r.from, r.to)
			if err != nil {
				t.Fatal(err)
			}
			resp, err := (&server{db: db}).loadCapacity(ctx, rng)
			if err != nil {
				t.Fatal(err)
			}
			assertShape(t, resp)

			want := oracleHours(t, db, rng)
			weeklyHours := peopleWeeklyHours(t, db)
			if len(resp.People) != len(weeklyHours) {
				t.Errorf("got %d people, want %d", len(resp.People), len(weeklyHours))
			}
			mismatches := 0
			for _, p := range resp.People {
				for i, week := range resp.Weeks {
					key := fmt.Sprintf("%d/%s", p.ID, week)
					if math.Abs(p.Allocated[i]-want[key]) > 1e-9 {
						mismatches++
						if mismatches <= 5 {
							t.Errorf("person %d week %s allocated = %v, oracle says %v", p.ID, week, p.Allocated[i], want[key])
						}
					}
					delete(want, key)
					if p.Capacity[i] != weeklyHours[p.ID] {
						t.Errorf("person %d week %s capacity = %v, want %v", p.ID, week, p.Capacity[i], weeklyHours[p.ID])
					}
				}
			}
			if mismatches > 0 {
				t.Errorf("%d cells differ from the per-day oracle", mismatches)
			}
			for key, hours := range want {
				t.Errorf("oracle has %v hours for %s, missing from the response", hours, key)
			}
		})
	}
}

func assertShape(t *testing.T, resp capacityResponse) {
	t.Helper()
	if len(resp.Weeks) == 0 {
		t.Fatal("no weeks in response")
	}
	if resp.From != resp.Weeks[0] {
		t.Errorf("from = %s, want first week %s", resp.From, resp.Weeks[0])
	}
	for _, w := range resp.Weeks {
		d, err := time.Parse(dateLayout, w)
		if err != nil || d.Weekday() != time.Monday {
			t.Errorf("week %q is not a Monday", w)
		}
	}
	for _, p := range resp.People {
		if len(p.Allocated) != len(resp.Weeks) || len(p.Capacity) != len(resp.Weeks) {
			t.Fatalf("person %d has %d allocated and %d capacity values for %d weeks", p.ID, len(p.Allocated), len(p.Capacity), len(resp.Weeks))
		}
	}
}

func oracleHours(t *testing.T, db *pgxpool.Pool, rng weekRange) map[string]float64 {
	t.Helper()
	rows, err := db.Query(context.Background(), perDayQuery, rng.from, rng.to)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	hours := map[string]float64{}
	for rows.Next() {
		var (
			id    int
			week  string
			total float64
		)
		if err := rows.Scan(&id, &week, &total); err != nil {
			t.Fatal(err)
		}
		hours[fmt.Sprintf("%d/%s", id, week)] = total
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	return hours
}

func peopleWeeklyHours(t *testing.T, db *pgxpool.Pool) map[int]float64 {
	t.Helper()
	rows, err := db.Query(context.Background(), `SELECT id, weekly_hours::float8 FROM people`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	hours := map[int]float64{}
	for rows.Next() {
		var (
			id int
			h  float64
		)
		if err := rows.Scan(&id, &h); err != nil {
			t.Fatal(err)
		}
		hours[id] = h
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	return hours
}

// A from in the middle of a week still returns that whole week, not a
// prorated part of it: Ana's Monday to Sunday assignment reads 40, not 24.
func TestCapacityHandlerWidensMidWeekRange(t *testing.T) {
	s := &server{db: seededDB(t)}
	req := httptest.NewRequest(http.MethodGet, "/api/capacity?from=2025-12-31&to=2026-01-02", nil)
	rec := httptest.NewRecorder()

	s.handleCapacity(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body %s", rec.Code, rec.Body.String())
	}
	var resp capacityResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if resp.From != "2025-12-29" || resp.To != "2026-01-04" || len(resp.Weeks) != 1 || resp.Weeks[0] != "2025-12-29" {
		t.Fatalf("range = %s to %s, weeks %v; want 2025-12-29 to 2026-01-04, one week", resp.From, resp.To, resp.Weeks)
	}
	for _, p := range resp.People {
		if p.ID == 1 {
			if p.Allocated[0] != 40 || p.Capacity[0] != 40 {
				t.Errorf("Ana = %v of %v, want 40 of 40", p.Allocated[0], p.Capacity[0])
			}
			return
		}
	}
	t.Fatal("Ana (id 1) missing from response")
}

// The only test that writes: it changes one person's weekly hours, checks the
// PATCH response and the capacity read after it, and restores the original.
func TestUpdatePersonChangesCapacityEverywhere(t *testing.T) {
	db := seededDB(t)
	s := &server{db: db}
	const id = 5

	var original float64
	if err := db.QueryRow(context.Background(), `SELECT weekly_hours::float8 FROM people WHERE id = $1`, id).Scan(&original); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := db.Exec(context.Background(), `UPDATE people SET weekly_hours = $2 WHERE id = $1`, id, original); err != nil {
			t.Errorf("restore weekly hours of person %d to %v: %v", id, original, err)
		}
	})

	const newHours = 12.5
	rec := patchPerson(s, fmt.Sprint(id), fmt.Sprintf(`{"weeklyHours": %v}`, newHours))
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body %s", rec.Code, rec.Body.String())
	}
	var got person
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if got.ID != id || got.WeeklyHours != newHours || got.Name == "" {
		t.Errorf("response = %+v, want id %d with weeklyHours %v", got, id, newHours)
	}

	// weekly_hours has no history, so a past range changes too.
	rng, err := parseWeekRange("2025-06-02", "2025-06-15")
	if err != nil {
		t.Fatal(err)
	}
	resp, err := s.loadCapacity(context.Background(), rng)
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range resp.People {
		if p.ID == id {
			for i, c := range p.Capacity {
				if c != newHours {
					t.Errorf("week %s capacity = %v, want %v", resp.Weeks[i], c, newHours)
				}
			}
			if p.WeeklyHours != newHours {
				t.Errorf("weeklyHours = %v, want %v", p.WeeklyHours, newHours)
			}
			return
		}
	}
	t.Fatalf("person %d missing from capacity response", id)
}

func TestUpdatePersonUnknownID(t *testing.T) {
	s := &server{db: seededDB(t)}
	rec := patchPerson(s, "999999", `{"weeklyHours": 32}`)
	assertJSONError(t, rec, http.StatusNotFound, "person not found")
}

func patchPerson(s *server, id, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodPatch, "/api/people/"+id, strings.NewReader(body))
	req.SetPathValue("id", id)
	rec := httptest.NewRecorder()
	s.handleUpdatePerson(rec, req)
	return rec
}
