# Hosted dated-trip smoke review

Candidate `e3e30a4` stacks on the #42 fixture. Review identified a midnight rollover in publication retries and diagnostics that could log server responses. The candidate reuses the original publication body and uses fixed errors for body validation. QA approved the revised candidate. Four unit tests, typecheck, and an offline command run with stubbed HTTP responses passed. Actual hosted smoke requires the Fly staging URL and Clerk test accounts. [Clerk testing guide](https://clerk.com/docs/guides/development/testing/overview)
