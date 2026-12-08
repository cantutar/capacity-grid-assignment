package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"time"
)

const dateLayout = "2006-01-02"

// maxWeeks caps one request at roughly two years, the history production keeps.
// Beyond that the response grows linearly with no use for a single screen.
const maxWeeks = 106

// minYear and maxYear keep week math away from years that do not format as
// YYYY-MM-DD (from=9999-12-31 would otherwise return a to in year 10000).
const (
	minYear = 1900
	maxYear = 2200
)

type capacityResponse struct {
	From   string           `json:"from"`
	To     string           `json:"to"`
	Weeks  []string         `json:"weeks"`
	People []personCapacity `json:"people"`
}

// personCapacity holds one value per entry in capacityResponse.Weeks, by index.
// Parallel arrays keep the payload small for thousands of rows.
type personCapacity struct {
	ID          int       `json:"id"`
	Name        string    `json:"name"`
	WeeklyHours float64   `json:"weeklyHours"`
	Allocated   []float64 `json:"allocated"`
	Capacity    []float64 `json:"capacity"`
}

// handleCapacity serves GET /api/capacity?from=YYYY-MM-DD&to=YYYY-MM-DD.
// The range is widened to whole ISO weeks (Monday to Sunday).
func (s *server) handleCapacity(w http.ResponseWriter, r *http.Request) {
	rng, err := parseWeekRange(r.URL.Query().Get("from"), r.URL.Query().Get("to"))
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	resp, err := s.loadCapacity(r.Context(), rng)
	if errors.Is(err, context.Canceled) {
		// The client went away (for example it moved to another week): nobody
		// is left to answer and it is not a server fault.
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "could not load capacity")
		logError("load capacity", err)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

// weekRange is a range of whole weeks: from is a Monday, to is a Sunday.
type weekRange struct {
	from time.Time
	to   time.Time
}

func (r weekRange) weekStarts() []time.Time {
	var weeks []time.Time
	for d := r.from; d.Before(r.to); d = d.AddDate(0, 0, 7) {
		weeks = append(weeks, d)
	}
	return weeks
}

func parseWeekRange(fromParam, toParam string) (weekRange, error) {
	from, err := time.Parse(dateLayout, fromParam)
	if err != nil {
		return weekRange{}, fmt.Errorf("from must be a date in YYYY-MM-DD format")
	}
	to, err := time.Parse(dateLayout, toParam)
	if err != nil {
		return weekRange{}, fmt.Errorf("to must be a date in YYYY-MM-DD format")
	}
	if from.Year() < minYear || to.Year() > maxYear {
		return weekRange{}, fmt.Errorf("dates must be between %d and %d", minYear, maxYear)
	}
	if to.Before(from) {
		return weekRange{}, fmt.Errorf("to must not be before from")
	}

	rng := weekRange{from: mondayOf(from), to: mondayOf(to).AddDate(0, 0, 6)}
	if n := len(rng.weekStarts()); n > maxWeeks {
		return weekRange{}, fmt.Errorf("range spans %d weeks, the maximum is %d", n, maxWeeks)
	}
	return rng, nil
}

func mondayOf(d time.Time) time.Time {
	daysSinceMonday := (int(d.Weekday()) + 6) % 7
	return d.AddDate(0, 0, -daysSinceMonday)
}

// capacityQuery returns one row per person per week, people without
// assignments included as zero.
//
// Allocation rule: hours_per_day counts on working days (Monday to Friday)
// only, so each assignment contributes hours_per_day times the number of
// weekdays it shares with the week. Rows are summed as they are: the seed
// splits one allocation into several rows that only add up together.
//
// Capacity is weekly_hours for every week, since the schema keeps no history
// of it. It is returned per week so that time off or holidays can change it
// later without changing the API.
const capacityQuery = `
WITH weeks AS (
	-- An integer series, so the planner knows the week count instead of
	-- guessing 1000 rows for a date series.
	SELECT $1::date + 7 * i AS week_start FROM generate_series(0, $2::int - 1) AS i
),
allocated AS (
	SELECT a.person_id,
	       w.week_start,
	       sum(a.hours_per_day * (least(a.end_date, w.week_start + 4) - greatest(a.start_date, w.week_start) + 1)) AS hours
	FROM weeks w
	JOIN assignments a
	  ON a.start_date <= w.week_start + 4
	 AND a.end_date >= w.week_start
	GROUP BY a.person_id, w.week_start
)
SELECT p.id,
       p.name,
       p.weekly_hours::float8,
       w.week_start,
       coalesce(al.hours, 0)::float8
FROM people p
CROSS JOIN weeks w
LEFT JOIN allocated al ON al.person_id = p.id AND al.week_start = w.week_start
ORDER BY p.name, p.id, w.week_start`

func (s *server) loadCapacity(ctx context.Context, rng weekRange) (capacityResponse, error) {
	weekStarts := rng.weekStarts()
	resp := capacityResponse{
		From:   rng.from.Format(dateLayout),
		To:     rng.to.Format(dateLayout),
		Weeks:  make([]string, len(weekStarts)),
		People: []personCapacity{},
	}
	weekIndex := make(map[string]int, len(weekStarts))
	for i, d := range weekStarts {
		resp.Weeks[i] = d.Format(dateLayout)
		weekIndex[resp.Weeks[i]] = i
	}

	rows, err := s.db.Query(ctx, capacityQuery, rng.from, len(weekStarts))
	if err != nil {
		return capacityResponse{}, err
	}
	defer rows.Close()

	for rows.Next() {
		var (
			id                 int
			name               string
			weeklyHours, hours float64
			weekStart          time.Time
		)
		if err := rows.Scan(&id, &name, &weeklyHours, &weekStart, &hours); err != nil {
			return capacityResponse{}, err
		}
		if n := len(resp.People); n == 0 || resp.People[n-1].ID != id {
			resp.People = append(resp.People, personCapacity{
				ID:          id,
				Name:        name,
				WeeklyHours: weeklyHours,
				Allocated:   make([]float64, len(weekStarts)),
				Capacity:    make([]float64, len(weekStarts)),
			})
		}
		p := &resp.People[len(resp.People)-1]
		i := weekIndex[weekStart.Format(dateLayout)]
		p.Allocated[i] = hours
		p.Capacity[i] = weeklyHours
	}
	return resp, rows.Err()
}
