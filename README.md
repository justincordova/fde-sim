# fde-sim

A local practice simulator for AI-assisted Forward Deployed Engineer (FDE) technical interviews.

You get a messy client problem, interview a simulated client, use an AI data assistant to count and verify, and write a plan and a client note (Part 1). Then you build one tool of a small Python MCP server from a skeleton with TODO steps, with a coach that gives code one step at a time once you've explained it, checking your work with sample tests (Part 2). The report leads with how many hidden tests your tool passed, plus rubric feedback on how you broke the problem down, questioned the client and the coach, checked your work, and wrote the note. Everything runs on your machine with Docker, using your own AI access: a Claude or ChatGPT subscription through the official CLIs, or an Anthropic/OpenAI API key.

Home lists two kinds of scenario: **Practice** warm-ups first (one small file, a couple of hidden rules, 10 + 20 minutes), then full-length **Assessments** like the real thing (15 + 30 minutes). New to it? Start with a warm-up.

Every session runs like the real test: the scenario's own timers, no pausing, and Part 2 starts by itself two minutes after Part 1 ends. The one setting you choose is whether the data assistant is unreliable, sometimes giving a subtly wrong count for you to catch.

> Status: under active development. See [`docs/SPEC.md`](docs/SPEC.md) for the full design.

## Requirements

- Docker: [OrbStack](https://orbstack.dev) or Docker Desktop (engine 26 or later) on macOS, or Docker Engine **28 or later** on Linux. Older Linux engines let other machines on your network reach ports published on 127.0.0.1, so the app refuses them. Rootless Docker isn't supported.
- A desktop browser at least 1280 px wide.

## Quick start

```bash
git clone https://github.com/justincordova/fde-sim.git
cd fde-sim
mkdir -p scenarios.local     # before the first `up`, or Docker creates it owned by root on Linux
cp .env.example .env.local   # optional: only needed for API keys, a Claude token or demo mode
docker compose up --build -d # the first build takes a few minutes
```

Open <http://127.0.0.1:3000>, then go to **Settings** and check that every Docker row is green. The `runner` service exits as soon as its image is built, so `runner-1 exited with code 0` is expected.

Run one copy at a time: the Compose project and the run volume have fixed names, so starting a second clone replaces the first one's containers.

### Sign in to an AI provider

Pick at least one. The Settings page shows what's detected.

- **Claude Pro/Max:** in Settings, use **Sign in** next to Claude Code CLI. Approve on Anthropic's page and paste the code it shows back into fde-sim. The Claude CLI creates a one-year token, stored in `data/state/claude-oauth-token` (owner-only, git-ignored) and passed only to the CLI. From a terminal instead: `docker compose exec -it app fde-sim-login claude`, then put the printed token in `.env.local` as `CLAUDE_CODE_OAUTH_TOKEN=...` (an `.env.local` token takes precedence).
- **ChatGPT:** in Settings, use **Sign in** next to Codex CLI, open OpenAI's page and enter the code shown. The login is kept in a Docker volume. From a terminal instead: `docker compose exec -it app fde-sim-login codex`.
- **API keys:** add `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` to `.env.local` (create it with `cp .env.example .env.local`).

After editing `.env.local`, run `docker compose up -d` (a plain `restart` doesn't reload it).

### Try it without signing in

Turn on **Demo mode** at the top of Settings (or set `FDE_SIM_DEMO=1` in `.env.local`; in dev mode, `pnpm dev:demo`). The client, assistant, coach and grader then give canned replies, so you can click through every screen with no login or API key. Docker still runs your code, so the sample and hidden tests are real. The grade is marked as a demo, and scenario generation is off.

### Troubleshooting

- **Port 3000 is taken:** `FDE_SIM_PORT=3001 docker compose up -d`, or put `FDE_SIM_PORT=3001` in a `.env` file next to `compose.yaml` (`.env.local` doesn't set the port).
- **Settings says the runner image is missing or out of date:** `docker compose up --build -d`.
- **"Can't reach the executor" or the executor is unhealthy:** check that Docker is running and `/var/run/docker.sock` exists (Docker Desktop: Settings → Advanced → "Allow the default Docker socket to be used"). See `docker compose logs executor`.
- **"The app can't write to data/" (uid-remapped Linux):** set `FDE_SIM_UID` and `FDE_SIM_GID` in `.env.local` to the output of `id -u` and `id -g`, then `docker compose up -d`.
- **Changed `.env.local` and nothing happened:** use `docker compose up -d`, not `restart`.
- **Logs:** `docker compose logs -f app`.

## Your data

Everything stays on your machine:

- `data/config.json`: which provider and model each AI role uses.
- `data/sessions/`: your sessions (transcripts, code, test runs, grades).
- `data/state/`: setup state, the Claude sign-in token and scenario validation results.
- Docker volumes `fde-sim_claude-home` and `fde-sim_codex-home` (CLI logins) and `fde-sim-exec` (temporary run folders).
- Scenarios you generate are written to `scenarios/<id>/` as untracked folders.

What you type, your code and the scenario data are sent to the AI provider you picked.

## Updating and removing

- **Update:** `git pull && docker compose up --build -d`
- **Stop:** `docker compose down`. The services restart with Docker until you do.
- **Remove everything, including CLI logins:** `docker compose down -v --rmi local`, then delete the folder.

## Security model

fde-sim runs AI-written Python, so it's built to stay local and contained:

- The app is published on `127.0.0.1` only, and every API request needs a matching Host/Origin and a per-launch token, so other web pages can't drive it.
- The `app` container has **no Docker socket**. Only the small `executor` service has it, and it can only start the pinned runner image in a fixed set of ways. It accepts no images, flags, commands or paths from requests.
- The Docker socket is root-level control of Docker on most systems. That's why the executor is kept small, takes no free-form input, runs with a read-only root filesystem and only the capabilities it needs, and is reachable only on an internal Compose network: not from your browser or your LAN.
- Never publish the app on a network address or put it behind a public proxy. It's a single-user local tool with no accounts.
- It trusts everything running on your computer as you. The launch token stops web pages, not local programs: any process or other user account that can reach `127.0.0.1` can use the app like you can, including your sign-ins and API keys. Use it on a computer only you use. The `data/` folder is made private to your user (`0700`); in Docker this works when the folder belongs to the user the app runs as, which the default setup ensures.
- The tests check your work; they can't stop you cheating yourself. Your `server.py` runs in the same Python process as the test runner, so code written to fake its own results could. Expected answers never enter the container, so it can't read them.
- Every Python run is a fresh container with no network, a read-only root filesystem, no capabilities, a non-root user, resource limits, and only its own job folder. Nothing from your machine is mounted into it.
- The CLIs run with an allowlisted environment, so API keys never reach them and they can't silently bill an API key instead of your subscription.

## Development

Needs Node 22+ and pnpm 11 (`corepack enable` picks the version in `package.json`), plus Docker, and the `claude` and/or `codex` CLIs on your host for real AI replies.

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
