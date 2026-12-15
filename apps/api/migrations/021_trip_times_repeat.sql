-- Planned start time (school local time) so the office board and crew list run in order, and
-- repeat: copy a previous day's trips onto a new date in one step. repeated_from is unique per
-- date, so repeating twice, or two clerks at once, creates each copy only once.
ALTER TABLE trips ADD COLUMN planned_start time CHECK (planned_start IS NULL OR date_trunc('minute', planned_start) = planned_start);
ALTER TABLE trips ADD COLUMN repeated_from uuid;
CREATE UNIQUE INDEX trips_repeated_from ON trips (school_id, service_date, repeated_from) WHERE repeated_from IS NOT NULL;
