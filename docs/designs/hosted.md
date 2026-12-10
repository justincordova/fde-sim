# Hosted fde-sim

> **Status: deferred.** fde-sim stays a local, self-hosted app for the MVP. This is the plan for
> when it goes public. It was reviewed once against the code and vendor docs (December 2026).
> Re-check vendor facts and prices before starting.

## Context

fde-sim is a single-user, local practice simulator. Everything about it assumes one person on one
machine:

- State lives in files under `data/`. Locks, in-flight guards and grading jobs live in process
  memory (`globalThis`).
- Security is a localhost Host/Origin check plus a launch-token cookie (`src/proxy.ts`).
- AI roles run through the developer's own Claude/Codex subscriptions (CLI providers) or env API
  keys.
- Test code runs in Docker containers started by an executor that holds the Docker socket.
- `docs/SPEC.md` lists hosting and multi-user accounts as explicit non-goals.

This design turns fde-sim into a public, hosted web app with real user accounts. Anyone can sign
up and practice the pre-made scenarios. The operator pays for the AI, kept cheap with small models
and enforced quotas, and untrusted Python runs in hosted microVM sandboxes. Once implemented it
supersedes SPEC.md's "Hosting, multi-user accounts, or deployment" non-goal. sync-docs merges it in
later.

## Goals

- Anyone can sign up (GitHub, Google or an email magic link) and play every repo scenario with the
  same exam rules, timers, roles, tests and grading as today.
- Each user's sessions, grades and history are private to them.
- One operator-paid AI setup with no user keys.
  - Target: about $0.25 or less per session. This is an estimate until Phase 0 measures real
    token use.
  - Hard per-session and daily spend ceilings.
- Untrusted user and LLM Python runs only inside per-run microVM sandboxes. Nothing runs on the app
  host and there is no Docker socket in production.
- Abuse is bounded:
  - per-user and per-session quotas that hold under parallel requests,
  - captcha and per-IP throttling on signup,
  - provider-side spend limits.
- The app survives restarts and can run on more than one instance. No correctness-critical state
  lives in process memory.
- Baseline infrastructure costs about $50/month before AI usage.

## Non-Goals

- **Scenario generation in the hosted app.** The generator, validation queue, "verify" flow and
  model settings leave the web UI. Generation and validation stay as operator CLI scripts.
- **User-supplied API keys (BYOK).** This is the last-resort fallback only for grading (see Key
  Decisions).
- **Payments, plans and pricing.** The app launches free with quotas. Stripe is a later design.
- **Teams, organizations, sharing sessions, leaderboards.**
- **Supported self-hosting after the migration.** The local dev stack (`supabase start` plus a
  Docker executor) keeps working, but the single-user `docker compose up` product is retired.
- **Streaming model replies.** No change from today.
- **Real-run scenarios (`scenarios.local/`).** They never ship in a hosted build.

## Design

### Architecture

```
Browser ──HTTPS──> Fly.io: Next.js (next start, 1+ machines, min 1 always running)
                     ├─ Supabase Auth (cookies via @supabase/ssr, asymmetric JWT keys)
                     ├─ Postgres (Supabase, schema `app`, server-side only)
                     ├─ AI provider APIs (Anthropic / OpenAI, server keys)
                     ├─ E2B sandboxes (one microVM per run, no network, no-sudo user)
                     └─ background worker loop (grading, deadline sweeps), same process
```

| Piece | Today | Hosted |
|---|---|---|
| Storage | `src/lib/sessions/store.ts` and friends on `data/` | `Repo` interface → Postgres implementation |
| Identity | launch token + localhost guard | Supabase Auth session → `userId` on every request |
| AI | `chat`/`chatJson` with role config in `data/config.json` | the same functions, server model map, usage metering, quotas |
| Code execution | `createExecutorClient` → Docker executor | `Executor` interface → `E2bExecutor` (prod) / `DockerExecutor` (dev, CI) |
| Background work | `globalThis` maps, lazy deadline advance on read | Postgres job table + worker loop, lazy advance kept, plus a sweeper |

### 1. Storage: Postgres only (no Supabase Storage)

Session data is small: about 64 KB per session on average (772 KB for 12 sessions locally), with
run details and grades at most tens of KB. Everything fits in Postgres rows and `jsonb`. Storage
buckets would only add a second consistency domain.

**Access model.**
- Tables live in a schema named `app`. It isn't in the Data API's exposed schemas.
- `revoke all on schema app from public, anon, authenticated`.
- The server connects as a dedicated role, `app_server`, which gets `usage` on the schema and
  table privileges.
- RLS is enabled on every table with one policy per table:
  `create policy server_all on app.<t> to app_server using (true) with check (true)`.

  Without that policy, RLS with no policies would deny `app_server` too, because only owners and
  `BYPASSRLS` roles skip RLS.
- A migration test asserts that `anon` and `authenticated` get *permission denied* on every
  `app.*` table, and that `app_server` can read and write.

The browser never queries data directly. Every read goes through Next.js routes, which keeps
today's hidden-info boundary (`publicSession`, `toPublicScenario`, answer keys never sent) in one
place.

**Connection.**
- The server uses Supavisor in transaction mode (port 6543) through `postgres` (porsager) with
  `prepare: false`.
- Row locks (`FOR UPDATE`, `SKIP LOCKED`) work inside a transaction in this mode. Session-level
  advisory locks don't, and they aren't used.
- Pool: `max: 10` per instance. Budget: instances × 10 ≤ the pooler client limit of the compute
  size, which Phase 2 checks.

| Table | Replaces | Key columns |
|---|---|---|
| `app.profiles` | — | `user_id` (PK, FK `auth.users` on delete cascade), `created_at`, `display_name` |
| `app.sessions` | `session.json`, `server.py` | `id` (same id format), `user_id`, `scenario_id`, `state`, `doc jsonb` (the full `Session`), `created_at`, `finished_at` |
| `app.session_snapshots` | `scenario-snapshot/`, plus the live data | `session_id` PK, `scenario jsonb`, `answer_key jsonb`, `data jsonb` (CSV name → text), `cases jsonb`, `scenario_hash` |
| `app.session_logs` | the 6 `*.jsonl` files | `session_id`, `kind`, `seq` (identity), `entry jsonb`, `at` |
| `app.runs` | `runs/<n>/` | `session_id`, `n`, `server_py`, `meta jsonb`, `detail jsonb` |
| `app.grades` | `grades/<n>.json/.md` | `session_id`, `n`, `grade jsonb`, `markdown`, `created_at` |
| `app.jobs` | `fdeSimGrading` / `fdeSimGradingFailures` | `id`, `kind` (`grade`), `session_id` (FK cascade), `status`, `lease_until`, `attempts`, `last_error` |
| `app.usage_events` | nothing (callers ignore `ChatResult.usage` today) | `user_id` (**on delete set null**), `identity_hash`, `session_id` (set null), `role`, `provider`, `model`, `input`/`cache_read`/`cache_write`/`output` tokens, `cost_micros`, `ok`, `at` |
| `app.quota_events` | — | `identity_hash`, `bucket`, `at`. Not tied to the account, kept 30 days. |

- **Cascades.** `session_*`, `runs`, `grades` and `jobs` cascade from `app.sessions`, which
  cascades from `auth.users`. Deleting an account removes the user's content.
- **Usage survives deletion.** `usage_events` and `quota_events` are not deleted with the account,
  so deleting and re-creating an account can't reset spend or daily quotas.
  - `identity_hash` = SHA-256 of the lower-cased verified email, with a server-side pepper.
  - It's the same for GitHub, Google and magic-link sign-ins that share an email.

**Snapshotting the whole scenario.** Today the session snapshot holds only `scenario.json` and
`answer_key.json`, and runs read data and test cases live from the scenario folder, guarded by
`assertScenarioUnchanged` (`src/lib/sessions/service.ts`). In hosted mode a deploy that edits a
scenario would break every running session on that check. So:
- At start, the session snapshot also stores the CSVs and the tool cases. The CSVs are a few KB to
  about 100 KB.
- Runs are staged from the snapshot.
- `assertScenarioUnchanged` goes away in hosted mode.

**Repository layer.** `src/lib/sessions/store.ts`, `part2.ts`, `grading/service.ts` and
`grading/history.ts` currently call `fs` directly. They move behind one `Repo` interface: load,
update-with-lock, append log, save run, save grade, list history, find unfinished. Every method
takes `userId`. The pure engine (`engine.ts`), `applySave` revisions, `publicSession` and grading
logic stay untouched.

**Locks and in-flight guards.**
- **Read path:** `GET` polls load the row *without* a lock and run `advance()` in memory. Only if
  `advance()` would change state does the request re-enter with `SELECT … FOR UPDATE`, re-run
  `advance()` and write. Polls stay cheap reads.
- **Write path:** `updateSession` = begin → `FOR UPDATE` → `advance()` → fn → write → commit.
- **In-flight guards** replace the `exclusive()` sets (pending client/assistant chat, coach, Part 2
  test run), which today are held for the whole AI call or container run. They can't be xact
  advisory locks, because the transaction must end before the slow call.
  - They become a lease stored in the session doc: `inFlight: {[key]: expiresAt}`, set and cleared
    under the row lock.
  - An expired lease counts as free, so a crashed instance can't wedge a session.
  - The existing `aiPending` / `trackAiCall` record shows the pattern.
- The AGENTS.md rule stays: never hold the row lock across an AI call or a sandbox run.

**Migrations.** SQL files in `supabase/migrations/`, written by hand.
- Apply them with the Supabase CLI: `supabase db reset` locally, `supabase db push` in the deploy
  workflow.
- Every migration must be **expand/contract**: compatible with the previous app image, so a failed
  deploy can roll back the app without rolling back the database.
- Never edit the cloud schema in the dashboard.

### 2. Identity and request security

- **Auth:** Supabase Auth with GitHub, Google and email magic link.
  - The project uses **asymmetric JWT signing keys**, so `getClaims()` verifies locally, without a
    round trip to Auth.
  - Cloudflare Turnstile captcha is on in Supabase Auth for the email flows. OAuth sign-ins aren't
    captcha'd (unverified), so signups are also throttled per IP (`quota_events`).
  - Custom SMTP (Resend), because the built-in mailer is heavily rate-limited.
- **Next.js integration:**
  - `@supabase/ssr` `createServerClient` with cookie `getAll`/`setAll` in `src/proxy.ts` refreshes
    the session.
  - Route handlers resolve `userId` with `getClaims()`. Account deletion and export use `getUser()`
    for a fresh check.
  - Never trust `getSession()` on the server.
  - A JWT stays valid until it expires (about 1 h) after sign-out or deletion. After deletion the FK
    cascade makes writes fail, and those errors map to 401.
- **`src/proxy.ts` changes:**
  - **Removed:** the localhost Host check, the launch token and `/api/bootstrap`.
  - **Kept:** an Origin check on all non-GET `/api/*` requests against `FDE_SIM_PUBLIC_URL`. A
    *missing* Origin is rejected too. This is CSRF defense on top of SameSite=Lax cookies.
  - **Added:** unauthenticated `/api/*` requests return 401, and pages redirect to `/login`.
  - GET handlers may trigger idempotent work (`ensureGraded` enqueues once), which is acceptable.
- **Per-user scoping:**
  - Every route loads by `(id, userId)`. A wrong owner returns 404, never 403, so ids don't leak.
  - "One unfinished session" becomes per user.
  - localStorage backup keys become `fde-sim:<userId>:<sessionId>:<name>`, cleared on sign-out.
- **CSP:** add the Supabase project URL to `connect-src`, and Turnstile to `script-src`/`frame-src`.
- **Account pages:** sign-in, sign-out, delete account, export my data (JSON of my sessions and
  grades).

### 3. AI: server-owned models, metering, quotas

**Providers.** Keep `anthropic-api.ts` and `openai-api.ts`. Delete `claude-cli.ts`,
`codex-cli.ts`, `codex-verify.ts`, `cli-env.ts`, `setup/login*.ts` and `setup/claude-token.ts`.
`demo.ts` stays for dev and tests (`FDE_SIM_DEMO=1`, refused when `NODE_ENV=production`).

**Model map.** Role assignments come from server config (`src/constants/roles.ts`, overridable by
env), not `data/config.json`. Sessions still snapshot `roles` at start. The `/api/config` and
`/api/setup/*` routes and the Settings model picker are removed.

**Which models: decided by the Phase 0 eval.** Candidates, from the official pricing pages checked
2026-12-10:
- Claude Haiku 5.5 at $0.10 / $0.50 per 1M tokens. The price goes ×5 above 100k-token prompts.
- GPT-6 Luna at $0.10 / $0.50. Higher price only above 272k.
- For grading, Claude Sonnet 5.5 at $2 / $10 or GPT-6.1 Terra at $1 / $5. These match the local
  defaults since December 2026.

The eval (`scripts/eval-models.mts`) does three things:

1. **Grader agreement.**
   - **Sample:** 7 of the operator's 12 sessions can be re-graded; the 5 v1 sessions can't. Add at
     least 6 new sessions played on purpose: 2 weak, 2 near the 3.0 line, 2 strong.
   - **Baseline:** re-grade every session 3× with Opus to measure Opus's own spread (the noise
     floor), then 3× per candidate.
   - **Output:** results go to a scratch folder, never `grades/`. The report shows per-dimension
     and overall mean absolute difference from the Opus mean, run-to-run spread, and pass/fail
     flips across 3.0.
   - **Pass bar:** the overall difference is no more than Opus's own spread + 0.3, there are no
     flips beyond those Opus itself shows, and the spread is ≤ 0.5.
2. **Role smoke.** A scripted client, assistant and coach conversation for 3 scenarios per
   candidate. It counts:
   - unqualified fact leaks (client gate),
   - assistant answers that differ from the honest answer,
   - coach replies rejected by `coachReplyProblems`.
3. **Cost and latency.** Token usage per role per session (input, cache read, cache write, output)
   and p50/p95 latency. This replaces the cost estimate in Goals.

Decision rule:
- The cheapest candidate that passes wins each role. Mixing providers per role is allowed.
- If no cheap model passes the grader bar, first add per-dimension score anchors (what a 1, 3 and 5
  look like) to `reviewSession` and re-run.
- If it still fails, use the mid-tier grader, about $0.10 per session. BYOK-for-grading is
  considered only if that cost is unacceptable.

**Prompt size discipline.**
- Each role gets a token budget, measured in Phase 0.
- Trimming applies only to what is *sent* to the model, never to stored logs or to what the grader
  sees.
- For the client reply, keep the system prompt (persona, disclosed facts, late message) and the
  last N turns. The gate already uses only the last 6 messages, so disclosure is unaffected. The
  reply's consistency with older turns is checked in the role smoke.
- Anthropic requests set prompt caching on the stable system prefix. OpenAI caches automatically.

**Metering.**
- `TokenUsage` gains `cacheRead` and `cacheWrite`.
  - The Anthropic adapter (`anthropic-api.ts`) stops folding cache tokens into `inputTokens`.
  - The OpenAI adapter reads `input_tokens_details.cached_tokens`.
- Usage is recorded **inside `withRetry`, per attempt**, including attempts that fail with
  `malformed`, which spent tokens.
- Timeouts have no usage, so they record an estimate (the prompt size, max output) flagged
  `ok=false`.
- Cost is computed from `src/constants/pricing.ts` in integer micro-dollars.
- `chat`/`chatJson` take a required `{ userId, sessionId }` context.

**Quotas.** These are atomic, not check-then-act:
- Each check and its usage insert happen in one transaction that first locks the user's
  `app.profiles` row (`FOR UPDATE`).
- Parallel tabs or scripts are serialized per user. The work itself runs after commit.

| Limit | Default (env-tunable) | Enforced in |
|---|---|---|
| Sessions started per identity per day | 3 | `startSession` |
| Client messages per session | 60 | `sendClientMessage` |
| Assistant questions per session | 40 | `askAssistant` |
| Coach messages per session | 40 | `askCoach` |
| Sample test runs and lints per session | 150 | `part2.ts` |
| Re-grades per session | 2 | `POST /grade` |
| AI cost per session (hard ceiling) | $0.75 | before every AI call |
| Requests per user per minute (AI routes) | 20 | route wrapper |
| Signups per IP per hour | 5 | auth hook / signup route |
| **Soft daily spend cap** | `FDE_SIM_DAILY_SPEND_SOFT` | `startSession` refuses new sessions; running ones continue |
| **Hard daily spend cap** | `FDE_SIM_DAILY_SPEND_HARD` (about 2× soft) | every AI call refuses with a clear "practice is paused" message |

Running sessions can't push spend past the soft cap without bound, because each one is limited by
its per-session ceiling. The hard cap is the backstop.

Backstops outside the app: monthly spend limits and alerts in the provider consoles, the Supabase
spend cap, and E2B billing alerts. The beta starts invite-only (an email allowlist) until abuse is
measured.

**Preflight.** The four model pings at session start are removed. Provider failures surface per
action as today. Executor preflight becomes a cheap E2B API check.

### 4. Code execution: E2B sandboxes

E2B gives one Firecracker microVM per sandbox, and `allowInternetAccess: false` blocks outbound
traffic. Today's Docker flags (`--read-only`, `--cap-drop ALL`, `--user 10001`, read-only mounts)
have no direct equivalent, so the sandbox rebuilds them:

- **Interface.** Extract `Executor` from the current client: `run(req) → RunResult`,
  `kill(sessionId, type)`, `status()`. `RunResult` and the runner protocol stay unchanged.
  - `DockerExecutor` wraps today's executor service (dev, CI).
  - `E2bExecutor` runs in the app process.
- **Template.**
  - CI builds the runner image (`docker/runner/Dockerfile`, multi-stage, `linux/amd64`) and pushes
    `ghcr.io/<owner>/fde-sim-runner:<RUNNER_VERSION>`.
  - The E2B template is built with `fromImage` (private registry credentials). There's no second
    Dockerfile that would duplicate the pins.
  - The template adds a `runner` user with **no sudo**, removes it from any sudo group, and sets
    root ownership on `/opt/fde-sim`.
  - E2B's default `user` account has passwordless sudo, so it is never used to run code.
  - Resources: 1 vCPU and 1 GB, matching today.
  - The template id is pinned to `RUNNER_VERSION` in a version test next to `versions.test.ts`.
- **Per run:**
  1. `Sandbox.create({ template, allowInternetAccess: false, timeoutMs: runTimeout + 10 s })`.
  2. Write `src/*`, `cases.json` and `data/*.csv` as the default user from the session snapshot,
     then `chown -R root` and `chmod -R a-w` on `src` and `data`. Only `output/` (for types that
     write) is owned by `runner`.
  3. Run as `user: "runner"` with explicit `envs` and `cwd: /work`. The runner image's `PATH`,
     `HOME=/tmp` and `PYTHON*` settings are passed per command, because E2B copies only `Env` and
     adds its own system layer.
  4. Wrap the command in `ulimit -f/-n/-u` and `timeout -s KILL`, then read stdout/stderr and
     outputs. `kill()` the sandbox in `finally`.

  The `stageJob` file-selection logic moves to shared code used by both executors.
- **Isolation tests** (Phase 5, against E2B), on top of today's suite: `sudo -n true` fails, `src`
  and `data` aren't writable, the network is blocked, a fork bomb is contained, huge output is
  capped, and the timeout kills the run.
- **Concurrency:** a per-instance semaphore (`FDE_SIM_SANDBOX_CONCURRENCY`, default 8) under the E2B
  plan limit. In-session runs keep priority (`PrioritySlots` reused).
- **Kill:** an in-process `sessionId → sandbox` map on this instance. The sandbox `timeoutMs` is the
  hard cap elsewhere.
- **Cost:** a run is about 1–5 s of one vCPU. 30 runs per session ≈ $0.002 (third-party price
  roundups, unverified).

### 5. Scenarios become read-only content

- Repo scenarios (`scenarios/`) are copied into the app image.
  - `.dockerignore` excludes `scenarios/` today. The hosted Dockerfile copies it explicitly.
  - `scenarios.local/` stays in `.dockerignore`.
  - The image build ends with `RUN test ! -e /app/scenarios.local`.
  - CI also fails if any path under `scenarios.local/` is tracked by git.
- A scenario is **playable** if it is in `scenarios/seeds.lock.json` with a matching `contentHash`.
  CI already runs `scenarios:check-lock` and `scenarios:validate --strict` before merge. Runtime
  validation, the validation queue and the `/verify` and `/validate` routes are removed from the
  hosted app.
- The generator is reachable only through a new `pnpm scenarios:generate` CLI for the operator.

### 6. Background work and timers

- **Lazy `advance()` on read stays** (see the read path in §1).
- **Sweeper** (worker loop, every 60 s): finds sessions in `part1`, `between` or `part2` whose
  deadline or auto-start has passed, and runs `updateSession` on them. This finalizes sessions
  with the browser closed and enqueues grading.
- **Grading jobs:**
  - **Statuses:** `queued`, `running`, `done`, `failed`.
  - **Uniqueness:** a partial unique index on `(session_id) where status in ('queued','running')`.
  - **Enqueueing:** `ensureGraded` inserts `queued` only if the session has no grade and no
    `failed` job, matching today's skip-after-failure behavior. Re-grades insert a new row.
  - **Claiming:** `UPDATE … SET status='running', lease_until = now() + 30 min … WHERE id = (SELECT
    … FOR UPDATE SKIP LOCKED)`. The lease is longer than a worst-case grade: two 300 s calls, each
    retried once.
  - **Failure:** `attempts++` and back to `queued`. After 3 attempts it becomes `failed`, and the
    grade comes out `incomplete` as today.
- **Worker process.**
  - The worker is started from `instrumentation.ts` `register()`, guarded by
    `process.env.NEXT_RUNTIME === "nodejs"`.
  - It stops claiming on SIGTERM and lets the current job finish within Fly's kill timeout. An
    unfinished job is re-claimed after its lease expires.
  - That `register()` runs once per server process under `next start` and standalone output is
    unverified. Phase 6 checks it, with a separate worker entrypoint as the fallback.
- **Fly config:** `min_machines_running = 1` and auto-stop off, so the worker and sweeper always
  run.

### 7. Hosting

| Piece | Choice | Approx. cost/month |
|---|---|---|
| App | Fly.io, `next start`, shared-cpu-1x 1–2 GB, region next to Supabase (us-east) | $7–13 |
| DB and Auth | Supabase **Pro** for production: no pausing, daily backups, spend cap. A free project for staging. | $25 |
| Sandboxes | E2B (Hobby to start, Pro when concurrency or session length needs it) | usage |
| Email | Resend (free tier) | $0 |
| Errors | Sentry (free tier) | $0 |
| AI | per Phase 0 result | measured in Phase 0 |

Environments:
- **local:** `supabase start` plus the Docker executor and demo or real AI.
- **staging:** a free Supabase project, Fly app `fde-sim-staging`, E2B.
- **production.**

### 8. Operations

- **Secrets** (Fly secrets, GitHub Actions secrets for deploys, never in the repo):
  - `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `DATABASE_URL` (the `app_server` role)
  - `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `E2B_API_KEY`, the GHCR pull token for E2B
  - `TURNSTILE_SECRET` (set in Supabase), `RESEND_API_KEY` (set in Supabase), `SENTRY_DSN`
  - `FDE_SIM_IDENTITY_PEPPER`, `FDE_SIM_ADMIN_EMAILS`, spend caps

  The operator owns them, and they're rotated on any suspected leak. The pepper is never rotated
  without migrating `identity_hash`.
- **Deploy and rollback:**
  - The deploy workflow runs `supabase db push`, then `fly deploy`.
  - Because migrations are expand/contract, rollback is `fly releases rollback` (or redeploying the
    previous image) without touching the database.
  - Destructive "contract" migrations ship one release later.
- **Errors and logs:** Sentry for server errors. Never send prompts, code or PII. Structured logs
  through the existing logger with `userId`, `sessionId` and request id.
- **Spend dashboard:** a SQL view over `usage_events` (cost per day, per role, per user, top users)
  and an admin page gated by `FDE_SIM_ADMIN_EMAILS`.
- **Legal and data:**
  - A privacy policy, terms and a contact address.
  - OpenAI calls already use `store:false`.
  - Users get data export and deletion.
  - Supabase Pro daily backups (7 days) cover disaster recovery.

### Phases

Each phase is shippable and keeps the test suite green. Phases 1–2 change no behavior, so they can
merge to `main` while the local product keeps shipping.

| # | Phase | Exit criteria |
|---|---|---|
| 0 | **Model eval** | Report written with the noise floor. Model map chosen per the decision rule. |
| 1 | **Repo interface** over the file store, no behavior change | All unit and integration tests pass. No `fs` imports outside the file repo. |
| 2 | **Postgres repo** + migrations + local Supabase in tests and CI | The repo contract suite passes on both implementations. Concurrency tests pass on Postgres: parallel saves, double transitions, in-flight leases, `SKIP LOCKED` claims. The RLS and grant test passes. |
| 3 | **Auth and per-user scoping**, proxy rewrite, account pages | Cross-tenant matrix: user B gets 404 on every route for user A's session. Anonymous requests get 401. A missing or wrong Origin gets 403. |
| 4 | **Hosted AI:** CLI providers removed, model map, metering, atomic quotas, spend caps | Each quota has a parallel-request test (N concurrent calls, at most the limit succeed). `usage_events` matches adapter usage, including failed attempts. |
| 5 | **E2B executor** + template + snapshot-staged runs | The isolation suite passes against E2B, including the sudo and write checks. `scenarios:validate --strict` passes on both executors. |
| 6 | **Read-only scenarios**, generator CLI, worker and sweeper | Generator and validate routes are gone. A session finalizes and grades with no browser open. Worker startup under `next start` is verified. |
| 7 | **Staging:** Sentry, legal pages, admin spend view, secrets, deploy and rollback workflow, import script for the operator's local sessions | A full session runs end to end on staging. A rollback drill succeeds. |
| 8 | **Production** + invite-only beta, then open signup | One week of beta with spend inside budget and no Sev-1 bugs. |

### Testing

- **Unit:** unchanged for pure logic. New tests cover quota math, price math, proxy auth and Origin,
  identity hashing, and per-user localStorage keys.
- **Repo contract tests:** one suite against both repo implementations, then Postgres only.
- **Integration:** run against local Supabase (`supabase start` in CI) and the Docker executor. The
  E2B variant of `isolation.test.ts` runs on manual or nightly CI with a secret.
- **Security:**
  - the cross-tenant matrix,
  - 401 for anonymous requests, 403 for a bad or missing Origin,
  - the RLS and grant test,
  - a key snapshot of every route's JSON, so answer keys, hidden facts and `honest*`/`naive*`
    fields never appear.
- **Eval:** `scripts/eval-models.mts` reruns whenever the model map or a role prompt changes.

## Key Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Backend platform | Supabase (Postgres + Auth) | One vendor for DB and auth, standard Postgres, and the CLI gives a local stack plus SQL migrations. |
| Local or cloud first | Local Supabase for development. Cloud staging free, cloud prod Pro. | Fast resets and free tests locally. Pro avoids free-tier pausing and adds backups. |
| Auth | Supabase Auth (GitHub, Google, magic link), asymmetric JWT keys, Turnstile, per-IP signup throttle | Part of the platform. Asymmetric keys make `getClaims()` local. |
| Data access | Server-only. Schema `app` not exposed, grants revoked from `anon`/`authenticated`, RLS with an `app_server`-only policy. | Keeps the hidden-info boundary in Next.js routes. Column-level policies for secrets are too easy to get wrong. |
| DB connection | Supavisor transaction mode, `prepare: false`, `max: 10` per instance | Fits a long-lived server and multiple instances. Row locks work in transactions. |
| Supabase Storage | Not used | Session artifacts are KB-sized. One consistency domain. |
| Session content | Snapshot the full scenario (including data and cases) per session | A deploy that edits a scenario can't break running sessions. |
| Who pays for AI | Operator, with atomic quotas, a per-session ceiling and soft and hard daily caps | Lowest friction for users, with bounded spend. |
| Model choice | Phase 0 eval with an Opus noise floor | Same list price for the cheap candidates. Our own sessions decide. |
| Grader model | The cheapest that passes the bar, otherwise the mid tier (Sonnet 5.5 / GPT-6.1 Terra) | Hidden tests, number checks and score math are already code. The model judges rubric dimensions only. |
| Scenario generation | Operator CLI only | It's the most expensive call and a prompt-injection and quality risk if users can trigger it. |
| Sandbox | E2B, template from the pinned runner image, no-sudo run user, read-only inputs | A nameable Firecracker boundary without running our own VM fleet. |
| App host | Fly.io, `next start`, min 1 machine always running | No function time limits. The in-process worker always runs. |
| Background work | Postgres job table with leases + in-process worker + sweeper | No extra queue service. Safe across instances. |
| Self-hosting | Retired after the migration | Two storage, auth and executor stacks would double the surface for one developer. |

## Rejected Alternatives

- **Users bring their own API key for everything:** friction for every user, encrypted key
  storage, and unpredictable cost for them. Kept only as the last grader fallback.
- **Expose tables to the browser with RLS policies:** answer keys, hidden facts, honest assistant
  values and naive code share rows with public data.
- **RLS with no policies plus a dedicated role:** it would deny the server's own role.
- **Advisory locks for in-flight guards:** xact locks end with the short transaction, and session
  locks don't work through the transaction pooler.
- **Supabase Storage for session files:** complexity without benefit at KB sizes.
- **Vercel for the app:** function duration limits conflict with 300 s grading calls and the
  worker loop.
- **The Docker executor on a VPS with gVisor:** host hardening, patching and capacity fall on a
  solo operator. Fallback if E2B is unavailable.
- **Modal / Vercel Sandbox / Cloudflare Sandboxes:** viable, but Modal bills sandboxes at about 3×
  list price, and Vercel's advantage applies only on Vercel. The `Executor` interface keeps
  switching cheap.
- **A second single-stage runner Dockerfile for E2B:** duplicates the pins. `fromImage` reuses the
  real image.
- **Keep the file store as a second implementation forever:** doubles the testing surface.
- **Clerk / Better Auth, or an ORM:** an extra vendor or layer for no feature we need.

## Edge Cases & Constraints

- **Hidden info:** `session_snapshots` (answer key, data, cases), the `honest*` assistant fields and
  `naive*` code never pass through a public serializer. The route JSON key snapshot test enforces
  this.
- **Timers with the browser closed:** the sweeper finalizes at most 60 s late. Deadlines compare
  stored timestamps, so the sweep time doesn't matter.
- **Clocks:** session deadlines use the app server clock (`now` passed to the engine). Job leases
  and quota windows use the DB clock (`now()`). They never compare against each other.
- **Multiple tabs:** the `tabId` and revision conflict logic is unchanged and checked under the row
  lock, so it works across instances.
- **Deploy during a session:**
  - In-flight AI calls and sandbox runs on a draining machine fail as `transient`, and the client
    retries.
  - In-flight leases expire.
  - A killed worker's job is re-claimed after its lease.
  - Snapshotted scenarios mean content changes don't affect running sessions.
- **Spend caps:** at the soft cap, running sessions continue. At the hard cap everything AI pauses
  with a clear message. Per-session ceilings bound the gap between the two.
- **Quota UX:** remaining counts are shown in each panel ("12 assistant questions left"). Hitting a
  limit is a normal error, not a crash.
- **Legacy sessions:** the operator's 5 v1 sessions import with the `loadPublicSnapshot` fallback.
  Re-grading them still returns a `GradingError`.
- **Account deletion:** content cascades. Usage and quota rows stay, keyed by `identity_hash`, with
  `user_id` set to null. A JWT used after deletion gets 401.
- **E2B outage:** runs fail as `infra`. The UI shows the existing "tests unavailable" state, and
  grading produces `incomplete` and is retried by the job.
- **Content:** `scenarios.local/` (real-assessment material) is never built or pushed, and CI
  enforces it.

## Open Questions

- Domain name and Supabase/Fly region. Default to us-east.
- When to start: after the local MVP is finished.
