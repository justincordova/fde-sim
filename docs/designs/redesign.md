# Redesign: branded, professional UI

Status: implemented. Follows `ui-ux-pass.md` (its motion and toast work stays).

## Why

The UI pass made the app smooth but it still read as basic: a text wordmark that looked like a
button, flat pages, no brand. The developer's reference projects (rumi, ArcadeAI, justin) share a
taste this app lacked: a real light *and* dark theme, a small semantic token set, a brand mark
with a tight wordmark, mono for metadata, rounded-full status pills, hover lift on cards, and a
low-key texture on identity surfaces only.

## Decisions (from the developer)

- Light and dark themes with a toggle; light is the default, system preference respected.
- Left sidebar app shell (collapses to an icon rail inside a live session).
- Personality: a crisp pro tool (Linear/Vercel grade). Brand green used sparingly as the accent.
- The home page becomes a dashboard: hero, your stats, resume card, scenario cards.
- New dependencies: `lucide-react` (icons) and `motion` (layout and presence animations).

## Brand

- **Mark:** the notebook-"F" with a rising bar chart (`public/brand/`). `logo-*.png` for light,
  `logo-dark-*.png` (navy turned to light ink, green brightened) for dark. `src/app/icon.png` is
  the favicon. The source is `public/brand/logo-source.png`.
- **Wordmark:** "fde-sim" in Plex Sans semibold, tight tracking, with a muted "sim"; never styled
  as a control.
- **Colors** come from the mark: ledger green `#1b744b` and notebook navy `#172334`.

| Token | Light | Dark |
|---|---|---|
| `paper` (canvas) | `#f5f6f3` | `#0b1016` |
| `sheet` (surface) | `#ffffff` | `#111821` |
| `sheet-2` (raised/inset) | `#eff1ec` | `#17202b` |
| `rule` / `rule-strong` | `#e2e5df` / `#cdd2c9` | `#1f2935` / `#2c3846` |
| `ink` / `ink-muted` / `ink-faint` | `#121b27` / `#4f5a69` / `#7c8592` | `#e6ebf1` / `#9ba6b3` / `#6f7b89` |
| `ledger` / `-strong` / `-soft` | `#1b744b` / `#145a3a` / `#e2f0e8` | `#3fbf7f` / `#62d39a` / `#3fbf7f1f` |
| `flag` / `-soft` | `#a35a0c` / `#f7ecdc` | `#f0a94b` / `#f0a94b1c` |
| `stop` / `-soft` | `#b3312b` / `#f8e4e1` | `#f2766d` / `#f2766d1c` |
| `code` / `code-ink` | `#141c27` / `#e4e9ef` | `#0a0f15` / `#dfe5ec` |

Token names stay (`paper`, `sheet`, `ink`, `rule`, `ledger`, `flag`, `stop`), so every existing
component themes itself; values switch on `[data-theme="dark"]`. Code blocks use `code`/`code-ink`
so they stay dark in both themes.

- **Type:** IBM Plex Sans for UI, Plex Mono for numbers, metadata labels and code. Headings
  semibold at −0.02em. Small mono uppercase labels for section eyebrows only where they label
  data (stats, panels), not above every heading.
- **Depth:** hairline borders plus tinted shadows (`--shadow-card`, `--shadow-float`), radius 10 px
  on cards, 8 px on controls, rounded-full pills.
- **Texture:** a faint dot grid with a green radial wash behind the dashboard hero and the report
  score, nowhere else.

## Layout

```
┌──────────┬──────────────────────────────────────────┐
│ [F] fde- │  page header (title, actions)            │
│     sim  │                                          │
│          │  content                                 │
│ ⌂ Home   │                                          │
│ ◷ History│                                          │
│ ⚙ Settings│                                         │
│          │                                          │
│ ┌──────┐ │                                          │
│ │Resume│ │                                          │
│ └──────┘ │                                          │
│ ◐ theme  │                                          │
└──────────┴──────────────────────────────────────────┘
```

- Sidebar 240 px: mark + wordmark, nav with icons and a sliding active pill (motion `layoutId`),
  a "session in progress" card with its live clock, theme toggle at the bottom.
- In a live session the sidebar is a 60 px icon rail so the workspace keeps its width.
- **Home:** hero (mark, one-line purpose, primary "Start practicing" and a quiet "Generate"),
  stat tiles (sessions, latest, best, average per rubric dimension as mini bars), resume card,
  scenario cards in a two-column grid (difficulty pill, area, persona initials, timers, status),
  and a dashed "Generate a scenario" tile that opens the generator.
- **Start page:** scenario summary card beside the setup form; mode choices as cards with icons.
- **Workspace:** panels become cards on the canvas; the session bar carries step chips, the clock
  and actions.
- **Report:** a score ring (SVG, draws in once) with the rubric beside it; sections as cards.
- **History:** a line chart of overall score over time, then the table in a card.
- **Settings:** each group in a card; status pills instead of bare glyphs.

## Theme mechanics

An inline script in `<head>` sets `data-theme` from `localStorage` (or the system preference)
before paint, so there's no flash. The toggle cycles light/dark/system. Monaco gets a matching
dark theme.
