# fde-sim

A local practice simulator for AI-assisted Forward Deployed Engineer (FDE) technical interviews.

You get a messy client problem, interview a simulated client, use an AI data assistant to count and verify, and write a plan and a client note (Part 1). Then you build one tool of a small Python MCP server from a skeleton with TODO steps, with a coach that gives code one step at a time once you've explained it, checking your work with sample tests (Part 2). The report leads with how many hidden tests your tool passed, plus rubric feedback on how you broke the problem down, questioned the client and the coach, checked your work, and wrote the note. Everything runs on your machine with Docker, using your own AI access: a Claude or ChatGPT subscription through the official CLIs, or an Anthropic/OpenAI API key.

Home lists two kinds of scenario: **Practice** warm-ups first (one small file, a couple of hidden rules, 10 + 20 minutes), then full-length **Assessments** like the real thing (15 + 30 minutes). New to it? Start with a warm-up.

Every session runs like the real test: the scenario's own timers, no pausing, and Part 2 starts by itself two minutes after Part 1 ends. The one setting you choose is whether the data assistant is unreliable, sometimes giving a subtly wrong count for you to catch.

> Status: under active development. See [`docs/SPEC.md`](docs/SPEC.md) for the full design.

## Requirements

- Docker Engine 26 or later: [OrbStack](https://orbstack.dev) or Docker Desktop on macOS, Docker Engine on Linux. Rootless Docker isn't supported.
- A desktop browser at least 1280 px wide.

## Quick start

```bash
git clone <repo-url> fde-sim
cd fde-sim
docker compose up --build
```

Open <http://127.0.0.1:3000>.

### Sign in to an AI provider

Pick at least one. The Settings page shows what's detected.

- **Claude Pro/Max:** in Settings, use **Sign in** next to Claude Code CLI. Approve on Anthropic's page and paste the code it shows back into fde-sim. The Claude CLI creates a one-year token, stored in `data/state/claude-oauth-token` (owner-only, git-ignored) and passed only to the CLI. From a terminal instead: `docker compose exec -it app fde-sim-login claude`, then put the printed token in `.env.local` as `CLAUDE_CODE_OAUTH_TOKEN=...` (an `.env.local` token takes precedence).
- **ChatGPT:** in Settings, use **Sign in** next to Codex CLI, open OpenAI's page and enter the code shown. The login is kept in a Docker volume. From a terminal instead: `docker compose exec -it app fde-sim-login codex`.
- **API keys:** add `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` to `.env.local`.

After editing `.env.local`, run `docker compose up -d` (a plain `restart` doesn't reload it).

### Try it without signing in

Turn on **Demo mode** at the top of Settings (or set `FDE_SIM_DEMO=1` in `.env.local`, or run `pnpm dev:demo`). The client, assistant, coach and grader then give canned replies, so you can click through every screen with no login or API key. Docker still runs your code, so the sample and hidden tests are real. The grade is marked as a demo, and scenario generation is off.

## Security model

fde-sim runs AI-written Python, so it's built to stay local and contained:

- The app is published on `127.0.0.1` only, and every API request needs a matching Host/Origin and a per-launch token, so other web pages can't drive it.
- The `app` container has **no Docker socket**. Only the small `executor` service has it, and it can only start the pinned runner image in a fixed set of ways. It accepts no images, flags, commands or paths from requests.
- Every Python run is a fresh container with no network, a read-only root filesystem, no capabilities, a non-root user, resource limits, and only its own job folder. Nothing from your machine is mounted into it.
- The CLIs run with an allowlisted environment, so API keys never reach them and they can't silently bill an API key instead of your subscription.

## Development

```bash
pnpm install
cp .env.example .env.local   # set FDE_SIM_EXECUTOR_SECRET (openssl rand -hex 32)
pnpm dev:executor            # executor + runner in Docker, published on 127.0.0.1:3100
pnpm dev                     # Next.js on 127.0.0.1:3000
pnpm dev:demo                # the same, in demo mode (canned AI replies, no sign-in)
```

In dev mode the app uses your host's `claude`/`codex` with your normal user privileges.

### Private scenarios

Put scenarios you don't want to commit in `scenarios.local/<id>/`, in the same format as `scenarios/`. The folder is git-ignored and shows up next to the shared scenarios with a "Local" tag. Local scenarios are never seeds, and a local id that clashes with one in `scenarios/` is ignored. Create the folder before `docker compose up` (`mkdir -p scenarios.local`), or Docker creates it owned by root on Linux. `pnpm scenarios:validate` checks local scenarios too (`--repo` or `--local` limits it to one folder); build a new one's data and answer key with `pnpm scenarios:validate --rebuild <id>`.

| Command | What it does |
|---|---|
| `pnpm test` | Unit tests |
| `pnpm test:integration` | Real-Docker isolation tests (needs `pnpm dev:executor`) |
| `pnpm type-check` | TypeScript |
| `pnpm check` | Biome lint and format check |
| `pnpm build` | Production build |

## License

MIT
