# Release checklist

One-time setup (package name, repository, CI protection on `main`, npm trusted publisher) is complete.

- [ ] On a branch, move changelog entries from Unreleased to the new version with the release date.
- [ ] Run `npm version <patch|minor|major> --no-git-tag-version`.
- [ ] Run `npm ci`, lint, both type checks, coverage, library build, and demo build.
- [ ] Run `npm run size`, and update the bundle size in the README if it changed.
- [ ] Install the `npm pack` tarball into a clean Vue app and verify import, types, runtime, SSR import, and production build.
- [ ] Open a pull request and merge it only after CI is green.
- [ ] Create a GitHub Release tagged `v<version>` on the merged commit. The `publish.yml` workflow publishes it to npm; do not add a long-lived npm token.
- [ ] Verify the version and provenance on npm, and install it into a clean app.
