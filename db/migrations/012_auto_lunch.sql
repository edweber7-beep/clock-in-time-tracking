-- Auto-lunch: per-location policy, nullable per-worker overrides, and
-- lunch_break markers for system-generated start/end + notification tracking.
-- Default trigger: offset_from_shift_start (240 minutes after punch-in).
-- Optional alternative: scheduled_time (fixed local clock time).
-- Effective precedence matches breadcrumbs: worker when set → location → off.

-- ---------------------------------------------------------------------------
-- Location defaults
-- ---------------------------------------------------------------------------
ALTER TABLE locations
    ADD COLUMN timezone text NOT NULL DEFAULT 'America/New_York',
    ADD COLUMN auto_lunch_enabled boolean NOT NULL DEFAULT false,
    -- Default trigger: N minutes after time_entry.punched_in_at.
    ADD COLUMN auto_lunch_trigger_type text NOT NULL
        DEFAULT 'offset_from_shift_start'
        CHECK (
            auto_lunch_trigger_type IN (
                'offset_from_shift_start',
                'scheduled_time'
            )
        ),
    -- Minutes after shift start (clock-in). Default 240 = 4 hours.
    ADD COLUMN auto_lunch_offset_minutes integer NOT NULL DEFAULT 240
        CHECK (auto_lunch_offset_minutes > 0),
    -- Optional fixed local wall-clock time (locations.timezone) when
    -- trigger_type = scheduled_time.
    ADD COLUMN auto_lunch_trigger_time time,
    ADD COLUMN auto_lunch_duration_minutes integer NOT NULL DEFAULT 30
        CHECK (auto_lunch_duration_minutes > 0),
    ADD COLUMN auto_lunch_is_paid boolean NOT NULL DEFAULT false,
    ADD CONSTRAINT locations_auto_lunch_trigger_params CHECK (
        auto_lunch_enabled = false
        OR (
            auto_lunch_trigger_type = 'offset_from_shift_start'
            AND auto_lunch_trigger_time IS NULL
        )
        OR (
            auto_lunch_trigger_type = 'scheduled_time'
            AND auto_lunch_trigger_time IS NOT NULL
        )
    );

COMMENT ON COLUMN locations.timezone IS
    'IANA timezone used to interpret auto_lunch_trigger_time.';
COMMENT ON COLUMN locations.auto_lunch_enabled IS
    'Site default for auto lunch; workers may override.';
COMMENT ON COLUMN locations.auto_lunch_trigger_type IS
    'Default offset_from_shift_start (after punch-in); scheduled_time is optional.';
COMMENT ON COLUMN locations.auto_lunch_offset_minutes IS
    'Minutes after time_entry.punched_in_at before auto lunch (default 240).';
COMMENT ON COLUMN locations.auto_lunch_duration_minutes IS
    'Default lunch length before auto clock-back-in (default 30).';

-- ---------------------------------------------------------------------------
-- Worker overrides (NULL = inherit location / fall through to off)
-- ---------------------------------------------------------------------------
ALTER TABLE workers
    ADD COLUMN auto_lunch_enabled boolean,
    ADD COLUMN auto_lunch_trigger_type text
        CHECK (
            auto_lunch_trigger_type IS NULL
            OR auto_lunch_trigger_type IN (
                'offset_from_shift_start',
                'scheduled_time'
            )
        ),
    ADD COLUMN auto_lunch_offset_minutes integer
        CHECK (
            auto_lunch_offset_minutes IS NULL
            OR auto_lunch_offset_minutes > 0
        ),
    ADD COLUMN auto_lunch_trigger_time time,
    ADD COLUMN auto_lunch_duration_minutes integer
        CHECK (
            auto_lunch_duration_minutes IS NULL
            OR auto_lunch_duration_minutes > 0
        ),
    ADD COLUMN auto_lunch_is_paid boolean,
    ADD CONSTRAINT workers_auto_lunch_trigger_params CHECK (
        auto_lunch_trigger_type IS NULL
        OR (
            auto_lunch_trigger_type = 'offset_from_shift_start'
            AND auto_lunch_trigger_time IS NULL
        )
        OR (
            auto_lunch_trigger_type = 'scheduled_time'
            AND auto_lunch_trigger_time IS NOT NULL
        )
    );

COMMENT ON COLUMN workers.auto_lunch_enabled IS
    'NULL inherit; true/false force on/off for this worker.';
COMMENT ON COLUMN workers.auto_lunch_offset_minutes IS
    'NULL inherit; minutes after punch-in when using offset_from_shift_start.';

-- ---------------------------------------------------------------------------
-- Lunch break lifecycle: auto vs manual start/end, notification, early return
-- Auto lunch opens a lunch_breaks row on the open time_entry (does not close
-- the shift). After duration (or earlier if ended_source = manual) the worker
-- is clocked back in by ending the break.
-- ---------------------------------------------------------------------------
ALTER TABLE lunch_breaks
    ADD COLUMN started_source text NOT NULL DEFAULT 'manual'
        CHECK (started_source IN ('auto', 'manual')),
    ADD COLUMN ended_source text
        CHECK (
            ended_source IS NULL
            OR ended_source IN ('auto', 'manual')
        ),
    -- When auto lunch started: planned clock-back-in time (started_at + duration).
    ADD COLUMN scheduled_end_at timestamptz,
    -- When the "take lunch" notification was sent to the worker.
    ADD COLUMN notification_sent_at timestamptz,
    ADD COLUMN ended_early boolean GENERATED ALWAYS AS (
        ended_at IS NOT NULL
        AND scheduled_end_at IS NOT NULL
        AND ended_at < scheduled_end_at
        AND ended_source = 'manual'
    ) STORED,
    ADD CONSTRAINT lunch_breaks_ended_source_when_ended CHECK (
        (ended_at IS NULL AND ended_source IS NULL)
        OR (ended_at IS NOT NULL AND ended_source IS NOT NULL)
    ),
    ADD CONSTRAINT lunch_breaks_scheduled_end_after_start CHECK (
        scheduled_end_at IS NULL OR scheduled_end_at >= started_at
    );

COMMENT ON COLUMN lunch_breaks.started_source IS
    'auto = system started lunch; manual = worker started lunch.';
COMMENT ON COLUMN lunch_breaks.ended_source IS
    'auto = system ended lunch after duration; manual = worker ended early or manually.';
COMMENT ON COLUMN lunch_breaks.notification_sent_at IS
    'Timestamp the take-lunch notification was delivered/sent.';
COMMENT ON COLUMN lunch_breaks.ended_early IS
    'True when a worker manually ended before scheduled_end_at.';

CREATE INDEX lunch_breaks_open_auto_resume_idx
    ON lunch_breaks (scheduled_end_at)
    WHERE ended_at IS NULL AND started_source = 'auto';

CREATE INDEX lunch_breaks_notification_pending_idx
    ON lunch_breaks (started_at)
    WHERE started_source = 'auto' AND notification_sent_at IS NULL;

-- ---------------------------------------------------------------------------
-- Effective policy per worker/location assignment
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW worker_location_auto_lunch_settings AS
SELECT
    wla.id AS assignment_id,
    w.id AS worker_id,
    l.id AS location_id,
    w.first_name,
    w.last_name,
    l.name AS location_name,
    l.timezone AS location_timezone,
    w.auto_lunch_enabled AS worker_auto_lunch_override,
    l.auto_lunch_enabled AS location_auto_lunch_enabled,
    COALESCE(w.auto_lunch_enabled, l.auto_lunch_enabled, false)
        AS effective_auto_lunch_enabled,
    CASE
        WHEN w.auto_lunch_enabled IS NOT NULL THEN 'worker'
        WHEN l.auto_lunch_enabled THEN 'location'
        ELSE 'default_off'
    END AS enabled_source,
    CASE
        WHEN NOT COALESCE(w.auto_lunch_enabled, l.auto_lunch_enabled, false)
            THEN NULL
        ELSE COALESCE(
            w.auto_lunch_trigger_type,
            l.auto_lunch_trigger_type,
            'offset_from_shift_start'
        )
    END AS effective_trigger_type,
    CASE
        WHEN NOT COALESCE(w.auto_lunch_enabled, l.auto_lunch_enabled, false)
            THEN NULL
        WHEN COALESCE(
            w.auto_lunch_trigger_type,
            l.auto_lunch_trigger_type,
            'offset_from_shift_start'
        ) = 'offset_from_shift_start'
            THEN COALESCE(
                w.auto_lunch_offset_minutes,
                l.auto_lunch_offset_minutes,
                240
            )
        ELSE NULL
    END AS effective_offset_minutes,
    CASE
        WHEN NOT COALESCE(w.auto_lunch_enabled, l.auto_lunch_enabled, false)
            THEN NULL
        WHEN COALESCE(
            w.auto_lunch_trigger_type,
            l.auto_lunch_trigger_type,
            'offset_from_shift_start'
        ) = 'scheduled_time'
            THEN COALESCE(w.auto_lunch_trigger_time, l.auto_lunch_trigger_time)
        ELSE NULL
    END AS effective_trigger_time,
    CASE
        WHEN NOT COALESCE(w.auto_lunch_enabled, l.auto_lunch_enabled, false)
            THEN NULL
        ELSE COALESCE(
            w.auto_lunch_duration_minutes,
            l.auto_lunch_duration_minutes,
            30
        )
    END AS effective_duration_minutes,
    CASE
        WHEN NOT COALESCE(w.auto_lunch_enabled, l.auto_lunch_enabled, false)
            THEN NULL
        ELSE COALESCE(w.auto_lunch_is_paid, l.auto_lunch_is_paid, false)
    END AS effective_is_paid,
    w.auto_lunch_trigger_type AS worker_trigger_type_override,
    w.auto_lunch_offset_minutes AS worker_offset_minutes_override,
    w.auto_lunch_trigger_time AS worker_trigger_time_override,
    w.auto_lunch_duration_minutes AS worker_duration_override,
    w.auto_lunch_is_paid AS worker_is_paid_override,
    l.auto_lunch_trigger_type AS location_trigger_type,
    l.auto_lunch_offset_minutes AS location_offset_minutes,
    l.auto_lunch_trigger_time AS location_trigger_time,
    l.auto_lunch_duration_minutes AS location_duration_minutes,
    l.auto_lunch_is_paid AS location_is_paid,
    wla.starts_on,
    wla.ends_on,
    wla.is_primary
FROM worker_location_assignments wla
JOIN workers w ON w.id = wla.worker_id
JOIN locations l ON l.id = wla.location_id;
