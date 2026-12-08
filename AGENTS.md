# fde-sim — Agent Context

A local practice simulator for AI-assisted Forward Deployed Engineer interviews. Next.js (App Router) is both the UI and the local backend. All Python runs in throwaway Docker containers started by a separate `executor` service. AI roles (client, assistant, coach, grader, generator) go through one provider layer with four adapters: the `claude` and `codex` CLIs, and the Anthropic and OpenAI APIs.

## Repo layout

- `src/`: Next.js app (pages, `/api` routes, `lib/` server code, `components/`)
- `executor/`: the executor service (Node builtins only)
- `shared/`: code shared by the app and the executor
- `docker/`: Dockerfiles, the app entrypoint, and the runner's Python wrappers
- `scenarios/`: practice scenarios, plus the seed manifest
- `scripts/`: scenario tooling
- `data/`: local state (git-ignored)
- `docs/`: spec

## Commands

```bash
pnpm dev:executor        # executor + runner in Docker, on 127.0.0.1:3100 (needs FDE_SIM_EXECUTOR_SECRET in .env.local)
pnpm dev                 # Next.js on 127.0.0.1:3000, using the host's claude/codex
docker compose up --build  # the full stack, as users run it

pnpm test                # unit tests (Vitest, project "unit")
pnpm test:integration    # real-Docker tests; needs pnpm dev:executor
pnpm scenarios:validate [--strict|--rebuild] [id...]
pnpm scenarios:lock [id...]      # record seed hashes in scenarios/seeds.lock.json
pnpm scenarios:check-lock
```

The pre-commit gate is: `pnpm check`, `pnpm type-check`, `pnpm test`, `pnpm build`. Also run `pnpm test:integration` when you change the executor, the runner or the scenarios.

## Tech stack

| Layer | Choice |
|---|---|
| Runtime | Node 22 in Docker; app is Next.js 16 standalone with React Compiler |
| Validation | Zod v4, imported from `zod/v4` |
| Python runner | Python 3.12, pandas 3 and numpy pinned in `docker/runner/uv.lock` |
| Lint/format | Biome (excludes `scenarios/` and Markdown) |
| UI | Tailwind v4 tokens in `src/app/globals.css`; IBM Plex Sans and Plex Mono |

## Key architectural patterns

- **Only the executor touches Docker.** The app has no socket. It sends the executor a run type plus content (code), never paths, images or flags. Run containers use the hardening flags in `executor/src/docker-args.ts`, and `src/tests/executor/docker-args.test.ts` pins them. Don't add a way to pass flags or paths through a request.
- **Every `/api` route is guarded in `src/proxy.ts`:** Host/Origin for all requests, plus a launch token (cookie echoed in the `x-fde-sim-token` header) for `/api`. Browser code must call the API through `api()` in `src/utils/api-client.ts`. No Server Actions.
- **Hidden information never reaches the browser.** Pages and `/api` responses use public views (`toPublicScenario`, the session public view). Hidden facts, answer keys, rubric details, qualified-but-undisclosed facts and injected-error values stay server-side, and tests check this.
- **Trust state belongs to the app.** Validation and "verified" are recorded in `data/state/` against a scenario's content hash and the runner version. Seeds are identified by `scenarios/seeds.lock.json`. Editing any hashed scenario file resets trust.
- **AI calls go through `chat`/`chatJson` in `src/lib/providers`.** Structured output is a Zod schema converted to a strict JSON schema: every property required, optional ones nullable. CLIs get an allowlisted environment (`cli-env.ts`) so API keys never reach them.
- **Mutable process state lives on `globalThis`** (launch token, adapter cache, validation queue, session locks), so route handlers share it and it survives dev hot reloads.

## Known gotchas

- Changing anything under `scenarios/<seed>/` changes its hash and turns it into a "modified seed". After an intentional change, run `pnpm scenarios:validate --rebuild <id>` *before* it's in the manifest, or re-lock with `pnpm scenarios:lock`. Never let a formatter touch `scenarios/`.
- `claude -p`: check `is_error`; `subtype` says `success` even on failures. `claude auth status` only checks that a token exists; the Settings Test button is what proves a login works.
- Docker Desktop and OrbStack file sharing can serve a stale view for about a second after renames in bind-mounted folders. The integration tests wait for this to settle.
- `RUNNER_VERSION` in `shared/runner.ts`, the `image:` tag in `compose.yaml` and the label in `docker/runner/Dockerfile` must change together (`versions.test.ts` checks this). Bump it whenever the runner image changes, so scenarios get re-validated.
- Scripts in `scripts/` are `.mts`, run with `tsx --conditions=react-server` so `server-only` imports resolve.
- Scenario scripts and assistant code pass an AST check (`docker/runner/fde_sim/ast_check.py`): no `open`, no file I/O functions, no `_` attributes, allowlisted imports. Seed scripts write through the `write_csv` helper.

## Further reading

- **`docs/SPEC.md`**: the full design. Check `docs/designs/` for in-flight work it may not reflect yet.
- **`README.md`**: setup and the security model, from the user's point of view.
