-- Lunch / meal breaks linked to a time entry; paid or unpaid.

CREATE TABLE lunch_breaks (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    time_entry_id   uuid NOT NULL REFERENCES time_entries (id) ON DELETE CASCADE,
    started_at      timestamptz NOT NULL,
    ended_at        timestamptz,
    is_paid         boolean NOT NULL DEFAULT false,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT lunch_breaks_end_after_start CHECK (
        ended_at IS NULL OR ended_at >= started_at
    )
);

CREATE INDEX lunch_breaks_time_entry_idx ON lunch_breaks (time_entry_id);
CREATE INDEX lunch_breaks_time_entry_started_idx
    ON lunch_breaks (time_entry_id, started_at);
