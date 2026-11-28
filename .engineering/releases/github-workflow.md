# Private GitHub workflow

Start with one private product repository, `traqbus/traqbus`. Use folders for the three clients, backend, shared contracts and design, infrastructure, tests and docs. Confirm repo access and private visibility before syncing engineering files. This workspace currently lacks usable Git metadata and GitHub CLI authentication, so no remote records are established.

- Use the repo for code, design records, architecture diagrams, and release gates. Protect the main branch and review changes through PRs when the repository is connected.
- Create a milestone named **Commercial v1** with the confirmed deadline. Create linked issues from the [release brief](sellable-pilot.md) using the schedule rows. Put exit checks in the issue bodies.
- Use private repository Discussions for open design and product questions if enabled. Promote approved outcomes to ADRs. Avoid mirroring the same discussion in chat, issues and docs.
- Use issues for ownership/status and link the release brief and feature IDs. Label issues by module and use a release tag and private release notes after the release gates. Keep synthetic test fixtures reproducible.
- Keep decisions and the handoff in Git so project continuity can be rebuilt from a clean checkout. Record external evidence by link.
