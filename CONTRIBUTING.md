# Contributing

Thanks for improving Vue AutoSave. Keep changes small, typed, and focused on the composable's reliability.

## Setup

Use a currently supported Node LTS release (22, 24, or 26) and npm:

```sh
npm ci
```

Before opening a pull request, run:

```sh
npm run lint
npm run typecheck
npm run demo:typecheck
npm run coverage
npm run build
npm run demo:build
```

Behavior changes need deterministic fake-timer tests. Concurrency tests should use deferred promises instead of real delays. Do not weaken the 90% coverage thresholds to land a change.

## Pull requests

- Explain the observable behavior and any data-safety tradeoff.
- Update README/API documentation and the changelog when public behavior changes.
- Keep Vue as a peer dependency and avoid runtime dependencies unless there is a compelling measured reason.
- Do not include credentials, generated coverage, demo builds, or package tarballs.
