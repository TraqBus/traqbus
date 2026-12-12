# 0013: Roster CSV import

Status: proposed 2026-12-12. Built in #116; approval pending the Head of Engineering.

## Context

ADR 0003 makes the school the authority for its roster and asks for a guided import with a
preview the school confirms. Schools keep rosters in spreadsheets. Invitations (#134) need each
student's guardian contacts, which Traqbus does not hold today.

## Decision

- **Format.** One CSV per import, UTF-8, header row. Required: a roll number column. Optional:
  route and stop pairs (`route`, `stop`, `route 2`, `stop 2`) naming routes and stops that already
  exist, and up to two phone columns. Header names are matched case-insensitively with common
  aliases. No child names, classes or addresses: Traqbus still stores no names.
- **Preview, then apply.** The server plans the file against the current roster and returns a
  row-by-row report (new, updated, unchanged, problem, with line numbers). Apply plans again
  inside a per-school lock and writes in one transaction only if no row has a problem: all or
  nothing, so a half-imported roster cannot happen.
- **Idempotent.** Students are matched by roll number. Re-importing the same file changes
  nothing. New students get opaque random ids (`stu_` plus 96 random bits), so a student id is
  never a school number (see #160).
- **Never destructive by omission.** Students missing from the file are counted and kept. Stop
  assignments change only for the routes the file names. Guardian phones are replaced per
  student only when the file has phone columns, so a file without them leaves contacts alone.
- **Guardian phones.** Stored in `guardian_contacts` as +91 mobile numbers, per student, until
  the invitation flow (#134) uses them. A contact is not a login and grants no access. Only an
  accepted invitation creates a guardian link (ADR 0003).
- **Limits.** 5000 rows and 2 MB per file. Set-based writes keep a 5000-row import to a handful
  of statements (about 0.2 s locally).

## Consequences

- Traqbus now holds parents' phone numbers: personal data under the DPDP Act. Retention and
  deletion of contacts join #107, and the privacy page (#104) must say so.
- Renaming a roll number is not an import operation (it would look like a new student). It needs
  an edit action later.
- Removing students is not an import operation either; a "left school" action comes later.
