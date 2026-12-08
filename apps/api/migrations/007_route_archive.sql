-- Routes used by past trips are archived, not deleted, so trip history keeps its route (ADR 0010).
ALTER TABLE routes ADD COLUMN archived_at timestamptz;
-- Optimistic concurrency: a route edit from a stale copy is refused instead of dropping a
-- colleague's change.
ALTER TABLE routes ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK (version >= 1);
