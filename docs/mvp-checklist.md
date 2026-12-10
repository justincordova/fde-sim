# Self-hosted MVP checklist

What's left before fde-sim is a self-hosted MVP that other people can clone and use, tagged
`v0.1.0`. The public hosted version is a separate, deferred plan: `docs/designs/hosted.md`.

Written 2026-12-10. Tick items off as they land.

## Before the real assessment (Sun Dec 13)

- [x] Rebuild the executor for runner 4 (`pnpm dev:executor`, then restart `pnpm dev`).
- [ ] **Check the cheaper grader.** The grader default moved from Opus to Sonnet. Re-grade 2–3
      finished sessions from the report page and compare them with their existing Opus grades,
      which are kept as older versions.
  - If the overall scores land within about 0.5 and the same dimensions come out weak, trust
    Sonnet.
  - Otherwise, set the grader back to `opus` in Settings.
  - The 5 oldest sessions (before the Part 2 tool format) can't be re-graded, so pick newer ones.

## Must-have for v0.1.0

### 1. Fresh-clone walkthrough
Nobody has followed the README end to end as a new user recently. CI only builds the images.
- [ ] In an empty folder: `git clone`, then follow `README.md` exactly with `docker compose up
      --build`.
- [ ] First run with no subscription signed in: demo mode works, and the banner and Settings explain
      how to sign in.
- [ ] Sign in each provider from Settings (Claude subscription, ChatGPT subscription, an Anthropic
      key, an OpenAI key) and press Test for every role.
- [ ] Play one practice warm-up and one full assessment to the end. Check that the grade report
      appears and shows in History.
- [ ] Repeat on Linux (native Docker Engine 28+), not only macOS. Check the `scenarios.local`
      ownership note in the README.
- [ ] Fix every README step that was wrong or unclear.
- [ ] Check that `gpt-6.1-terra` (the new ChatGPT-subscription grader default) works through the
      Codex CLI. If it doesn't, change the `codex-cli` grader default.

### 2. Reference solutions for the coach
Today the coach sees the tool spec, TODOs, sample tests and data rows, but **not** the reference
solution or answer key. Now that it runs on the fast tier (Haiku / GPT-6 Luna), grounding it in a
known-good solution should make its hints more accurate.
- [ ] Design it first (brainstorm). Questions to settle:
  - Give it `solution_tool.py` alone, or also 1–3 alternative correct solutions (for example a
    pandas version and a plain-Python version), so it doesn't push one style?
  - Where do alternatives live: `scenarios/<id>/solutions/*.py`?
  - Validation must prove every alternative passes the hidden tests, via a `reference` run per
    file.
  - Alternatives change the scenario hash, so the seeds need re-locking.
  - Prompt rule: the coach uses the solution to judge correctness and pick the next question, and
    never quotes it. The existing code guard (`coachReplyProblems`) already blocks code in replies.
    Add a test that solution lines never appear in a coach reply.
  - The grader must not count reference-like code from the coach against the candidate.
    `coachShare` already measures what the coach wrote.
- [ ] Implement, test, re-lock the seeds, and run `pnpm scenarios:validate --strict`.

### 3. Docs
- [ ] Run sync-docs. `docs/SPEC.md` still lists the old default models (coach Sonnet/6.2 Sol,
      grader Opus/6.2 Astra), and it should point to the deferred hosted plan.
- [ ] README: mention the default models and how to change them in Settings.
- [ ] Add a gotcha to `AGENTS.md`: changing `DEFAULT_MODELS` also changes expectations in the
      integration tests (`session-flow`, `grading-flow`), so run `pnpm test:integration`. CI
      caught this on 2026-12-10.

### 4. Release hygiene
- [ ] Pin Docker base images to digests:
  - `node:22-bookworm-slim` in the app image,
  - node alpine in the executor image,
  - `python:3.12-slim-bookworm` in the runner image,
  - `ghcr.io/astral-sh/uv:0.9`.

  Changing the runner image means bumping `RUNNER_VERSION` (to 5) in all three places.
- [ ] Add `docs/VERSIONING.md`:
  - `v0.1.0` = this checklist done,
  - patch tags for fixes,
  - the session data format version is `schemaVersion` in `session.json` and grade schema version
    3, both separate from tags.
- [ ] Tag `v0.1.0` (`git tag -a v0.1.0 -m "..."`) once everything above is green, and write short
      GitHub release notes: what it is, requirements, quick start.

## Nice to have (after v0.1.0)

- [ ] **More scenarios.** There are 7 full-length assessments and 3 warm-ups. A few more domains
      would stop repeat practice from turning into memorization. Generate with the generator
      (Opus), review by hand, validate strictly, then lock.
- [ ] A short "writing your own scenario" guide (`scenarios.local/` format, `--rebuild`, then
      strict validation). AGENTS.md has the facts; users need a friendlier version.
- [ ] A README screenshot or short GIF of a session.
- [ ] GitHub issue templates (bug report with the setup-check output).
- [ ] Measure real token use per session with each provider, as the first half of the hosted
      plan's Phase 0.

## Known limits (accepted for v0.1.0)

- Single user, local only. Never expose it on a network (README "Security model").
- Sessions created before the Part 2 tool format open and show in History, but can't be
  re-graded.
- One unfinished session at a time.
