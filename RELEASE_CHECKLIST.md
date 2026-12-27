# Release checklist

- [x] Choose the final npm scope/name and verify registry availability.
- [x] Replace every `@your-scope/vue-autosave` placeholder.
- [x] Add exact `repository`, `homepage`, `bugs`, and `author` metadata to `package.json`.
- [ ] Create the public GitHub repository and enable branch protection/required CI.
- [ ] Confirm the npm account has a verified email and appropriate 2FA settings.
- [ ] Run `npm ci`, lint, both type checks, coverage, library build, and demo build.
- [ ] Run `npm pack --dry-run`, inspect the tarball, and verify only `dist`, README, LICENSE, and package metadata ship.
- [ ] Install the `.tgz` into a clean Vue app and verify import, types, runtime, SSR import, and production build.
- [ ] Confirm `dist/index.js` does not bundle Vue and `dist/index.d.ts` exports the public contract.
- [x] Move changelog entries from Unreleased to `0.1.0` with the release date.
- [ ] Commit the final metadata/version and create `v0.1.0` only after CI is green.
- [ ] First release only: run `npm login`, then `npm publish --access public` by hand. npm requires a package to exist before a trusted publisher can be configured.
- [ ] Verify the npm registry page/version, and install from npm into a clean app.
- [ ] Configure the npm trusted publisher for the exact repository and `publish.yml`, allowing `npm publish`.
- [ ] Create the GitHub Release. The workflow skips versions that are already on npm.
- [ ] Later releases: publish only from the trusted GitHub workflow; do not add a long-lived npm token.
