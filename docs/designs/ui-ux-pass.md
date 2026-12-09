# Batch 7: frontend UI/UX pass

Status: planned, to run after batch 6 (unreliable assistant mode and the scenario generator).
This is the brief, not the design yet. The design gets worked out at the start of the batch.

## Goal

Go through every screen and component and make the whole app feel extremely smooth: sleek,
minimal and calm, with motion that helps people understand what's happening rather than
decorating. Cover everything down to the smallest details.

## How to run it

1. **Start with the `frontend` skill.** It routes to `impeccable` and Emil Kowalski's skills
   (`animate`, `choreograph`, `emil-design-eng`, `animation-performance`, etc.) as the work
   narrows.
2. **Research first.** Study well-regarded sleek, minimal web UIs. Likely references: Linear,
   Vercel, Raycast, Stripe Dashboard, Things, Arc, and coding/assessment tools like CoderPad and
   the Replit and Cursor web UIs. For each, note the specific patterns worth adopting (how they
   handle loading, empty states, toasts, page and panel transitions, focus, density, type
   scale), not general impressions. Write the findings into this doc before changing code.
3. **Audit our frontend against them**, screen by screen, then update it.

## Scope (every screen)

Practice list, start session, Part 1 workspace (brief, data preview, client chat, assistant,
plan and note editors, step bar), between parts, Part 2 workspace (Monaco editor, run results,
coach, output requirements, summary), pause screen, grade report, History, Settings, and the
error, loading and not-found pages.

## Details to cover

- **Loading:** skeletons shaped like the content they replace, instead of "Loading…" text.
  No layout shift when data arrives. Pending states for AI replies (two-call client turns,
  assistant runs, the coach, grading that can take a minute or more).
- **Feedback:** a toast system for saves, run results, errors, re-grade started and finished,
  and copy actions. Clear and calm, never stacking up noisily.
- **Motion:** transitions between steps, parts and pages; panels and messages appearing;
  the score reveal on the report; hover, press and focus states. Respect reduced motion.
  Keep it fast and interruptible, and never animate keyboard-driven or high-frequency actions.
- **Autosave status, the countdown's warning states and the conflict banner**, made clear
  without being alarming.
- **Empty states, error states and long or odd content** (long names, huge outputs, no runs).
- **Keyboard and accessibility:** focus order, shortcuts, visible focus, ARIA live regions for
  AI replies and timers.
- **Consistency:** spacing, type scale and component variants unified across screens, keeping
  the existing "working papers" palette and IBM Plex unless the research makes a strong case
  for changing them.

## Constraints

- Browser checks (`agent-browser`) need the developer's approval first (see the root
  `AGENTS.md`). Ask at the start of the batch, since this batch is mostly visual.
- Keep the build, type-check, Biome and tests green, and add tests for any new logic
  (for example the toast queue).
