# Weekscope development guide

Weekscope is a public personal scheduling service designed for long-term operation. Use the project owner's weekly planning needs to set priorities. The schedule should answer three questions. What should I work on today? Which tasks need more time than I have before their deadlines? What changes if I lose a work session? Each user has a private weekly calendar, settings, and simulation results. This guide defines the first release and its acceptance criteria.

## Frontend

- Follow the Personal Web stack. Use React 19, TypeScript in strict mode, Vite, pnpm, TanStack Router with file-based routing, and Tailwind CSS 4 through its Vite integration. Keep the app in `frontend/` and commit the pnpm lockfile.
- Compose pages in `src/routes/`. Wrap Base UI controls such as dialogs and tabs in `src/components/ui/`. Map `@/` to `src/`, merge classes with `cn()` using clsx and tailwind-merge, and use lucide-react for icons.
- Use FullCalendar's weekly time grid to distinguish busy time, suggested work, and time made unavailable in a simulation. Label changes and shortfalls in text. A keyboard user must be able to create the same simulation by entering start and end times in a form.
- Keep scenario inputs separate from results. Calendar selections, forms, and future natural-language input all produce the same simulation request. Render the schedule and differences returned by the backend.

## Site-wide design and interaction

Use the Personal Web design system for sign-in, the weekly calendar, tasks, what-if results, account settings, and all loading, empty, error, and page-not-found states. When setting up the frontend, bring the theme, class-merging configuration, and shared components it uses into Weekscope so a standalone checkout can build. Paths in this section are relative to `frontend/`. The design reference is Personal Web commit `d5f55ab`. [Design rules](https://github.com/Charlene-HSU/Personal-Website/blob/d5f55ab487b377ba1b491747818a557100554a0f/AGENTS.md#design-tokens-mandatory) · [Theme stylesheet](https://github.com/Charlene-HSU/Personal-Website/blob/d5f55ab487b377ba1b491747818a557100554a0f/src/index.css) · [Shared components](https://github.com/Charlene-HSU/Personal-Website/tree/d5f55ab487b377ba1b491747818a557100554a0f/src/components)

| Element | Weekscope convention |
| --- | --- |
| Surfaces and text | Use `background` (#0A0A0A) for pages, `surface` (#141414) for panels, `foreground` (#FAFAFA) for primary text, and `gray` (#A1A1A1) for secondary text. Separate flat, shadowless panels with whitespace and 1px `rule` (#2A2A2A) borders. |
| Actions and status | Use `green` (#8DF280) for primary actions and success, `blue` (#6A74E3) for links and focus, `yellow` (#FCBF30) for warnings, and `red` (#FF625B) for errors. State the consequence in words, such as “2 hours short before the deadline” or “Sync failed.” |
| Typography | Use self-hosted Noto Sans TC and Inter with system fallbacks for body copy and Chinese text. Use JetBrains Mono for Latin navigation labels, dates, times, and work estimates. Use weights 400 and 700. Page titles use `text-display` (48px on desktop, 32px on mobile). Body copy uses `text-paragraph` (16px and 15px respectively). System fonts must cover Chinese characters in user-entered task names that fall outside the bundled font subset. |
| Navigation and layout | Use the fixed, translucent pill-shaped navigation bar (`bg-black/35`). Mark the current page in green and with `aria-current="page"`. Use a menu on mobile. Follow `SectionShell` with `px-6`, `pt-header`, and a centered `max-w-content` column (60rem). Each section owns its vertical padding. The column sets a consistent `gap` between children. |
| Controls and spacing | Use a 0.25rem spacing unit. Buttons and inputs use `h-control` and `rounded-md`. Give adjoining panels `xl` outer corners and `sm` corners where the panels meet. Task details may use Personal Web's `Terminal` panel with its three-dot title bar and the task name as the title. |

### Implementation rules

- Define colors, fonts, type sizes, line heights, radii, and dimensions in the Tailwind `@theme` block in `src/index.css`. Preserve the reference theme's resets of Tailwind defaults. Define sizes in rem and group mobile overrides at widths below 48rem. Use named tokens and the spacing scale in components. Document the purpose of new tokens and register new type sizes or named spacing values in the tailwind-merge configuration in `src/lib/utils.ts`.
- Use the Base UI wrappers in `src/components/ui/`. Reuse the `primary`, `outline`, `ghost`, and `inverted` button variants. For navigation, style a link with `buttonVariants()`. Use lucide-react icons, give icon-only buttons an accessible name and a Tooltip, and use official brand assets for sign-in providers.
- Keep interface copy, status messages, and accessibility labels in `src/content/`. Insert dynamic numbers into complete sentences using named placeholders. Format dates and times for the interface language and the user's time zone. Use semantic markup, a continuous heading hierarchy, and the correct `lang` attribute.

### Applying the design to scheduling

- **Sign-in and settings** share the same content column, heading hierarchy, and form spacing. Give Google and GitHub sign-in controls equal height and prominence. Place connection status and validation errors beside the relevant control.
- **Calendar and tasks** use the shared tokens for FullCalendar's background, grid lines, events, current day, and selection. Use shared controls to switch weeks, jump to today, and start a simulation. On mobile, offer a day-by-day list for the same week that retains estimates, deadlines, and time-slot selection.
- **What-if results** show “Original schedule” and “Simulated schedule” side by side on desktop and stacked in that order on mobile. For each change, show the date and either the original and new slots or the time shortfall. Users must be able to compare outcomes from the text alone.

For visual acceptance, compare Personal Web and Weekscope side by side at matching desktop and mobile widths. Check the navigation bar, left content edge, heading sizes, button heights, and focus indicators. Using only the keyboard, select a calendar slot, run a simulation, and close the dialog. Apply `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue` to interactive elements. Text and controls must meet WCAG AA contrast requirements. Disable decorative motion when `prefers-reduced-motion` is active.

## Sign-in, identity linking, and private workspaces

Offer “Continue with Google” and “Continue with GitHub.” Both use the same Weekscope account model, sessions, and sign-out flow. The backend verifies identity using the chosen provider's protocol.

| Provider | Identity verification | Data access |
| --- | --- | --- |
| Google OpenID Connect | Validate the ID token's signature, issuer, audience, expiry, and nonce. Identify the user by the trusted Google issuer and `sub`. | Request only the OIDC scopes needed for sign-in. Request Calendar and Tasks access separately. [Google sign-in documentation](https://developers.google.com/identity/openid-connect/openid-connect) |
| GitHub OAuth App | Complete the authorization code flow with PKCE (S256) on the backend. Use the access token to call `GET https://api.github.com/user` and use the numeric `id` as the stable identity. | Use a dedicated sign-in OAuth App with access to public identity information only. Sign-in must work with a hidden email address and after a username change. Discard the access token after the identity lookup. [GitHub OAuth flow](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps) · [GitHub user API](https://docs.github.com/en/rest/users/users#get-the-authenticated-user) |

- Associate user data with the internal `users.id`. Map external identities through `auth_identities(user_id, provider, subject)` with a unique constraint on `(provider, subject)`. Create the account and identity in one transaction on first sign-in. Duplicate or concurrent callbacks must resolve to at most one account. Linking providers requires an explicit user action even when both return the same email address.
- To link a second sign-in method, the user starts in authenticated settings, reauthenticates with the current identity, then verifies the new identity. Bind the callback to the initiating session, provider, and purpose. If another account owns the identity, preserve both accounts' existing links. When unlinking, use a transaction to guarantee that at least one sign-in method remains.
- For sign-in, identity linking, and data authorization, validate short-lived, single-use `state` on the backend. Build redirect URIs from the origin configured for each environment. Use separate OAuth application configurations for development and testing. Register the following production URLs with the respective providers.

| Production use | Callback URL |
| --- | --- |
| Google sign-in or identity linking | `https://scope.wowkfccc.link/api/auth/google/callback` |
| GitHub sign-in or identity linking | `https://scope.wowkfccc.link/api/auth/github/callback` |
| Connect Google Calendar and Tasks | `https://scope.wowkfccc.link/api/connections/google/callback` |

- On sign-in, issue a fresh, expiring, revocable Weekscope session that every API Pod can use. In production, use HTTPS and cookies with `HttpOnly`, `Secure`, and `SameSite=Lax`. Protect state-changing requests against CSRF. Revoke the session immediately on sign-out.
- Private API endpoints derive ownership from the session. Match both owner and resource ID when reading or changing tasks, time slots, data connections, or schedule snapshots. Apply the same account scope to simulations, caches, and sync jobs.
- Users can set their time zone and working hours after signing in with either provider. Request read-only Google permissions when they select “Connect Google Calendar and Tasks,” and bind the connection to the current Weekscope user. Users who also want Google as a sign-in method can link it separately in account settings. Users who skip or revoke data access can still sign in and reconnect from settings. [Google OAuth guide for web applications](https://developers.google.com/identity/protocols/oauth2/web-server)

## Backend, database, and sync

- Use Python, FastAPI, Pydantic, and REST in `backend/`. Define request and response models with Pydantic and generate the OpenAPI specification. Scheduling functions accept plain data and run independently of HTTP, the database, and external services.
- Use PostgreSQL in development, integration tests, and production. Define relationships and transactions with SQLAlchemy and version schema changes with Alembic. Use unique constraints to prevent duplicate sign-in identities and repeated imports of the same source task. Sessions and settings must survive service restarts.
- Store each user's time zone, working hours, remaining effort, and custom deadlines. Identify a Google task by Weekscope account, data connection, list ID, and task ID. Update imported data in a transaction and preserve user-entered estimates.
- Use each user's own Google OAuth grant for Calendar FreeBusy and read-only Google Tasks access. Use an existing MCP integration as a read source only if it can bind credentials to individual users. The project owner's private MCP credentials are for that account alone. Issue creation and calendar writes stay with the existing tools.
- Mark a sync successful only after reading all pages. If any calendar read fails, flag the data as incomplete and show the last successful sync time. Treat the affected intervals as unknown when computing availability.
- Preserve Google Tasks' `due` field as a scheduled date. Let the user enter the actual deadline and remaining effort separately. Show “Deadline to confirm” for a missing deadline and “Estimate needed” for missing effort.
- Encrypt Google refresh tokens per user connection and manage the keys separately from the database. On disconnect, revoke the grant, clear the credentials, and stop syncing. On account deletion, remove the user's connections and private data. Use fictional data in development examples and tests.

## K3s deployment and operations

The production origin is `https://scope.wowkfccc.link`. The Weekscope repository owns the application, tests, Alembic migrations, and container build and publication. The platform repository owns the production manifests. Confirm the image digest and resource requirements before launch. [Platform service onboarding guide](https://github.com/Charlene-HSU/gitops-kubernetes-platform/blob/main/docs/service-onboarding.md)

| Area | Deployment contract |
| --- | --- |
| Image and runtime | For the first release, prefer a single OCI image built in stages. Build the Vite frontend and package its assets with FastAPI so one HTTP service serves the site and `/api`. Reloading a frontend route serves the SPA entry point. Unknown `/api/*` routes return an API 404. After CI passes, publish to GHCR and record the source commit, supported node architecture, and image digest. Deploy by digest. |
| Platform registration | Keep the Kustomization, Namespace, Deployment, Service, Ingress, and service documentation in `apps/weekscope/` in the platform repository. Register the application in `applications/app-weekscope.yaml`. Follow the platform conventions for Application wave 1, Namespace wave -1, `selfHeal: true`, and `prune: false`. Run Pods as a non-root user. Use the same named HTTP port for the Service target, container, and probes. |
| Public ingress | Add `weekscope: scope.wowkfccc.link` and a replacement targeting the `weekscope` Ingress in `components/hostnames/`. Register `scope.wowkfccc.link` on the existing Cloudflare Tunnel. Clients reach Cloudflare over HTTPS. The tunnel forwards traffic to Traefik, which routes by the Host header to the Weekscope Service. [Platform hostname conventions](https://github.com/Charlene-HSU/gitops-kubernetes-platform/blob/main/components/hostnames/README.md) |
| Configuration and secrets | Use a ConfigMap for the public origin and other non-secret settings. Read the database URL from the Secret CloudNativePG generates for the cluster. Inject OAuth client secrets, Google token encryption keys, and backup storage credentials through the platform's strict-scope Sealed Secrets. Document key names only. Bind ciphertext to the final namespace and Secret name. Roll Pods that consume secrets through environment variables after rotation. [Platform secret handling](https://github.com/Charlene-HSU/gitops-kubernetes-platform/blob/main/docs/secrets.md) |
| Data and health | Run PostgreSQL in K3s with CloudNativePG, in a `Cluster` whose lifecycle is independent of the application Pods (decided 2026-12-05 to stay free of charge). Archive WAL continuously and take daily base backups to Cloudflare R2 through the Barman Cloud Plugin. Local development can use Docker Compose. Use `/health/live` to check the process and `/health/ready` to check whether it can serve requests that need the database. During a Google or GitHub outage, keep existing sessions usable and offer a retry for the affected sign-in or sync operation. |

- Before release, test the upgrade from the preceding version on a test database. Run the production migration in a single Kubernetes Job using the application image. Start it once the Secret is ready and roll out the Deployment after the Job succeeds. Keep schema changes compatible with both application versions during rollout. To roll back the application, use Git revert to restore a compatible image digest. Use the rehearsed recovery procedure for database restoration.
- Keep the R2 backups and point-in-time recovery enabled, and protect the keys needed for decryption and the R2 credentials outside the cluster. Regularly restore into a separate CloudNativePG cluster that does not archive to the production backup path. Verify that identities, workspace settings, and task estimates are readable, then record the recovered point in time and the restore duration. [PostgreSQL backup and restore](https://www.postgresql.org/docs/current/backup.html)
- Weekscope CI checks the frontend, backend, migrations, and image startup. When changing platform manifests, run `python3 scripts/validate.py`, `python3 -m unittest discover -s tests -v`, and `python3 scripts/validate.py --render` from the **platform repository root**. After deployment, test the homepage, both sign-in callbacks, and the same-origin API from outside the local network. Record the verified revision and digest.
- Monitor service health, API error rates, and sync failures. Log request IDs, outcomes, and durations. Exclude credentials, task contents, and private calendar entries from logs. Before opening registration, check Google's production consent screen, privacy policy, and verification requirements for the scopes actually requested. [Google production scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification)

## Scheduling and what-if simulations

1. Build a snapshot from a fixed calculation time, the user's time zone, and the week being planned. Start with the hours the user is willing to work. Merge overlapping busy intervals, subtract them, and discard time that has already passed. Calculate in whole minutes using intervals that include the start and exclude the end.
2. For tasks with estimates and deadlines that can be split across sessions, fill available slots in earliest-deadline order. Break ties with a stable task ID. Deduct time as soon as it is assigned so two tasks cannot claim the same minute.
3. For each task, return its assigned slots and remaining effort. For a deadline within the planning window, report the shortfall in minutes before the deadline. For a later deadline, report the work left at the end of this week and defer any conclusion about lateness.
4. `POST /api/simulations` takes a baseline snapshot ID and a hypothetical change, such as marking a slot unavailable. Rerun the scheduler on that snapshot and return the affected tasks, their original and new slots, and the change in shortfall. Treat the baseline and external sources as read-only throughout the simulation.

## Implementation order and acceptance criteria

| Milestone | Acceptance criteria |
| --- | --- |
| 1. Accounts and persistence | Apply migrations to an empty PostgreSQL database. Sign in separately through Google and through GitHub with a hidden email. Both accounts recover their own settings after a restart. Matching email addresses leave accounts separate. After explicit linking, either provider opens the same workspace. Test canceled authorization, replayed callbacks, an identity already linked elsewhere, and an attempt to remove the last sign-in method. Private endpoints return 401 to visitors and reject cross-account reads, writes, and simulations. Signing out invalidates the old session. |
| 2. Scheduling engine | Use pytest and a fictional week to cover overlapping events, tasks competing for a slot, missing estimates, and deadlines outside the week. Repeated runs on the same snapshot produce the same result. |
| 3. Data connections and settings | Sign in with GitHub, connect Google, select calendars, and enter effort and deadlines. Sign in with GitHub again and verify the data persists. Repeated syncs preserve estimates and produce no duplicate tasks. Disconnecting Google leaves GitHub sign-in available and other users' syncs operational. |
| 4. Weekly view | Show what to work on first today, suggested work slots, and shortfalls before deadlines. Provide type checking, ESLint, and Prettier through `pnpm check`, Vitest through `pnpm test`, and a Vite build through `pnpm build`. |
| 5. What-if | A five-hour task is due Friday. Its baseline assigns two hours on Wednesday, two on Thursday, and one on Friday. Mark Thursday unavailable. If two other hours are free before the deadline, show the moved slots. If all remaining time is booked, show a two-hour shortfall. Exiting the simulation restores the baseline view. |
| 6. Public operation | In a test environment, exercise authorization, sync, simulation, sign-out, and account deletion. Rehearse a backup restore and a rollback to a compatible version. After the production K3s rollout, open `https://scope.wowkfccc.link` from an external network and verify both sign-in methods, account isolation, and settings persistence after Pod replacement. |

When adding local or third-party language models, have them translate user input into the existing simulation request and let the user confirm before submitting it. When introducing team collaboration, define which hours and progress details members consent to share and which roles may access them. Revisit OR-Tools CP-SAT when task dependencies, uninterrupted work sessions, or assignments across people become requirements.
