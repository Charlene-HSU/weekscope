# Weekscope

Weekscope plans a private workweek around working hours, calendar commitments, remaining effort and deadlines. The calendar shows the first suggested work today, deadline shortfalls and the effect of losing a work session.

## Run locally

Copy `.env.example` to `.env`. Choose a local database password and put its URL-encoded value in `DATABASE_URL`. Docker Compose uses the hostname `db`. Configure dedicated development OAuth applications using the callback paths below. The Google data application also needs Calendar and Tasks APIs enabled. Generate a Fernet encryption key in a trusted environment and store it in `TOKEN_ENCRYPTION_KEYS`. Keep this value and database and OAuth credentials out of Git.

```sh
docker compose up --build
```

Open [Weekscope on localhost](http://localhost:8000). Compose waits for PostgreSQL, runs Alembic once, and starts the HTTP service. Google and GitHub sign-in use the same private workspace model. The Google Calendar and Tasks grant is optional. Local tasks work with either sign-in method.

For separate development processes, start the database with `docker compose up -d db`. Use a shell with the variables from your local environment, including `DATABASE_URL` targeting `localhost` and `PUBLIC_ORIGIN=http://localhost:5173`. Vite proxies API calls to FastAPI.

```sh
cd backend
uv sync --frozen --python 3.12
uv run alembic upgrade head
uv run uvicorn weekscope.main:app --reload --no-access-log
```

```sh
cd frontend
pnpm install --frozen-lockfile
pnpm dev --host localhost --port 5173
```

Register each callback under the environment's public origin. Maintain separate application registrations for development, tests and production.

| Configuration | Callback path | Access |
| --- | --- | --- |
| GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET | /api/auth/google/callback | Google OpenID Connect, openid |
| GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET | /api/auth/github/callback | Dedicated GitHub OAuth App, public identity, PKCE S256 |
| GOOGLE_DATA_CLIENT_ID and GOOGLE_DATA_CLIENT_SECRET | /api/connections/google/callback | Separate Google data grant, openid, calendar.calendarlist.readonly, calendar.events.freebusy and tasks.readonly |

The dedicated Google data client should have its own Cloud project so revoking its grant is independent of the Google sign-in grant. Use the same Web origin for all frontend and API requests. The verified subject or numeric GitHub ID identifies the sign-in method. Linking requires a signed-in session followed by verification of both providers.

Only one workspace can actively use a given Google data account. Disconnect it before moving it to another workspace. Disconnect and account deletion revoke the active data grant. If Google is temporarily unavailable, retry when the service returns.

When Google is the current sign-in method, linking GitHub requires a signed Google authentication time within the last ten minutes. Enable **Session age claims** on the published and verified Google sign-in project. Users with an older Google session can sign in again at Google and restart linking. GitHub uses a fresh authorization code and verifies the selected numeric account ID. [Google session age setup](https://developers.google.com/identity/siwg/security-bundle#setup)

## Planning

Settings use an IANA time zone and one or more same-day working intervals per weekday. A Google Tasks due date is displayed as a scheduled date. Enter the actual deadline and remaining effort in Tasks. Sync the desired week from the calendar. An unread or failed calendar window is marked unknown until a complete sync succeeds. Clearing a selection updates the calendars used on the next sync.

The backend freezes working intervals, busy and unknown time, task inputs and calculation time in an account-owned snapshot. It allocates whole minutes in earliest-deadline order, breaking ties by task ID. A later deadline shows the work remaining at the end of the week. Marking time unavailable recomputes a frozen snapshot without changing task records or external calendars. The manual form and calendar selection submit the same request.

## Verification

Configure `TEST_DATABASE_URL` for a disposable PostgreSQL database where the test role can create and drop schemas. Each run creates, migrates and drops its own isolated schema. Provider tests use fictional identities, signed test tokens and simulated paginated API responses. Production authorization and consent require the real registered applications.

```sh
cd backend
uv sync --frozen --python 3.12
uv run ruff check .
uv run ruff format --check .
uv run pytest
```

```sh
cd frontend
pnpm install --frozen-lockfile
pnpm check
pnpm test
pnpm build
pnpm exec playwright install --with-deps chromium
pnpm test:e2e
```

FastAPI serves the schema at `/api/openapi.json`. CI also attaches it to the workflow run. The workflow exercises PostgreSQL migrations and the packaged service before publishing a main-branch image to GHCR. Its summary records the source revision, architectures and immutable image digest.

## Production handoff

The public origin is `https://scope.wowkfccc.link`. The platform repository owns `apps/weekscope/`, the Argo CD Application, hostname replacement and tunnel route. Use the published digest, measured resource requirements and confirmed node architecture for registration. PostgreSQL runs in the cluster under CloudNativePG, with WAL archiving and daily base backups in a private Cloudflare R2 bucket kept for 30 days. The service runs as UID/GID 10001 on TCP 8000. The named container port, Service target and HTTP probes use `http`. Allow outbound HTTPS to the required identity, token, calendar and tasks endpoints.

Set `PUBLIC_ORIGIN` in a ConfigMap. Read `DATABASE_URL` from the `uri` key of the Secret CloudNativePG creates for the cluster. Use strict-scope Sealed Secrets for each OAuth configuration's credentials, `TOKEN_ENCRYPTION_KEYS` and the R2 backup token. Keep the encryption keys backed up independently of database storage. During rotation, put the new key first in the comma-separated list and retain older keys until all stored grants have been re-encrypted or reconnected. Roll Pods after updating environment secrets.

1. Confirm consent-screen branding, privacy policy, revocation instructions and verification for the selected Google scopes. Register the three production callbacks using the paths above.
2. Test the preceding schema upgrade on a restored copy. For pre-release databases on revision 0003, resolve any Google data subject active in multiple workspaces before adding the unique index in revision 0004. Retain imported estimates when disconnecting and reconnecting. Run a single Job with the application image and `alembic upgrade head` after the Secret is ready. Roll out after the Job succeeds. Use expand/contract migrations compatible with both running versions.
3. Use `/health/live` for process liveness and `/health/ready` for database-backed readiness. Keep Uvicorn access logging disabled. Application logs contain route templates, request IDs, response status and duration. Monitor availability, API 5xx rates and Google sync outcomes.
4. From the platform repository root run `python3 scripts/validate.py`, `python3 -m unittest discover -s tests -v` and `python3 scripts/validate.py --render`. Configure the existing Cloudflare Tunnel, verify both sign-in paths externally, and exercise account isolation, sync, simulations and settings persistence after Pod replacement.
5. Confirm continuous archiving and the first base backup in R2. Restore into a separate CloudNativePG cluster that does not archive, with its matching protected keys. Check that sample identities, settings, estimates and grant ciphertext can be read, record the recovered timestamp and elapsed restore time, and keep outgoing sync disabled during the rehearsal.
6. For an application rollback, revert the platform image digest to the last revision compatible with the migrated schema. Check readiness, a returning session, settings and task reads. If the database requires recovery, restore into an isolated instance, verify the recovery point and obtain operator approval before switching the connection.

[Platform onboarding](https://github.com/Charlene-HSU/gitops-kubernetes-platform/blob/main/docs/service-onboarding.md) · [PostgreSQL backup and restore](https://www.postgresql.org/docs/current/backup.html) · [Google scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification)
