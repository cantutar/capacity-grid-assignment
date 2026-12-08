package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// These requests all fail validation, so the handlers return before touching
// the database and a server with a nil pool is enough.

func TestUpdatePersonRejectsBadInput(t *testing.T) {
	tests := []struct {
		name    string
		id      string
		body    string
		wantErr string
	}{
		{name: "id not a number", id: "abc", body: `{"weeklyHours": 32}`, wantErr: "id must be a positive integer"},
		{name: "id zero", id: "0", body: `{"weeklyHours": 32}`, wantErr: "id must be a positive integer"},
		{name: "id negative", id: "-3", body: `{"weeklyHours": 32}`, wantErr: "id must be a positive integer"},
		{name: "id over int32", id: "2147483648", body: `{"weeklyHours": 32}`, wantErr: "id must be a positive integer"},
		{name: "empty body", id: "1", body: ``, wantErr: `body must be JSON like {"weeklyHours": 32}`},
		{name: "not JSON", id: "1", body: `weeklyHours=32`, wantErr: `body must be JSON like {"weeklyHours": 32}`},
		{name: "hours as a string", id: "1", body: `{"weeklyHours": "32"}`, wantErr: `body must be JSON like {"weeklyHours": 32}`},
		{name: "unknown field", id: "1", body: `{"weekly_hours": 32}`, wantErr: `body must be JSON like {"weeklyHours": 32}`},
		{name: "trailing JSON", id: "1", body: `{"weeklyHours": 32}{"weeklyHours": 99}`, wantErr: `body must be JSON like {"weeklyHours": 32}`},
		{name: "oversized body", id: "1", body: `{"weeklyHours": 32` + strings.Repeat(" ", maxBodyBytes) + `}`, wantErr: `body must be JSON like {"weeklyHours": 32}`},
		{name: "missing weeklyHours", id: "1", body: `{}`, wantErr: "weeklyHours is required"},
		{name: "null weeklyHours", id: "1", body: `{"weeklyHours": null}`, wantErr: "weeklyHours is required"},
		{name: "negative weeklyHours", id: "1", body: `{"weeklyHours": -0.5}`, wantErr: "weeklyHours must not be negative"},
		{name: "more hours than a week has", id: "1", body: `{"weeklyHours": 168.5}`, wantErr: "weeklyHours must not exceed 168"},
	}
	s := &server{}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPatch, "/api/people/"+tt.id, strings.NewReader(tt.body))
			req.SetPathValue("id", tt.id)
			rec := httptest.NewRecorder()

			s.handleUpdatePerson(rec, req)

			assertJSONError(t, rec, http.StatusBadRequest, tt.wantErr)
		})
	}
}

func TestValidateWeeklyHours(t *testing.T) {
	tests := []struct {
		name  string
		hours *float64
		want  string
	}{
		{name: "missing", hours: nil, want: "weeklyHours is required"},
		{name: "zero is allowed", hours: ptr(0), want: ""},
		{name: "fractional", hours: ptr(37.5), want: ""},
		{name: "a full week is allowed", hours: ptr(168), want: ""},
		{name: "just below zero", hours: ptr(-0.01), want: "weeklyHours must not be negative"},
		{name: "just above a week", hours: ptr(168.01), want: "weeklyHours must not exceed 168"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := validateWeeklyHours(tt.hours); got != tt.want {
				t.Errorf("validateWeeklyHours = %q, want %q", got, tt.want)
			}
		})
	}
}

func TestCapacityRejectsBadRange(t *testing.T) {
	tests := []struct {
		name    string
		query   string
		wantErr string
	}{
		{name: "no parameters", query: "", wantErr: "from must be a date in YYYY-MM-DD format"},
		{name: "missing to", query: "from=2026-01-05", wantErr: "to must be a date in YYYY-MM-DD format"},
		{name: "to before from", query: "from=2026-01-12&to=2026-01-05", wantErr: "to must not be before from"},
		{name: "over the cap", query: "from=2024-01-01&to=2026-12-31", wantErr: "range spans 157 weeks, the maximum is 106"},
		{name: "out of year bounds", query: "from=1800-01-01&to=2026-01-05", wantErr: "dates must be between 1900 and 2200"},
	}
	s := &server{}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, "/api/capacity?"+tt.query, nil)
			rec := httptest.NewRecorder()

			s.handleCapacity(rec, req)

			assertJSONError(t, rec, http.StatusBadRequest, tt.wantErr)
		})
	}
}

// assertJSONError checks the {"error": msg} contract that web/src/api.ts reads.
func assertJSONError(t *testing.T, rec *httptest.ResponseRecorder, wantStatus int, wantMsg string) {
	t.Helper()
	if rec.Code != wantStatus {
		t.Errorf("status = %d, want %d", rec.Code, wantStatus)
	}
	if ct := rec.Header().Get("Content-Type"); ct != "application/json" {
		t.Errorf("Content-Type = %q, want application/json", ct)
	}
	var body struct {
		Error string `json:"error"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("body is not JSON: %v (%q)", err, rec.Body.String())
	}
	if body.Error != wantMsg {
		t.Errorf("error = %q, want %q", body.Error, wantMsg)
	}
}

func ptr(f float64) *float64 { return &f }
