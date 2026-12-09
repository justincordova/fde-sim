# Assessment realism

Status: implemented. Differences from this design: the CSV viewer shows whole files (up to 2,000 rows); the overall score is capped at 3 (not just code correctness) when fewer than half the hidden tests pass; local scenarios count as verified and validate strictly; the Tests tab shows the lint line only per run, while the Files tab shows it live.

## Context

A real run of the FDE assessment showed where fde-sim differs from it. Part 1 is close (15 minutes, a client who reveals rules only when asked, a separate data assistant). Part 2 is not: the real one has the candidate build **one tool of a FastMCP server** from a `server.py` skeleton with TODO steps, check it with sample tests, and be scored on hidden tests. Its coach is Socratic and hands out code one step at a time, only once the candidate shows they understand. The real screen is also laid out differently: toggleable tabs that split the screen in two.

This design brings the format, the coach, the grading and the workspace in line with the real thing. The real run's scenarios stay private (local, git-ignored); the public repo gets the format and the trap types.

## Goals

- Workspace of toggleable tabs, at most two panes side by side, with a draggable divider.
- Part 1: everything open at once (no step locks), checkpoints for the plan and note, an unprompted client message mid-task, the 6-heading plan and the 60-word note with live checks.
- Part 2: FastMCP `server.py` with TODO comments, `data/*.csv`, `tests/sample.json`, "Run sample tests", hidden tests at hand-in or clock end, a "No problems Python would stop on" lint line.
- A restricted, Socratic coach that reads the files and test results itself and gives one step's code at a time, with a `# your line:` gap, only after the candidate has explained the step.
- Grading on the four signals the real screen states.
- Local, git-ignored scenarios, with the three from the real run authored there.

## Non-Goals

- Randomizing names, dates and ids per run.
- Scoring a "matching rule" taken from the candidate's own plan. Hidden tests use the scenario's rule, as in the real run, where the client's answers settle the rule.
- Real MCP transport. `server.py` is imported and the tool function called directly.

## Design

### Workspace tabs

`TabWorkspace` (`src/components/session/tab-workspace.tsx`) takes a list of tabs (`id`, label, icon, render). A tab bar sits under the session header. State is an ordered list of up to two open tab ids:

- Toggling a closed tab on: with none open it fills the screen; with one open it goes on the right; with two open it replaces the right pane.
- Toggling an open tab off: the other one fills the screen. Both can be hidden (empty state that says how to open one).
- A divider between the panes drags to resize (25–75%), double-click resets 50/50. The split ratio is stored in localStorage; the open tabs are stored per session and part.
- Keyboard: tabs are toggle buttons (`aria-pressed`); ⌘1…⌘5 toggle them.

Part 1 tabs: **Files** (file list, then a viewer: CSVs as a table, text as text), **Client**, **Assistant**, **Plan**, **Note**. Part 2 tabs: **Files** (`server.py` editable in Monaco; data and tests read-only), **Coach**, **Tests** (Run sample tests, the results and the lint line), **Plan** (the Part 1 plan, read-only). Defaults: Part 1 opens Files + Client, Part 2 opens Files + Coach.

### Part 1

- **No step locks.** The five steps and the exam-mode forward-only rule go. All tabs are usable from minute 0. The header shows the clock plus two checkpoints on a thin timeline: "Plan" at minute 10 and "Note" at minute 13 (scaled to `part1Minutes`). Passing a checkpoint with the deliverable empty shows a quiet toast.
- **Late client message.** Scenario field `lateMessage: { atMinute, content }` (optional). The engine delivers it once, when the Part 1 clock passes `atMinute`, as a client chat message flagged `unprompted`. Delivery is server-side and idempotent (checked whenever the session is read). The Client tab shows a "New message from the client" banner and an unread dot on the tab. The client and grader prompts treat it as a stated fact.
- **Example output.** Scenario field `exampleOutput` (optional, text). The client shares it when asked for an example of what they expect. The client prompt also allows stating the as-of date if a fact covers it.
- **Plan format.** Placeholder with the 6 headings: The problem / What I learned and assume / The parts / The things and how they link / The first version in a week / Risks and trade-offs. Live checks under the editor: headings present (6/6), words 200–300. **Note:** a live "N / 60 words" check. Checks are advisory; the grader receives them.

### Part 2 harness

Scenario field `tool` replaces `outputContract` for Part 2:

```jsonc
"tool": {
  "server": "duplicate-checker",              // FastMCP("…")
  "name": "find_duplicate_payments",
  "params": [{ "name": "payments", "file": "payments" }, { "name": "vendors", "file": "vendors" }],
  "docstring": "What the tool returns, with the exact shape.",
  "todos": ["Read the rows as text dicts", "…"],    // 3–5
  "cases": [
    { "name": "sample_1", "sample": true, "rows": { "payments": ["P0012", "P0187"], "vendors": "all" } },
    { "name": "hidden_whole_extract", "rows": { "payments": "all", "vendors": "all" } }
  ]
}
```

- Each param gets a list of text dicts read from its CSV; `rows` picks rows by the first column's value, or `"all"`.
- The scenario ships `solution_tool.py`, a reference implementation of the tool. Validation runs it over every case and stores the expected results in `answer_key.json` (`tests`). Validation fails if a sample and a hidden case are identical or if fewer than 2 samples or 4 hidden cases exist.
- At session start the workspace gets `server.py` (generated from `tool`: imports, `mcp = FastMCP(server)`, `@mcp.tool()` stub with the docstring and the TODOs as numbered comments, `return` placeholder, and `if __name__ == "__main__": mcp.run()`), `data/*.csv`, and `tests/sample.json` (inputs plus expected outputs for samples only).
- Runner: `mcp` is installed in the runner image. A new run type `tests` imports `server.py` (with `__name__ != "__main__"`), calls the tool per case and compares to expected: deep equality, numbers within 0.005, dict key order ignored, list order significant (docstrings state the order). It reports pass/fail, a short diff and any exception per case. A `lint` step runs `python -m py_compile` and reports "No problems Python would stop on" or the first error with its line.
- Hidden tests run on the graded snapshot at hand-in or clock end. Results are stored on the session and shown in the report (names hidden, pass/fail and a one-line reason).
- Part 2 has no summary deliverable and no output CSV. `solution.py` keeps producing the facts used to grade the Part 1 note.

### Coach

Every coach turn gets the full `server.py`, `tests/sample.json`, the CSV headers plus up to 60 rows per file (the coach "reads the files"), the latest sample-test and lint results (the engine runs them before the turn if the code changed), the tool spec and the Part 1 plan.

Two calls per turn, like the client:

1. **Gate** (`coachGate`): which TODO the candidate is on, and whether their message (or the conversation so far) states the approach for that step in their own words: what it does, the rule, where it sits. Output `{ step, understood, missing }`.
2. **Reply**, with the gate's verdict in the prompt:
   - Not understood: no code. Ask one or two guiding questions aimed at `missing`.
   - Understood: code for that one step only, 8 lines at most, with one line left as `# your line: <hint>`.
   - Always: correct wrong assumptions from the real files ("there's no notes column"), point out placement and indentation bugs, say which sample tests will and won't pass yet, and end with `Next piece: …` and `Check that row N …`.
   - Never the whole function, even when asked directly; say so and offer the next piece.

A guard rejects replies that contain the `@mcp.tool()` line, the tool's `def`, or a code block over 12 lines, and regenerates once with a stricter note (then falls back to the questions-only form). The Insert/Replace buttons go; code blocks keep Copy.

### Grading

Rubric dimensions become:

| Dimension | Source |
|---|---|
| `problem_breakdown` | plan (6 headings, parts and things), TODO-by-TODO progress |
| `client_questions` | Part 1 client chat (rules found, example and as-of asked for) |
| `coach_questions` | Part 2 coach chat (explains before asking, asks per step) |
| `checking_work` | assistant profiling (distinct values, formats), sample test runs, checks against data |
| `client_note` | note (≤60 words, plain, numbers right) |
| `hidden_tests` | deterministic: passed / total, on a 1–5 scale |

The report leads with hidden tests passed (e.g. "7 of 9 hidden tests") and the written feedback. The overall score stays but sits behind "Show score". Older sessions keep their stored dimensions; labels fall back for unknown keys.

### Scenarios

- Public seeds are converted to the `tool` format, each with a `solution_tool.py`, 3–5 TODOs and cases. The generator prompt and its example are updated to produce `tool` and `solution_tool.py`.
- `scenarios.local/` (git-ignored) is loaded next to `scenarios/`; its scenarios show a "Local" tag and skip the seed lock. It holds the three from the real run: team lunch (3 TODOs, easy), Ridgeline AR aging, Oxford General / St. Mark's double bookings (late privacy message, 5 TODOs). The data is invented to reproduce the traps in the notes.

## Key Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Max panes | 2; a third replaces the right | Matches the real site; keeps panes usable on a laptop |
| Hidden test expectations | Computed from `solution_tool.py` at validation | One source of truth; authors write inputs, not outputs |
| Coach restriction | Gate call + prompt + structural guard | Prompt alone leaks whole functions when asked directly |
| Step locks | Removed, replaced by checkpoints | The real Part 1 has every material open from the start |
| CSV output contract | Dropped for Part 2 | The real task is a tool function checked by tests |
| Real-run scenarios | `scenarios.local/`, git-ignored | Assessment content may be confidential; the repo is public |

## Rejected Alternatives

- Keeping the CSV mode beside the tool mode: two Part 2 paths to maintain for a format the real assessment doesn't use.
- Grading against the candidate's own plan rule: needs an LLM to turn prose into a rule and makes hidden tests unreliable.
- Real MCP stdio calls in the runner: slower and adds nothing; FastMCP's decorator returns the plain function.
- Coach with live tool calls (read file, run tests): the engine supplies the same information up front, with no agent loop.

## Edge Cases & Constraints

- `server.py` that fails to import: every test fails with the import error; the lint line shows it.
- Tool that hangs: the runner's existing timeout applies per run; report "timed out".
- Late message when the candidate is already past `atMinute` on resume: delivered once on the next read.
- Tool returns floats vs Decimals: compare after converting numbers to float.
- Runner stays offline; `mcp` is installed at image build.

## Open Questions

- None.
