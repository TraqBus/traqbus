# PostgreSQL trip API · review record

| Candidate | Backend | Security | QA and first principles | Outcome |
|---|---|---|---|---|
| 1ce2c39 | Request changes | Request changes | Request changes | Exact end-retry test still omitted the final sequence. Fix the payload and cover invalid input, late start and same-school unassigned crew. |
| 573f784 | Conditional | Conditional | Conditional | No further code change requested. All votes require a green PostgreSQL 18 run for this implementation under the restricted role. |

Reviewers received the commit range and trip contract in fresh contexts. Votes were collected before implementation feedback. Type checking, three unit tests and PostgreSQL 18 single-user migration smoke passed locally. The full socket-based suite and remote CI remain unverified here.

The release contract covers new requests after crew revocation. Requests already authorized can finish during a concurrent revocation. Hosted transport, device shutdown and live-subscription revocation have their own gates.

The founder subsequently reported a green full integration run on the Neon demo database after switching the local configuration to the direct endpoint and correcting the restricted-role setup. The PostgreSQL 18 GitHub CI result for the updated feature branch remains to be verified.
