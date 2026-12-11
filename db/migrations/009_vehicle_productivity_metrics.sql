-- Explicit link from vehicle sessions to worked hours for payroll /
-- productivity reporting. Sessions stay independent; metrics rows are how
-- vehicle use is attributed to a time entry.

CREATE TABLE vehicle_productivity_metrics (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    vehicle_session_id  uuid NOT NULL
                        REFERENCES vehicle_sessions (id) ON DELETE CASCADE,
    time_entry_id       uuid NOT NULL
                        REFERENCES time_entries (id) ON DELETE CASCADE,
    location_id         uuid NOT NULL REFERENCES locations (id),
    metric_key          text NOT NULL DEFAULT 'vehicle_hours',
    metric_value        numeric(14, 4) NOT NULL,
    unit                text NOT NULL DEFAULT 'hours',
    -- Optional overlap of session duration with payable worked time (seconds).
    attributable_work_seconds integer
                        CHECK (
                            attributable_work_seconds IS NULL
                            OR attributable_work_seconds >= 0
                        ),
    notes               text,
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT vehicle_productivity_metrics_unique
        UNIQUE (vehicle_session_id, time_entry_id, metric_key)
);

CREATE INDEX vehicle_productivity_metrics_time_entry_idx
    ON vehicle_productivity_metrics (time_entry_id);
CREATE INDEX vehicle_productivity_metrics_location_idx
    ON vehicle_productivity_metrics (location_id);
CREATE INDEX vehicle_productivity_metrics_session_idx
    ON vehicle_productivity_metrics (vehicle_session_id);
