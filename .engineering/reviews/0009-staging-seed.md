# Staging seed review

Issue #42. Candidate `bc4957c` against `d3ad385`.

First-principles and QA approved the revised fixture. A Clerk subject now maps to matching membership and guardian link rows. The integration assertions cover repeat seeding, deleted fixture links, and revoked staff membership. Typecheck and four unit tests passed. Disposable PostgreSQL 18.7 accepted the parameter-expanded seed SQL in single-user mode and verified the expected counts, restored links, and preserved revocation. Networked integration and a hosted seed remain pending. [PostgreSQL 18 INSERT](https://www.postgresql.org/docs/18/sql-insert.html)
