# Dependency pins and overrides

Each pin or override, why it exists, and when to remove it.

| Where | Pin | Why | Remove when |
|---|---|---|---|
| apps/crew-mobile, apps/parent-mobile `overrides` | minimatch ^11.0.8 | Dependabot alerts on minimatch 10.2.6 (glob DoS, escape bug), pulled in by @expo/fingerprint 0.22.0. Only fingerprinting uses it; checked with createFingerprintAsync and expo export. | @expo/fingerprint itself requires minimatch 11.0.8 or later. |
| apps/*-mobile `eas.json` build.base | node 24.16.0 | Same Node as CI and local. minimatch 11 needs Node 20 or later, and EAS would otherwise pick its own default. | Bump with CI's Node version. |

Updates: `.github/dependabot.yml` opens one grouped PR per app each month, minor and patch only.
Major upgrades (React 19, Vite 8, Vitest 5, TypeScript 7, actions v7) are planned work after the
pilot. In the Expo apps, Expo-managed packages move only with the SDK via `npx expo install --fix`
(Dependabot once bumped async-storage to 3.x alone and broke the parent app build). Security alerts still open
as soon as GitHub finds them. Not yet verified: an EAS cloud build with these pins (needs the Expo
account).
