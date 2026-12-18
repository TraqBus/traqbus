-- Student name and class (ADR 0017), set by the roster import. The school collects parental
-- consent as data fiduciary; Traqbus keeps nothing else about the child (no address, photo, DOB).
ALTER TABLE students ADD COLUMN name text CHECK (char_length(name) BETWEEN 1 AND 100);
ALTER TABLE students ADD COLUMN class text CHECK (char_length(class) BETWEEN 1 AND 20);
