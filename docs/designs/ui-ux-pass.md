# Batch 7: frontend UI/UX pass

Status: implemented. The brief is below, followed by the research findings and the design.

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

## Research findings

Sources: Emil Kowalski's articles and Sonner, Vercel's Geist and Web Interface Guidelines, shadcn,
NumberFlow, and Linear's redesign post. Linear's and Geist's exact tokens come from third-party
extractions of their CSS; the timer guidance is a synthesis (no first-party write-up exists).

- **Motion tokens.** One strong ease-out for nearly everything (`cubic-bezier(0.23, 1, 0.32, 1)`,
  Emil; Linear uses an ease-out-quad), 100–160 ms for color and press, 200–250 ms for panels,
  exits faster than entrances. Animate only `transform` and `opacity`, never `transition: all`.
  Button press is `scale(0.97)`. Enter from `scale(0.95)`/a few px of rise with opacity 0.
- **What not to animate.** Keyboard-driven actions, tab switches, route changes and anything seen
  hundreds of times a day (Raycast has no open animation). Hover is a color change only, gated on
  `(hover: hover) and (pointer: fine)`. Reduced motion replaces movement with a short fade.
- **Loading.** Skeletons in the exact shape of the content, pulsing rather than shimmering,
  shown only after ~150–200 ms so fast loads don't flash. `aria-busy` on the region. A loading
  button keeps its label and adds an indicator. AI "thinking" is a shimmering text line in the
  muted color, not a spinner.
- **Toasts (Sonner, Geist).** Bottom-right, at most 3, ~4 s, errors longer. Pause on hover and
  while the tab is hidden. Replace by id instead of stacking. Toast only final outcomes of
  actions the user took; field errors stay inline and persistent warnings are banners.
  `aria-live="polite"`, `assertive` only for errors. Copy: "Settings saved", never
  "successfully".
- **Focus (Geist, shadcn).** `:focus-visible` only; a two-ring shadow (page-colored gap, then the
  accent) reads cleanly on any surface; fields get an accent border plus a soft 3 px ring.
- **Density and type (Geist, Linear).** 14 px is the workhorse, 13 px secondary, 12 px tertiary
  only; 13 px mono next to 14 px sans; headings tightened about −0.01 to −0.02em; tabular
  numerals on timers, scores and table columns.
- **Timers.** Escalate in steps (neutral, then amber, then red) with a text cue, color change
  only, no pulsing. Announce milestones (5 and 1 minutes left) to screen readers, never the tick.
- **Score reveal.** Score first, then the breakdown staggered 50–80 ms, played once on first
  view, instant when revisited.
- **Empty and error states.** A sentence and one next step; errors say what went wrong and how to
  fix it.

## Design

The "working papers" palette and IBM Plex stay: the research favors restraint, and the palette
already does what it argues for (neutral surfaces, one accent, status colors with meaning). The
countdown stays the one prominent element and gains a thin time rule under the session header.

- **Tokens** in `globals.css`: `--ease-out`, `--ease-in-out`, durations, keyframes for rise-in,
  fade-in, skeleton pulse and text shimmer, thin themed scrollbars, `::selection`, the two-ring
  focus, a shared field style. Reduced motion collapses movement to fades.
- **New primitives** in `src/components/ui/`: `Skeleton` (delayed reveal), `Toaster`/`toast()`
  on a pure queue (`src/lib/ui/toast-queue.ts`, unit-tested), `Shimmer` text for AI waits, `Kbd`,
  `Tabs` (one tab list for the three hand-rolled copies), `Spinner` for buttons.
- **Toasts for:** settings saved, scenario verified, re-validate and re-grade started/finished,
  generator finished, copy actions, step or transition failures (today silently swallowed),
  and autosave errors. No toast for saves (the inline status covers it) or run results (the
  results panel is always visible next to the editor).
- **Chats:** your message appears at once (optimistic) with a shimmering "replying" line; on
  failure the text returns to the box. New messages rise in; existing ones never replay when a tab
  is reopened. Smooth scroll for new messages, instant on mount.
- **Skeletons:** Practice list, start page, session workspace, data preview, History table,
  report while grading, and the Monaco editor.
- **Session header:** aligned with the app header (both use the session width on session pages),
  time rule, milestone announcements, "held for a reply" at 0:00 when "Don't count AI waits"
  holds the deadline, confirm buttons that disarm on Escape or after a few seconds.
- **Report:** overall score counts up once, rubric bars fill with a short stagger, first view only.
- **Monaco:** a theme on the palette with thin scrollbars and no gray scrollbar gutter.

### Found along the way

- **The app never rendered in IBM Plex.** The font variables were set on `<body>`, but Tailwind
  defines `--font-sans` on `:root`, where they didn't exist, so every page fell back to the
  system font. They now sit on `<html>`.
- **Coach and assistant replies showed raw Markdown** (`**bold**`, backticks, `- ` lists). They
  now go through a small parser (`src/lib/ui/light-markdown.ts`) rendered as React elements, so
  model text can't inject HTML.
