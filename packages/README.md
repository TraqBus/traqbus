# Shared packages

These are plain TypeScript with no runtime dependencies and no DOM or bundler APIs, so they run
in Node, Vite and React Native (Hermes) as they are.

- `api-client`: a typed client for every endpoint. Identity is an `AuthAdapter`. `bearer`
  covers any OIDC provider and `fixture` is for development only.
- `capture`: the crew fix sequencer. Sequences are strict 1..N, a failed fix is latched and
  resent byte-identical, and `flush()` drains it before the trip ends.

Each app owns its binding: which adapter to use, the base URL, and how its environment says
"dev". Web apps use `import.meta.env.DEV`. Expo uses `__DEV__` and adds `packages/` to Metro
`watchFolders`. `Session.user` is only read by the fixture adapter. Bearer adapters take the
identity from the token.
