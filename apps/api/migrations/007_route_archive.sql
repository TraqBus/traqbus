-- Routes used by past trips are archived, not deleted, so trip history keeps its route (ADR 0010).
ALTER TABLE routes ADD COLUMN archived_at timestamptz;
