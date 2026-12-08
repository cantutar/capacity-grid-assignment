package main

import (
	"context"
	"testing"
	"time"
)

func TestParseWeekRange(t *testing.T) {
	tests := []struct {
		name     string
		from, to string
		wantFrom string
		wantTo   string
		wantErr  bool
	}{
		{name: "already whole weeks", from: "2026-01-05", to: "2026-01-18", wantFrom: "2026-01-05", wantTo: "2026-01-18"},
		{name: "midweek dates widen to Monday and Sunday", from: "2026-01-07", to: "2026-01-14", wantFrom: "2026-01-05", wantTo: "2026-01-18"},
		{name: "Sunday belongs to the week before", from: "2026-01-04", to: "2026-01-04", wantFrom: "2025-12-29", wantTo: "2026-01-04"},
		{name: "single day", from: "2026-01-09", to: "2026-01-09", wantFrom: "2026-01-05", wantTo: "2026-01-11"},
		{name: "two years fits", from: "2025-01-06", to: "2026-12-31", wantFrom: "2025-01-06", wantTo: "2027-01-03"},
		{name: "to before from", from: "2026-01-10", to: "2026-01-09", wantErr: true},
		{name: "over the week cap", from: "2024-01-01", to: "2026-12-31", wantErr: true},
		{name: "missing from", from: "", to: "2026-01-09", wantErr: true},
		{name: "bad to", from: "2026-01-09", to: "09/01/2026", wantErr: true},
		{name: "year that would format past YYYY", from: "9999-12-20", to: "9999-12-31", wantErr: true},
		{name: "exactly the week cap", from: "2025-01-06", to: "2027-01-17", wantFrom: "2025-01-06", wantTo: "2027-01-17"},
		{name: "one week over the cap", from: "2025-01-06", to: "2027-01-18", wantErr: true},
		{name: "first allowed year", from: "1900-01-03", to: "1900-01-03", wantFrom: "1900-01-01", wantTo: "1900-01-07"},
		{name: "last allowed year widens into the next", from: "2200-12-31", to: "2200-12-31", wantFrom: "2200-12-29", wantTo: "2201-01-04"},
		{name: "from before the first allowed year", from: "1899-12-31", to: "1900-01-02", wantErr: true},
		{name: "to after the last allowed year", from: "2200-12-31", to: "2201-01-01", wantErr: true},
		{name: "unpadded month and day", from: "2026-1-5", to: "2026-01-09", wantErr: true},
		{name: "impossible day", from: "2026-02-30", to: "2026-03-09", wantErr: true},
		{name: "timestamp instead of date", from: "2026-01-05T00:00:00Z", to: "2026-01-09", wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := parseWeekRange(tt.from, tt.to)
			if tt.wantErr {
				if err == nil {
					t.Fatalf("want error, got range %v to %v", got.from, got.to)
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if f := got.from.Format(dateLayout); f != tt.wantFrom {
				t.Errorf("from = %s, want %s", f, tt.wantFrom)
			}
			if to := got.to.Format(dateLayout); to != tt.wantTo {
				t.Errorf("to = %s, want %s", to, tt.wantTo)
			}
		})
	}
}

// TestLoadCapacityAgainstSeed checks the allocation rule end to end against
// the hand-made rows at the top of db/seed.sql. Each case below is worked out
// by hand from those rows. It needs the seeded database, so it is skipped
// unless TEST_DATABASE_URL is set (see .notes/worklog.md for the command).
func TestLoadCapacityAgainstSeed(t *testing.T) {
	db := seededDB(t)
	ctx := context.Background()

	rng, err := parseWeekRange("2025-12-29", "2026-01-16")
	if err != nil {
		t.Fatal(err)
	}
	resp, err := (&server{db: db}).loadCapacity(ctx, rng)
	if err != nil {
		t.Fatal(err)
	}

	byID := map[int]personCapacity{}
	for _, p := range resp.People {
		byID[p.ID] = p
	}

	tests := []struct {
		name      string
		personID  int
		allocated []float64
	}{
		// Mon 12-29 to Sun 01-04 at 8h/day: weekend days do not count.
		{name: "Ana, assignment ending on Sunday", personID: 1, allocated: []float64{40, 0, 30}},
		// Fri 01-09 to Mon 01-12 splits across two weeks: 1 day + 1 day.
		{name: "Bo, assignment across a weekend", personID: 2, allocated: []float64{0, 32, 8}},
		{name: "Cem, single-day assignment", personID: 3, allocated: []float64{0, 4, 12}},
		// Two overlapping projects in the week of 01-05: 30 + 15.
		{name: "Dee, overlapping assignments", personID: 4, allocated: []float64{0, 45, 40}},
		{name: "Eli, zero capacity", personID: 5, allocated: []float64{0, 20, 0}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			p, ok := byID[tt.personID]
			if !ok {
				t.Fatalf("person %d missing from response", tt.personID)
			}
			for i, want := range tt.allocated {
				if p.Allocated[i] != want {
					t.Errorf("week %s allocated = %v, want %v", resp.Weeks[i], p.Allocated[i], want)
				}
			}
		})
	}

	if len(resp.People) != 500 {
		t.Errorf("got %d people, want all 500 including those without assignments", len(resp.People))
	}
}

func TestMondayOf(t *testing.T) {
	for day := 5; day <= 11; day++ {
		d := time.Date(2026, 1, day, 0, 0, 0, 0, time.UTC)
		if got := mondayOf(d).Format(dateLayout); got != "2026-01-05" {
			t.Errorf("mondayOf(%s) = %s, want 2026-01-05", d.Format(dateLayout), got)
		}
	}
}
