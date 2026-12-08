package main

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5"
)

// maxBodyBytes is far above any valid body; it only stops a client from
// making the server buffer an arbitrarily large one.
const maxBodyBytes = 1 << 10

// maxWeeklyHours is the number of hours in a week: anything above it is a typo.
const maxWeeklyHours = 168

type updatePersonRequest struct {
	WeeklyHours *float64 `json:"weeklyHours"`
}

type person struct {
	ID          int     `json:"id"`
	Name        string  `json:"name"`
	WeeklyHours float64 `json:"weeklyHours"`
}

// handleUpdatePerson serves PATCH /api/people/{id} with {"weeklyHours": n}
// and returns the updated person.
func (s *server) handleUpdatePerson(w http.ResponseWriter, r *http.Request) {
	// ParseInt with 32 bits matches the serial column, so an id Postgres cannot
	// hold is a 400 here rather than a 500 from the driver.
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 32)
	if err != nil || id <= 0 {
		writeError(w, http.StatusBadRequest, "id must be a positive integer")
		return
	}

	var req updatePersonRequest
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&req); err != nil || dec.Decode(&struct{}{}) != io.EOF {
		writeError(w, http.StatusBadRequest, "body must be JSON like {\"weeklyHours\": 32}")
		return
	}
	if msg := validateWeeklyHours(req.WeeklyHours); msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}

	var p person
	err = s.db.QueryRow(r.Context(),
		`UPDATE people SET weekly_hours = $2 WHERE id = $1
		 RETURNING id, name, weekly_hours::float8`,
		id, *req.WeeklyHours,
	).Scan(&p.ID, &p.Name, &p.WeeklyHours)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "person not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "could not save weekly hours")
		logError("update person", err)
		return
	}
	writeJSON(w, http.StatusOK, p)
}

func validateWeeklyHours(h *float64) string {
	switch {
	case h == nil:
		return "weeklyHours is required"
	case *h < 0:
		return "weeklyHours must not be negative"
	case *h > maxWeeklyHours:
		return "weeklyHours must not exceed 168"
	default:
		return ""
	}
}
