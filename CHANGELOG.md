# Changelog

All notable changes follow [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and Semantic Versioning.

## [Unreleased]

## [1.0.1] - 2026-12-28

Documentation release. The library code is unchanged.

### Documentation

- Rewrote the README around a complete form component.
- Added recipes for loading data, leaving the page, turning auto-save off, and version conflicts.
- Made the demo a standalone app that opens in StackBlitz.
- Added npm keywords.

## [1.0.0] - 2026-12-28

First stable release. The documented API now follows Semantic Versioning.

### Changed

- Delays above 2,147,483,647 ms throw a `RangeError`. They previously overflowed and saved almost immediately.
- Sparse arrays are rejected with `AutoSaveSnapshotError`. Changes that left a hole could previously go unsaved without an error.

### Fixed

- Data containing a `__proto__` key is saved as plain data instead of failing.

### Documentation

- Clarified what happens to edits made during a request that fails.

## [0.1.0] - 2026-12-27

### Added

- Initial `useAutoSave` API with debounce, sequential saves, newest-snapshot coalescing, and immutable snapshots.
- Readonly status, dirty, error, and last-saved refs.
- Flush, retry, pause, resume, enabled, stop, and effect-scope disposal behavior.
- Typed paused, stopped, and snapshot errors.
- Vitest behavioral/type suite, interactive Vue demo, CI, and trusted-publishing workflow template.
