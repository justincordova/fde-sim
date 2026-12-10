# fde-sim — Agent Context

A local practice simulator for AI-assisted Forward Deployed Engineer interviews. Next.js (App Router) is both the UI and the local backend. All Python runs in throwaway Docker containers started by a separate `executor` service. AI roles (client, assistant, coach, grader, generator) go through one provider layer with four adapters: the `claude` and `codex` CLIs, and the Anthropic and OpenAI APIs.

## Repo layout

- `src/`: Next.js app (pages, `/api` routes, `lib/` server code, `components/`)
- `executor/`: the executor service (Node builtins only)
- `shared/`: code shared by the app and the executor
- `docker/`: Dockerfiles, the app entrypoint, and the runner's Python wrappers
- `scenarios/`: practice scenarios, plus the seed manifest
- `scenarios.local/`: private scenarios (git-ignored, may be missing), loaded next to `scenarios/`
- `scripts/`: scenario tooling
- `data/`: local state (git-ignored)
- `docs/`: spec

## Commands

```bash
pnpm dev:executor        # executor + runner in Docker, on 127.0.0.1:3100 (needs FDE_SIM_EXECUTOR_SECRET in .env.local)
pnpm dev                 # Next.js on 127.0.0.1:3000, using the host's claude/codex
pnpm dev:demo            # the same with canned AI replies (demo mode), no sign-in needed
docker compose up --build  # the full stack, as users run it

pnpm test                # unit tests (Vitest, project "unit")
pnpm test:integration    # real-Docker tests; needs pnpm dev:executor
pnpm scenarios:validate [--strict|--rebuild] [--repo|--local] [id...]   # all folders by default
pnpm scenarios:lock [id...]      # re-lock listed seeds; name an id to add one (must have passed validation)
pnpm scenarios:check-lock
```

The pre-commit gate is: `pnpm check`, `pnpm type-check`, `pnpm test`, `pnpm build`. Also run `pnpm test:integration` when you change the executor, the runner or the scenarios.

## Tech stack

| Layer | Choice |
|---|---|
| Runtime | Node 22 in Docker; app is Next.js 16 standalone with React Compiler |
| Validation | Zod v4, imported from `zod/v4` |
| Python runner | Python 3.12, pandas 3, numpy and `mcp` 1.x (for `from mcp.server.fastmcp import FastMCP`) pinned in `docker/runner/uv.lock` |
| Lint/format | Biome (excludes `scenarios/` and Markdown) |
| UI | Tailwind v4 tokens in `src/app/globals.css` (light and dark); IBM Plex Sans and Plex Mono; `lucide-react` icons; `motion` for layout animations |

## Key architectural patterns

- **Only the executor touches Docker.** The app has no socket. It sends the executor a run type plus content (code), never paths, images or flags. Run containers use the hardening flags in `executor/src/docker-args.ts`, and `src/tests/executor/docker-args.test.ts` pins them. Don't add a way to pass flags or paths through a request.
- **Every `/api` route is guarded in `src/proxy.ts`:** Host/Origin for all requests, plus a launch token (cookie echoed in the `x-fde-sim-token` header) for `/api`. Browser code must call the API through `api()` in `src/utils/api-client.ts`. No Server Actions.
- **Hidden information never reaches the browser.** Pages and `/api` responses use public views (`toPublicScenario`, the session public view). Hidden facts, answer keys, rubric details, qualified-but-undisclosed facts and injected-error values stay server-side, and tests check this. The one exception is the grade report: `/api/sessions/[id]/grade` serves it only once the session is finished or abandoned, and it includes the hidden facts and answer key for the debrief.
- **Grading: the model judges, code decides.** `src/lib/grading/` keeps the rules pure and unit-tested: `tool-compare.ts` (whether a tool result matches), `numbers.ts` (whether a number is right), `score.ts` (the code-set `hidden_tests` dimension, caps, overall). The grader model only extracts and maps number claims, rules on assistant-sourced numbers, and gives 1–5 scores. Never let a model output decide right/wrong or bypass a cap. If the AI review fails, save an `incomplete` grade, never throw.
- **Trust state belongs to the app.** Validation and "verified" are recorded in `data/state/` against a scenario's content hash and the runner version. Seeds are identified by `scenarios/seeds.lock.json`. Editing any hashed scenario file resets trust.
- **Local scenarios** live in `scenarios.local/<id>/` (same format as seeds, git-ignored) and are merged into the scenario list by `listScenarioIds`; `scenarioDir`/`scenarioSource` resolve an id to its folder. On an id clash the `scenarios/` copy wins and the local one is ignored (logged once). Local scenarios are never seeds (`scenarios:lock` refuses them), count as verified (the user wrote them), so they validate in strict mode and play once that passes, and show a "Local" tag. To author one, write the four input files and run `pnpm scenarios:validate --rebuild <id>` to produce `data/` and `answer_key.json`, then validate it again without the flag. The executor mounts the folder read-only at `/scenarios.local` and looks ids up in `/scenarios` first (`resolveScenarioRoot`). The default path is `scenarios.local` next to `FDE_SIM_SCENARIOS_DIR`; override with `FDE_SIM_LOCAL_SCENARIOS_DIR` (both app and executor).
- **AI calls go through `chat`/`chatJson` in `src/lib/providers`.** Structured output is a Zod schema converted to a strict JSON schema: every property required, optional ones nullable. CLIs get an allowlisted environment (`cli-env.ts`) so API keys never reach them.
- **Demo mode** (`src/lib/setup/demo-mode.ts`: a marker file in `data/state/`, or `FDE_SIM_DEMO=1`) makes `getAdapter` return the demo adapter (`src/lib/providers/demo.ts`) for every role. Its canned replies are keyed by the `chatJson` schema name, so a new structured call needs a demo reply there (the demo test parses each one with the role's schema). It's not cached on `globalThis`, so dev reloads pick up changes.
- **Mutable process state lives on `globalThis`** (launch token, adapter cache, validation queue, session locks), so route handlers share it and it survives dev hot reloads.

## UI conventions

- Light and dark themes: token values are CSS variables on `:root` and `[data-theme="dark"]`, mapped into Tailwind with `@theme inline` (`bg-sheet`, `text-ink`, `border-rule`…). In hand-written CSS or arbitrary values use `var(--ledger)`, never `var(--color-ledger)`: `@theme inline` doesn't emit the `--color-*` variables. Code blocks use `bg-code text-code-ink` so they stay dark in both themes. An inline script in the root layout sets `data-theme` before paint; `useResolvedTheme()` follows it (Monaco uses it).
- App shell: `src/components/shell/sidebar.tsx`. It folds to an icon rail (button or ⌘\) and resizes by dragging its edge; the width and folding live in localStorage and on `<html>` (`--sidebar-w`, `data-sidebar`, `data-sidebar-session`), applied before paint by the theme script. Outside a session it follows `data-sidebar`; in a live session it's folded unless `data-sidebar-session="expanded"`.
- No native `<select>`: use `Select` (`src/components/ui/select.tsx`) and, for models, `ModelPicker` (searchable, fed by `/api/setup/models`, which lists live models for API keys and aliases for the CLIs; any name can still be typed). Modals use `Dialog`; anything that starts a clock, hands work in or throws it away asks first with `ConfirmDialog`/`ConfirmButton` (`src/components/ui/confirm-dialog.tsx`), never `window.confirm` or an inline second click.
- CLI sign-in from Settings (`src/lib/setup/login.ts`, `/api/setup/login`) drives the official CLIs' own OAuth: `codex login --device-auth`, and `claude setup-token` inside `script` (it needs a terminal). Never implement provider OAuth ourselves. The Claude token is saved to `data/state/claude-oauth-token` and reaches only the `claude` CLI via `buildCliEnv`; an environment token wins. Never log the sign-in output (it contains the token).
- Brand mark and wordmark: `src/components/brand/logo.tsx`, assets in `public/brand/` (the source PNG is `logo-source.png`).
- Tokens, motion curves, keyframes, the `.field` input style and the focus ring live in `src/app/globals.css`. Use `--ease-out` and the `animate-rise-in`/`animate-fade-in` utilities; animate only `transform` and `opacity`; never animate keyboard-driven actions or tab switches.
- Primitives in `src/components/ui/`: `Button` (`busy` keeps the label and adds a spinner), `Pill`, `Avatar`, `PageHeader` and `Card`, `Skeleton`, `Shimmer` (AI and long waits), `Tabs`, `Kbd`, `CopyButton`, `Prose` (light Markdown for AI text) and `toast()`. The toast queue rules are pure in `src/lib/ui/toast-queue.ts`.
- Toast only the outcome of something the user did. Give related toasts one `key` so they replace each other. Field errors stay inline and lasting problems are banners.
- Loading states are skeletons shaped like the content, never "Loading…" text.
- Font variables must stay on `<html>`: Tailwind's `--font-sans` is defined on `:root` and can't see variables set lower down.
- The live session workspace marks itself `data-wide-page`, which collapses the sidebar to an icon rail (and lifts toasts above the chat box) via CSS. Narrow screens get the rail too.

## Known gotchas

- Changing anything under `scenarios/<seed>/` changes its hash and turns it into a "modified seed". After an intentional change, run `pnpm scenarios:validate --rebuild <id>` *before* it's in the manifest, or re-lock with `pnpm scenarios:lock`. Never let a formatter touch `scenarios/`.
- `claude -p`: check `is_error`; `subtype` says `success` even on failures. `claude auth status` only checks that a token exists; the Settings Test button is what proves a login works.
- Docker Desktop and OrbStack file sharing can serve a stale view for about a second after renames in bind-mounted folders. The integration tests wait for this to settle.
- `RUNNER_VERSION` in `shared/runner.ts`, the `image:` tag in `compose.yaml` and the label in `docker/runner/Dockerfile` must change together (`versions.test.ts` checks this). Bump it whenever the runner image changes, so scenarios get re-validated.
- Session code: hold `withSessionLock` only for read-modify-write, never across an AI call or a container run. Load, check and append under the lock, release, do the slow work, then lock again to record the result (see `src/lib/sessions/service.ts`). `updateSession` takes the lock itself, so don't nest it inside `withSessionLock`.
- Session timing rules live in `src/lib/sessions/engine.ts` as pure functions with `now` passed in. Change them there, with tests, not in route handlers.
- Monaco 0.58 uses package subpath exports (`monaco-editor/editor/editor.api`, `monaco-editor/languages/definitions/python/register`). The old `esm/vs/...` paths don't resolve. It's bundled locally, never from a CDN.
- `path.join` on a runtime data path that Next can't resolve statically traces the whole repo into the build. Mark it `/*turbopackIgnore: true*/` (see `sessions/store.ts`).
- Grading starts by itself when a session ends (`ensureGraded` in the session GET, transition and grade routes), in the background on `globalThis`, because it can take minutes with a CLI. Grades are versioned files (`grades/<n>.json` + `.md`); re-grading adds a version and never overwrites one.
- Unreliable mode: in `assistant.jsonl`, `code`, `explanation` and `envelope` are always what the user saw. When an error was injected, the honest versions are in `honestCode`/`honestExplanation`/`honestEnvelope`, and the assistant model's history uses those, so a re-check gets the honest answer. The injection rules are pure, in `src/lib/sessions/unreliable.ts`. Never add `injected`, `honest*` or `naive*` fields to the public session view.
- Compose bind-mounts `./scenarios.local`. `pnpm dev:executor` creates it first; for `docker compose up`, run `mkdir -p scenarios.local` once, or Docker creates it owned by root on Linux. A missing folder is fine for the app and executor.
- The scenario generator (`src/lib/scenarios/generator.ts`) writes straight into `scenarios/<id>/`, because the executor reads scenarios from its read-only mount of that folder. It marks the id as generating so the background validation queue skips it. Integration tests that generate use a `zz-` id and delete the folder afterwards.
- Session ids are a timestamp to the second plus the scenario id. Always get one from `allocateSessionId`, which adds a suffix on collision, and `createSessionFiles` refuses an existing folder.
- Number claims: right/wrong is decided only from the quote text. Estimate signals come from the claimed number's own suffix or an approximation word right before it, never from the model's `precision`. `extractNumbers` skips dates and IDs (`L8`, `Q3`) and reads `30-40`, `30–40` or `30 to 40` as one range: right when the true value is inside it, otherwise only unverified. A wrong note number only triggers the cap when its value is written in a verbatim quote in exactly the fact's unit.
- Scenarios have a `track` (`practice` | `assessment`, optional, default `assessment`, so older scenarios and session snapshots load unchanged). Practice warm-ups are short (10 + 20 min, `difficulty: easy`, one small CSV, three TODOs); assessments are full length (15 + 30). The generator only writes assessments (`draftScenarioJson` sets it). Home's grouping and "Up next" rules are pure in `src/lib/ui/home.ts`.
- Every new session runs under exam rules (`createSession`): the scenario's own timers, no pausing, AI waits count, Part 2 starts by itself 2 minutes after Part 1. A start request (`StartSessionRequestSchema`, strict) carries only the scenario id and the unreliable setting. The session's `mode`, `pausedAt`/`pauses` and `ignoreAiWait` remain only so older practice sessions load: a paused one can still be resumed or abandoned, and one with "Don't count AI waits" still tracks AI calls (`aiPending`, via `trackAiCall`/`endAiCall`), so every AI flow must untrack on failure and apply `recordAiWait` before deciding `isLate`.
- Browser editors: saves are queued (one in flight) and retry by themselves on network or server errors. `flushDeliverables(sessionId)` runs before any transition (`mutate` does it) and returns the saves that failed; hand-ins pass `requireSaved` so a failed save stops them. Edits after the deadline are ignored so the pre-deadline text survives the grace period. The browser orders session snapshots by `serverNow` (stamped when the server read the session), not by send order.
- CLI calls run in their own process group, and a timeout kills the whole group, because npm-installed CLIs are wrappers whose real binary keeps the pipes open.
- Part 2 is one tool of a FastMCP `server.py` (the `serverPy` deliverable, generated from the scenario's `tool` by `renderServerPy`). `tests` runs import it (never as `__main__`) and call the tool per case; `run_tool.py` only returns results, and the app compares them (`src/lib/grading/tool-compare.ts`), so expected values never enter a container. Hidden tests run once, on the saved `server.py`, after the session ends (`ensureHiddenTests`, called by grading).
- The coach is restricted in code, not just by prompt (`src/lib/roles/coach.ts`): a gate call judges which TODO the message is about and whether the candidate explained it, the reply gets that verdict, and `coachReplyProblems` rejects decorator/def/FastMCP lines, long code blocks and any code without an explained step (one retry, then code is stripped). The verdict is stored on each coach reply (`gate`) for grading. When `server.py` changed since the last run, the coach runs the sample tests itself and logs them to `coach-runs.jsonl`, never `runs.jsonl`, so they don't count as the candidate checking their work.
- Grades are schema version 3 (rubric: `problem_breakdown`, `client_questions`, `coach_questions`, `checking_work`, `client_note`, `hidden_tests`). Older grades keep their stored dimensions: read dimension keys with `dimensionKeys`/`dimensionLabel` from `score.ts`, never by indexing with `RUBRIC_DIMENSIONS` alone.
- `runSampleTests` doesn't save `server.py`: the browser saves first, then runs. Tests that run code should save the deliverable too, since hidden tests run on the saved text.
- Scripts in `scripts/` are `.mts`, run with `tsx --conditions=react-server` so `server-only` imports resolve.
- Scenario scripts and assistant code pass an AST check (`docker/runner/fde_sim/ast_check.py`): no `open`, no file I/O functions, no `_` attributes, allowlisted imports. Seed scripts write through the `write_csv` helper.

## Further reading

- **`docs/SPEC.md`**: the full design, including the session rules, the Part 2 tool harness, the coach, the rubric and the UI.
- **`README.md`**: setup and the security model, from the user's point of view.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
