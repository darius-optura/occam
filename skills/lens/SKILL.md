---
name: lens
description: Show a live chart, UI prototype, dashboard, layout or diagram in a Rex side pane with terminal-browser. Use when asked to "show me", "draw", "chart this", "mock up", "prototype", or when a visual explains the result better than a table. Use text for pseudocode, call trees, file trees and diffs.
argument-hint: "[--setup | what to show]"
---

# Lens

Show the point of the current topic in the smallest view that makes it clear.
Put each view next to the short text it supports. Keep only the calls, files,
props, states and boundaries that answer the current question.

Run in the main session only. A subagent writes text: nobody sees its chat.

## Pick the view

| The point is | View |
|---|---|
| logic or an algorithm | pseudocode, fenced text |
| runtime control flow | call tree, fenced text |
| UI structure | component tree, fenced `tsx` |
| file responsibility or a refactor | shallow file tree, fenced text |
| what changes in a shape that exists | `diff` fence of the tree, call tree or pseudocode |
| a copyable target shape | the whole block, fenced |
| numbers, a trend, a comparison | picture: `"spec"` with a chart |
| a UI, a dashboard, a card, a form | picture: `"spec"` |
| flow, sequence, state machine, entities | picture: `"mermaid"` |
| a view the catalog cannot show | picture: `"html"` |

Text views stay text: a picture adds nothing to them.

```text
on(save)
  if content is unchanged
    return cached result
  write new content
```

```diff
 submitForm
   createSession
+    expandSkillMention
     launchAgent
```

## Show a view in Rex

Both Codex and Claude Code use `terminal-browser` through the same Node.js
launcher. The first view opens to the right of the chat and keeps focus on
the chat. Later views open in new tabs in the same Lens pane.

If Rex or terminal-browser is unavailable, give the result as text and
name the missing tool. Do not open a different browser or change settings.

1. Find `rex.mjs` beside **this SKILL.md**. Set `SKILL_DIR` to that directory.
   Use the full Rex session ID and chat block ID for `SESSION` and `BLOCK`.
   When the host names its pane, use it: Claude Code in Rex gets
   `REX_BLOCK` at session start, and `rex whoami --json` gives its session.
   When the host does not name its pane, do not trust an inherited
   `REX_BLOCK`. Find the session with `rex ls --json`, list panes with
   `rex block ls -s SESSION --json`, and ask the user which pane is the chat.

   **Warning:** never run `rex capture` to find the chat. It prints the full
   scrollback of the pane, and the scrollback can hold secrets.
2. Run the launcher with access to Rex and terminal-browser. Send JSON on
   stdin. For `--setup`, run this example:

   ```sh
   node "$SKILL_DIR/rex.mjs" "$SESSION" "$BLOCK" <<'LENS'
   {"kind":"html","source":"<h2>Lens</h2><button onclick=\"this.textContent='Ready'\">Test interaction</button>","alt":"Test the live Lens panel."}
   LENS
   ```

3. Read the returned JSON. Check `errors` and inspect the full-page screenshot
   at `png`. If the view is blank, cramped or wrong, fix the source and retry.
   Keep the live tab open. The screenshot is for your check only.

| Field | Value |
|---|---|
| `kind` | `"spec"`, `"mermaid"`, or `"html"` |
| `source` | the spec object, the Mermaid source, or the HTML body |
| `alt` | one sentence up to 200 characters for the tab title |
| `tokens` | optional CSS design tokens, no `<` |

The page fills the pane width and scrolls. Use responsive layouts, real
labels and real data. For an interactive view, use `"html"` with a slider,
a filterable table, a diagram with steps or a prototype with state. Include
the data in the source.

### Product look

Before the first prototype in a session, find the repo's tokens: the global
CSS with the `:root` and `.dark` variable blocks (shadcn names: `--background`,
`--primary`, `--radius`, `--chart-1` … `--chart-5`), an `@theme` block, and a
font `@import` from Google Fonts. Pass them as `tokens`. No tokens in the repo:
omit the field, and the page uses stock shadcn. The page uses the macOS light or dark mode at the time it opens.

### `"spec"` — json-render

A flat tree. Every element names its children by key.

```json
{
  "root": "page",
  "elements": {
    "page": { "type": "Stack", "props": { "direction": "vertical", "gap": "md", "align": "stretch" }, "children": ["kpis", "card"] },
    "kpis": { "type": "Grid", "props": { "columns": 2, "gap": "md" }, "children": ["k1", "k2"] },
    "k1": { "type": "Card", "props": { "title": "p95 latency", "description": "eu-west" }, "children": ["k1v"] },
    "k1v": { "type": "Heading", "props": { "text": "120 ms", "level": "h2" }, "children": [] },
    "k2": { "type": "Card", "props": { "title": "Error rate", "description": "last 24 h" }, "children": ["k2v"] },
    "k2v": { "type": "Heading", "props": { "text": "0.4 %", "level": "h2" }, "children": [] },
    "card": { "type": "Card", "props": { "title": "Latency by region", "description": "ms" }, "children": ["chart"] },
    "chart": { "type": "BarChart", "props": { "x": "region", "series": [{ "key": "p50" }, { "key": "p95" }],
      "data": [{ "region": "eu", "p50": 60, "p95": 120 }, { "region": "us", "p50": 45, "p95": 90 }] }, "children": [] }
  }
}
```

A vertical `Stack` aligns its children to the start. Set `"align": "stretch"`
when the children must fill the width.

Components (shadcn): `Card` (title, description, maxWidth), `Stack`
(direction, gap, align, justify), `Grid` (columns 1–6, gap), `Separator`,
`Tabs`, `Accordion`, `Collapsible`, `Heading` (text, level h1–h4), `Text`
(text, variant body|caption|muted|lead|code), `Badge` (text, variant),
`Alert` (title, message, type info|success|warning|error), `Table` (columns:
header strings, rows: arrays of cell strings, caption), `Progress` (value,
max, label), `Avatar` (name), `Image` (alt; placeholder only), `Skeleton`,
`Spinner`, `Button`, `Link`, `Input`, `Textarea`, `Select`, `Checkbox`,
`Radio`, `Switch`, `Slider`, `Toggle`, `ToggleGroup`, `ButtonGroup`,
`Pagination`, `Dialog`, `Drawer`, `Tooltip`, `Popover`, `DropdownMenu`,
`Carousel`. Every `className` takes Tailwind classes.

Charts (Recharts): `BarChart`, `LineChart`, `AreaChart`, `PieChart`. Props:
`data` (rows of string or number values), `x` (the category key), `series`
(`[{ "key", "label"? }]`, one at least; a pie uses the first), `height` (px,
default 280), `stacked` (bar and area). Colours come from `--chart-1` …
`--chart-5`.

### `"mermaid"`

Plain Mermaid source. The theme follows light or dark.

### `"html"`

A body fragment. Tailwind classes and the shadcn colour names work
(`bg-muted`, `text-muted-foreground`, `border`, `rounded-lg`). Inline
`<script>` runs. Use it only for a view the catalog cannot show: a custom
diagram, an annotated layout, a dense concept. Images must be `data:` URLs;
the page loads nothing else.
