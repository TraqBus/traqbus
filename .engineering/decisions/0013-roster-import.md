# 0013: Roster CSV import

Status: approved 2026-12-12 by the Head of Engineering, including keeping guardian phone numbers Student names and class: superseded by [ADR 0017](0017-hoe-answers-2026-12-18.md).
for invitations (DPDP notice and deletion duties apply: #104, #107). Built in #116.

## Context

ADR 0003 makes the school the authority for its roster and asks for a guided import with a
preview the school confirms. Schools keep rosters in spreadsheets. Invitations (#134) need each
student's guardian contacts, which Traqbus does not hold today.

## Decision

- **Student key.** Roll numbers restart in every class in most Indian schools, so roll alone does
  not identify a student. The key is the admission number when the file has that column;
  otherwise class, section and roll together (stored as the roster number, e.g. `6-A-12`). Roll
  alone is accepted only when the file has no class column. The school's first import fixes the
  key type (`schools.roster_key`); a later file keyed differently is refused, because every
  student would look new. Class and roll numbers change at promotion, so class-roll schools are
  told to re-import all classes at once and to prefer admission numbers. Switching key type is a
  support action. A file of 20 or more students that matches none of an existing roster of 20 or
  more is refused (usually Excel dropping leading zeros). Class, section and roll cannot contain
  "-", the separator, so two different children never share a key. Confirm against one real pilot export
  before 15 Dec; if the school has neither, rethink.
- **Format.** One CSV per import, UTF-8, header row. Required: the key columns above. Optional:
  route and stop pairs (`route`, `stop`, `route 2`, `stop 2`) naming routes and stops that already
  exist (matched ignoring case, spacing and punctuation), and up to two phone columns. A number
  that is not an Indian mobile (a landline, a typo) is skipped with a warning; the row imports. Header names are matched case-insensitively with common
  aliases. Optional name (`name`, `student name`, `naam`) and class (`class-section`, or the
  `class` and `section` columns joined as "6-A"), up to 100 and 20 characters; a blank cell keeps
  the stored value. Name and class come from ADR 0017, which replaces the earlier "no child
  names". No addresses, photos or dates of birth.
- **Preview, then apply.** The server plans the file against the current roster and returns a
  row-by-row report (new, updated, unchanged, problem, warnings, with line numbers). Apply plans again
  inside a per-school lock and writes in one transaction only if no row has a problem: all or
  nothing, so a half-imported roster cannot happen. Apply carries a fingerprint of the previewed
  report and is refused if the plan differs now, so nothing the dispatcher did not see is written.
- **Idempotent.** Students are matched by key. Re-importing the same file changes
  nothing. New students get opaque random ids (`stu_` plus 96 random bits), so a student id is
  never a school number (see #160).
- **Never destructive by omission.** Students missing from the file are counted and kept. Stop
  assignments change only for the routes the file names. A blank or unusable phone cell keeps
  the student's contacts; listed numbers replace them, and the preview counts replacements.
- **Guardian phones.** Stored in `guardian_contacts` as +91 mobile numbers, per student, until
  the invitation flow (#134) uses them. A contact is not a login and grants no access. Only an
  accepted invitation creates a guardian link (ADR 0003).
- **Limits.** 5000 rows, 32 columns and 2 MB per file; duplicate column names are refused.
  Student numbers cannot start with = + - or @ (spreadsheet formulas on re-export). Set-based writes keep a 5000-row import to a handful
  of statements (about 0.2 s locally).

## Consequences

- Traqbus now holds parents' phone numbers: personal data under the DPDP Act. Retention and
  deletion of contacts join #107, and the privacy page (#104) must say so.
- Renaming a roll number is not an import operation (it would look like a new student). It needs
  an edit action later.
- No audit record yet of who imported or replaced guardian phones (DPDP); joins #100.
- Removing students is not an import operation either; a "left school" action comes later.
