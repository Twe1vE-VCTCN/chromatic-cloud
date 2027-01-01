# Chromatic Cloud Design System

Desktop design tokens for the two surfaces this project owns: the **Win32 launcher**
(`launcher/ChromaticCloud.c`, GDI) and the **in-client plugin panel**
(`dist/ChromaticCloud/plugins/cc-core`, HTML/CSS inside NetEase Cloud Music's CEF view).

The palette is taken from the project logo (`assets/icon.png`): an iridescent glass cloud on
white. The logo's five pastel hues become the only colours in the product; everything else is
near-black ground, hairline structure and bone-white ink.

## 1. Idea

Night ground, pearl action, lamp-coloured state.

- **Ground** is near-black with a trace of blue, never pure black.
- **Structure** is drawn with hairlines and rounded wells, not with cards inside cards.
- **One pearl capsule** per surface is the only opaque object and the only primary action.
- **Colour means state or identity, never decoration**: a lamp hue belongs to one row
  (a plugin), to one status, or to one log level. Nothing is tinted "because it looks nice".

## 2. Colour

### Ground and ink

| Token | Value | Use |
| --- | --- | --- |
| `--cc-ground` | `#080A0D` | window / panel base |
| `--cc-surface` | `#0F1217` | grouped areas, log pane |
| `--cc-well` | `#151A21` | text fields, segmented well |
| `--cc-hairline` | `rgba(255,255,255,0.09)` | row separators, pane borders |
| `--cc-hairline-strong` | `rgba(255,255,255,0.16)` | field borders, control borders |
| `--cc-ink` | `#F3F5F8` | titles, values |
| `--cc-ink-2` | `rgba(243,245,248,0.64)` | descriptions, labels |
| `--cc-ink-3` | `rgba(243,245,248,0.42)` | meta, hints, disabled |

### Accent (user-selectable)

`--cc-accent` defaults to sky `#9CC9F2` and is the only colour a user can change (theme-tweak).
It is used for focus rings, slider thumbs and checked boxes - never as a panel or row fill.

### Pearl (the single accent)

| Token | Value | Use |
| --- | --- | --- |
| `--cc-pearl` | `#F3F5F8` | primary capsule fill, selected indicator |
| `--cc-pearl-press` | `#D8DCE4` | primary pressed |
| `--cc-on-pearl` | `#0A0C10` | label on pearl |

### Lamps (from the logo)

| Lamp | Light | Use |
| --- | --- | --- |
| rose | `#F5A9B8` | error log level, destructive hover |
| amber | `#F7D27A` | warning, "stopped" status |
| sky | `#9CC9F2` | information, focus ring, "ready" status |
| mint | `#A8E0C0` | success, "watching" status |
| lilac | `#C3B8F0` | links, source URLs |

A lamp is assigned to a plugin row by hashing its slug, so the same plugin always keeps the
same colour. A lamp is never used as a large fill; only as a dot, a short bar, a glyph or text.

Contrast: ink on ground 17:1; ink-2 on ground 8.6:1; ink-3 on ground 4.6:1; on-pearl on pearl
16:1; every lamp light on ground is above 9:1.

## 3. Type

| Role | Size | Weight | Use |
| --- | --- | --- | --- |
| Title | 22px | 600 | launcher title |
| Panel title | 17px | 600 | product name in the in-client panel |
| Section | 13px | 600 | group headings |
| Row title | 15px | 600 | plugin name, field value |
| Body | 13px | 400 | descriptions |
| Meta | 12px | 400 | author, version, hints |
| Mono | 12px | 400 | paths, versions, log lines, PID |

Families: UI `"Segoe UI Variable Text", "Segoe UI", "Microsoft YaHei UI"`; mono
`"Cascadia Mono", Consolas`. One family per role; weight and size carry hierarchy. No italics,
no uppercase kickers, no letter-spaced eyebrows.

## 4. Shape and spacing

| Token | Value |
| --- | --- |
| Panel radius | 18px |
| Group radius | 14px |
| Control radius | 10px |
| Pill radius | 999px |
| Outer margin | 24px (launcher) / 16px (panel) |
| Row height | 44px minimum, 56px with description |
| Control height | 36px |
| Primary capsule | 44px |
| Section gap | 20px |

Radii are deliberately unequal: a panel is not a control is not a pill.

## 5. Components

- **Primary capsule**: pearl fill, on-pearl label, 44px, one per surface.
- **Ghost control**: transparent with `--cc-hairline-strong` border; hover lifts the fill to
  white 8 %.
- **Field**: `--cc-well` fill, 1px strong hairline, sky focus ring at 2px.
- **Segmented tabs**: one `--cc-well` pill; selected item is a pearl-outlined inner pill, never
  a filled colour.
- **Row**: flat, hairline separated, lamp dot 8px at the leading edge. Never a card inside a card.
- **Status pill**: dot + label, lamp coloured, no fill.
- **Slider**: 4px track in `--cc-well`, pearl fill, 16px pearl thumb.
- **Log pane**: `--cc-surface`, mono, level shown by lamp colour on the line itself.

## 6. Motion

150 ms ease-out for hover and press; 200 ms for panel open. No bounce, no scale on rows.

## 7. Never

- Never tint a whole panel or row with a lamp colour.
- Never nest a card inside a card.
- Never use a blue-to-purple gradient, a coloured icon tile per row, or an emoji as an icon.
- Never use more than one pearl capsule on a surface.
- Never put text smaller than 12px on a filled surface.
- Never use CSS `zoom` to enlarge the in-client panel: stretch its width/height like a Win32 window so content reflows at a constant type scale.

## 8. Compatibility

The in-client panel runs inside NetEase Cloud Music's CEF (Chromium 72 line). CSS there must
avoid features newer than that: no flex `gap` (use margins), no `inset`, no `:has()` / `:is()`,
no `clamp()` / `min()` / `max()`, no `accent-color`, no `aspect-ratio`. Always write
`-webkit-backdrop-filter` next to `backdrop-filter`.

## Project overrides

- The launcher is a native Win32 window, so glass is not available there: the launcher uses the
  same tokens with solid surfaces, and the panel uses them with a blurred ground.
- The round cloud badge that covers the stock NetEase logo is a logo plate, not a control; it
  keeps the white disc from `plugins/cc-core/logo.png` and takes no lamp colour.
