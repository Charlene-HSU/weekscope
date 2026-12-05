# First-release verification

These checks used fictional accounts and tasks on 5 December 2026. Production acceptance remains with the platform rollout.

| Check | Result |
| --- | --- |
| Database | Applied the four Alembic migrations to PostgreSQL 18. Upgraded a populated `0003_snapshots` database to `0004_grant_owner`. Alembic detected no model drift. |
| Accounts and planning | Passed 24 pytest cases covering real PostgreSQL transactions, isolated workspaces, provider callbacks with test credentials, concurrent first login, consistent snapshots during edits, daylight-saving changes and the five-hour Friday task. |
| Interface | Passed type checking, ESLint, Prettier, 10 Vitest cases, 7 Chromium Playwright cases and the production Vite build. The keyboard simulation, mobile menu and agenda, settings, and callback feedback were exercised. |
| Visual comparison | Compared Personal Web revision `d5f55ab` and Weekscope at 1280 × 800 and 390 × 844. Checked navigation geometry, left content edge, 48/32 px headings, 40/36 px controls and the blue 2 px focus ring with 2 px offset. |
| Linux image | Built the release candidate from `de6af4873650ffe5382582ad59d8d30c0447f0d7` on Linux ARM64. The locally built manifest digest was `sha256:d7e90d74265ac6d7496a87dba133917c97939d930f7494b76b06d657bb97ab05`. Verified the packaged frontend, database readiness and UID 10001. Use the multi-architecture digest from the successful GHCR publication for production. |
| Upgrade and rollback | Started with the image built from `a4be0da`, created a test session, settings and an estimate, migrated with the candidate, then switched to the candidate, back to the prior image and forward again. Each start read the same session, Asia/Taipei setting and 75-minute estimate. |
| Backup restore | Restored a PostgreSQL custom-format archive from 2026-12-05 02:00:17 UTC into an isolated database. Verified the GitHub identity, time zone, estimate and schema revision. The timed repeat took 0.091 seconds from restore start through successful reads on this small fixture. |
| CI definition | Validated the GitHub Actions workflow with actionlint. The workflow builds and starts native Linux AMD64 and ARM64 images and promotes the verified images on main. |

## Code reviews

The first review examined identity linking, provider-grant ownership, synchronization, schedule snapshots, the frontend and image publication. Corrections enforce one active owner per Google data grant, preserve consistent task/calendar inputs during concurrent writes, allow recovery from a removed calendar, present sync failures beside the control and test both image architectures before publication.

The second review traced the corrected routes and migrations against the UI contracts. It verified HTTP 404/405 behavior, a retry after grant revocation failure, Google-initiated linking with matching public emails, restoration into PostgreSQL and compatibility with the preceding application image. Real consent screens, managed backups, K3s Pod replacement and external ingress require the configured environment described in the [deployment handoff](../README.md#production-handoff).
