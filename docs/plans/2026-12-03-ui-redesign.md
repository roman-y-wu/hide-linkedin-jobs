# UI redesign: quiet, native-feeling (Notion / Apple restraint)

Goal: the extension should look like a calm system utility, not a themed widget.
One neutral ink palette, hairlines instead of shadows, one accent, red only for
the destructive act (blocking). Light and dark via `prefers-color-scheme`.

## Tokens (use these exact values everywhere)

| Token | Light | Dark |
|---|---|---|
| `--bg` | `#FFFFFF` | `#191919` |
| `--surface` (grouped rows, inputs) | `#F7F7F5` | `#202020` |
| `--surface-hover` | `#EFEFED` | `#2C2C2C` |
| `--ink` (text) | `#37352F` | `rgba(255,255,255,0.81)` |
| `--ink-secondary` | `#787774` | `#9B9B9B` |
| `--ink-tertiary` (placeholders, icons) | `#A5A29A` | `#6F6F6F` |
| `--hairline` | `rgba(55,53,47,0.09)` | `rgba(255,255,255,0.094)` |
| `--hairline-strong` (control borders) | `rgba(55,53,47,0.16)` | `rgba(255,255,255,0.13)` |
| `--accent` (focus, switches on, links) | `#2383E2` | `#2383E2` |
| `--danger` (block actions) | `#E03E3E` | `#FF7369` |
| `--danger-surface` | `rgba(224,62,62,0.08)` | `rgba(255,115,105,0.12)` |

Tag tints (attribute chips; text / background):
- company: ink on `rgba(55,53,47,0.06)` (dark: `rgba(255,255,255,0.81)` on `rgba(255,255,255,0.07)`)
- keyword: `#448361` on `#EDF3EC` (dark: `#529E72` on `#243D30`)
- job: `#337EA9` on `#E7F3F8` (dark: `#5E9FD0` on `#143A4E`)
- promoted: `#CB912F` on `#FBF3DB` (dark: `#C19138` on `#564328`)
- frenchOnly (Language): `#9065B0` on `#F6F3F9` (dark: `#9D68D3` on `#3C2D49`)

## Type
System stack only: `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, "Helvetica Neue", sans-serif`.
Popup base 13px/1.4, weights 400 and 600 only (500 for controls is fine). Sentence case.
No uppercase labels, no letter-spaced eyebrows. Section titles: 12px, 600, `--ink-secondary`.

## Shape and depth
Radius: 6px controls and chips, 10px grouped containers and menus. No drop shadows except
one soft elevation for floating things (menu): `0 4px 16px rgba(15,15,15,0.10), 0 0 0 1px var(--hairline)`.
Borders are 1px hairlines. No gradients, no blur except the hidden-job veil.

## Controls
- Buttons: 28–30px tall, 6px radius. Primary = solid `--ink` on light (inverted on dark);
  secondary = transparent with `--hairline-strong` border; destructive = `--danger` text on
  `--danger-surface` hover. No orange anywhere.
- Checkbox settings render as Apple-style switches (30x18 track, accent when on) at the right
  end of a full-width row; rows are grouped in one 10px-radius container with hairline dividers
  (like macOS System Settings / Notion settings), not one card per row.
- Focus: 2px `--accent` ring with 2px offset (`:focus-visible` only).
- Motion: only state changes (120–160ms ease-out); respect `prefers-reduced-motion`.

## Constraints
- Vanilla CSS/HTML, no build step, no web fonts, no new dependencies.
- Keep every class, id, `name`, and data-attribute that the JS reads or writes; behaviour must not change.
- In-page styles must keep `!important` (they fight LinkedIn's CSS) and must not leak onto LinkedIn elements.
