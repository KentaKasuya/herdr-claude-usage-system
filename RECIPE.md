# Claude Usage + System

A small block in the sidebar that shows how much of each coding agent's plan you have used: Claude Code, Codex and Antigravity CLI, each under a heading with its icon and a row per limit window (5-hour, 7-day) with a bar and the time left until it resets. Below a thin divider: this machine's CPU and memory use. Text follows your system language (15 languages), and you can pick another from the command palette.

![Claude Usage + System](preview.png)

## What you see

A block in a sidebar column, full width, with the theme's `chrome` background, 11px side padding, 7px top and bottom padding and 12px text. From top to bottom, with 9px between groups:

- **One group per agent that has reported limits**, in this order: Claude, Codex, Antigravity. An agent with no data file is left out.
  - **Heading row:** the agent's 14px icon (Herdr's own `icons/claude.svg`, `icons/codex.svg`, `icons/antigravity.svg`, in full color), then its name in semibold (`Claude`, `Codex`, `Antigravity`). At the right edge, a 20px button with a 13px chevron (`mods/workspace-chrome/chevron-down.svg` when open, `chevron-right.svg` when closed), drawn in `dim`, with a `hover` background and `foreground` color on hover. Hovering the name shows `<Agent> · Updated 3m ago`.
  - **One row per limit window**, 5px below the heading and each other: 5-hour first, then 7-day, then others. Each row is a line of text and a 6px bar with 4px rounded ends under it:
    - left: the window in semibold `muted` (`5h`, `7d`; a prefixed bucket such as Antigravity's third-party one reads `3P 5h`);
    - next to it: the used percentage, semibold, colored by level;
    - right, in `dim` and truncated if needed: time left and the reset time, e.g. `2d 3h · Sun 7:00`. The reset time is just the time when it is today, the weekday and time within the week, and `12/17 18:20` when it falls on today's weekday a week out. After the reset passes: `Reset` and an empty bar.
    - the bar: `border` track, filled to the percentage in the level color.
    - hovering the row shows `<Agent> <window> · 2d 3h left · Sun 12/13 7:00`.
  - When the chevron is closed, the rows are hidden and only the heading shows.
- **Divider:** a 1px `border` line (only when the CPU and memory rows show).
- **CPU row** and **Memory row**, laid out like the limit rows but with the name in semibold `foreground`. The memory row's right side shows `13.4 / 15.7 GB`.

Level colors: under 70% `ansi2` (green), 70% to under 90% `ansi3` (yellow), 90% and over `ansi1` (red).

Before any agent has reported limits, the block shows `Shows up once you use Claude Code` in `dim` above the CPU and memory rows.

When the block is narrower than 160px, it shows each agent's icon with its rounded percentages stacked and centered under it (only the icon for a closed agent), then the CPU and memory percentages, each in its level color.

## How it behaves

- The block sets its own height to fit its content: it measures the content and runs `layout.resize`, so nothing clips whatever the font, zoom, language or number of rows.
- The countdown redraws every 30 s; the agents' files are re-read every 15 s; sys.json every 3 s.
- An agent whose file is more than 2 hours old (that agent hasn't run lately) dims to 55% opacity, heading and rows. The chevron doesn't dim. CPU and memory never dim.
- Antigravity's third-party buckets (`3p-5h`, `3p-weekly`) are hidden while unused (no reset time and 0%).
- If sys.json is more than 20 s old (the sampler isn't running, e.g. Node.js missing), the divider and the CPU and memory rows disappear.
- Chevrons: which agents are closed is kept in the mod's `localStorage` under `collapsed` (e.g. `{"codex":true}`) and survives restarts.
- Language: the machine's language if it is one of `en zh zh-TW ko es pt fr de it ru pl tr vi id hi` (Traditional Chinese for zh-TW, zh-HK, zh-MO and zh-Hant), otherwise English. Command palette entries `Claude Usage + System: Language → …` pick one (16 entries: Auto and the 15 languages); the choice is kept in `localStorage` under `lang` and survives restarts. `Auto (system)` clears it.
- Herdr hot-reloads the module into the running copy without calling `init` again, so the view checks its own state (`ensureState()`) before each read, render and resize, and moves state from an older version into the current shape.

## Built from

- `mods/claude-usage-system/`:
  - `main.js`: the view. `herdr` functions: `home`, `appHome`, `readTextFile`, `exec`, `run("layout.resize", {id, px})`, `theme`, `checking`, `nextCommand`, `settings` (zoom), `props` (the block's `content.props`; `init`'s argument doesn't carry them); `gpui-kit`'s `image` and `svg`; `cx.timer.every`, `cx.spawn`, `cx.sleep`; `localStorage`.
  - `mod.json`: `"place": "none"` and the 16 `palette` entries, each running `claude-usage-system.lang-<code>` (or `lang-auto`), delivered to the view through `nextCommand()`.
  - `statusline.mjs` (Node.js): a `statusLine` command. It reads the statusLine JSON on stdin and writes the limits to `~/.claude/claude-usage-system/` as `{ updatedAt, windows: { <key>: { usedPct, resetsAt, seenAt } } }`:
    - default (Claude Code): `rate_limits` (`used_percentage`, `resets_at`) into `usage.json`;
    - `--source agy` (Antigravity CLI): `quota` (`{ <bucket>: { remaining_fraction, reset_time } }`, buckets such as `gemini-5h`, `gemini-weekly`, `3p-5h`, `3p-weekly`) into `agy.json`, with used = (1 - remaining_fraction) × 100; the raw `quota` is kept alongside. An unused bucket reports a reset time of 1970, read as "no window running".

    Several sessions write to the same file and an idle one repeats old numbers, so per window it compares the stored entry with the new one: if either has no `resetsAt`, the new one wins; if the reset times differ by more than 60 s, the later one wins; otherwise (the same window) the higher `usedPct` wins. It writes a temp file and renames it; if the rename fails (two sessions at once on Windows), it deletes the temp file. `--then "<command>"` runs a previous statusLine command with the same input and prints its output, so an existing status line keeps working.
  - `sysmon.mjs` (Node.js): started by the view with `exec("node", [sysmon.mjs])`; on macOS, if `node` can't be started (nvm sets PATH in `.zshrc`), the next try goes through `$SHELL -ic`.
    - Every 3 s it writes `sys.json` as `{ updatedAt, cpuPct, memUsed, memTotal, locale }`. CPU is the busy share of `os.cpus()` times between samples. Memory on Windows and Linux is `os.totalmem() - os.freemem()`; on macOS it runs `vm_stat` and uses Activity Monitor's "Memory Used" formula (active + inactive + speculative + wired + compressed - purgeable - file-backed pages, times the page size), falling back to `totalmem - freemem` if that fails.
    - Every 30 s it reads Codex's limits: the last 1 MB of the 4 newest `rollout-*.jsonl` files in the 2 newest day folders of `$CODEX_HOME/sessions` (default `~/.codex/sessions/YYYY/MM/DD/`), finds the last event with `rate_limits` (`limit_id` `codex`), picks the newest by its timestamp in milliseconds, and writes `codex.json` in the same shape as `usage.json`. `primary` and `secondary` are keyed by `window_minutes`: 300 is `five_hour`, 10080 is `seven_day`. It writes only when something changed. Some plans report only the weekly window.
    - It exits after 9 minutes because `exec` allows at most 10; the view waits 5 s and starts it again. `sysmon.lock` (its PID) keeps a second copy from running.
- Layout: one block in a sidebar column of a layout of your own, e.g. between the agents list and the footer. Herdr's shipped layouts are replaced on every start (an edit is moved aside to `<name>-edited`), so clone one first: `herdr-app do layout.clone '{"name":"main","as":"my-layout"}'`.

  ```json
  { "id": "claude-usage-system", "type": "block",
    "content": { "mod": "claude-usage-system" },
    "size": { "px": 88 }, "border": { "width": 1, "color": "border" } }
  ```

  If the block's id is different, pass it as `"props": { "block": "<id>" }` so the mod can resize it. `"props": { "horizontal": true }` draws one row of meters (each agent's name and icon followed by its windows as `5h ▬ 1% 3h 14m`, then CPU and Mem) for a full-width bar along the bottom of the window, moving groups to more lines when it is too narrow; the prop only changes the drawing, so the block must sit somewhere full-width, e.g. a root `column` holding the old root `row` and then this block. The chevrons don't show in this mode, and closed agents show anyway. `"border": <px>` tells the mod the block's border width for sizing (default 1, or 0 with `horizontal`); it doesn't draw one, so match the layout block's `"border"`.
- Claude Code: in `~/.claude/settings.json`,

  ```json
  "statusLine": { "type": "command",
    "command": "node ~/.config/herdr-app/mods/claude-usage-system/statusline.mjs",
    "refreshInterval": 60 }
  ```

  With an existing statusLine command, keep it: `... statusline.mjs --then "<previous command>"`.
- Antigravity CLI: in `~/.gemini/antigravity-cli/settings.json`, `"statusLine": { "type": "command", "command": "node ~/.config/herdr-app/mods/claude-usage-system/statusline.mjs --source agy --then \"<previous command>\"" }` (without `--then` if there was none).
- Codex: nothing to set up. `sysmon.mjs` reads `CODEX_HOME` from Herdr's environment, so a custom Codex home set only in a shell isn't seen.
- No art of its own (the icons are Herdr's), no network access.

## Watch out

- It needs Node.js on the PATH that Herdr's `exec`, Claude Code and the Antigravity CLI see. Without it, no limits show and the CPU and memory rows never appear.
- Claude Code only sends `rate_limits` to the statusLine for plans that have them (Pro, Max). With an API key there is nothing to show.
- Antigravity's numbers only change while the CLI runs (its status line is what writes them); Codex's only after a Codex reply. Both stay readable in between, dimmed after 2 hours.
- Replacing the user's `statusLine` silently would remove their status line: chain the old command with `--then`.
- CPU is computed from `os.cpus()` and can differ by a few points from Task Manager, Activity Monitor or `top`.
- On macOS, `os.freemem()` leaves out reclaimable cache and reads far too high; that is why `sysmon.mjs` uses `vm_stat` there. Apple silicon has no separate GPU memory, so GPU use is already part of this number.
- A mod can't learn its own block id, hence the `block` prop. A wrong id means the block keeps its layout size and may clip rows.
- Fonts: Hindi, Chinese and Korean need a system font with those scripts; Herdr falls back to what the system has.
- Translations other than English were machine-made and not checked by native speakers. The chevron tooltips (`Hide Codex usage`) are English only.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/claude-usage-system` passes.
- After a Claude Code reply, `~/.claude/claude-usage-system/usage.json` exists and the block shows a Claude group with its windows, percentages and time left.
- With Codex used recently, `codex.json` appears within 30 s and a Codex group shows within about 45 s; after an Antigravity CLI reply, `agy.json` exists and an Antigravity group shows.
- Clicking a chevron hides that agent's rows and leaves its heading; after restarting Herdr it is still hidden.
- Within a few seconds of Herdr starting, `sys.json` updates every 3 s and the CPU and memory rows show; the memory numbers match the system's own monitor.
- The block's height fits its rows with nothing clipped.
- `Claude Usage + System: Language → Deutsch` in the command palette switches the text to German; `Auto (system)` switches back.
- With `--then "<previous command>"`, the previous status line still shows in Claude Code and in the Antigravity CLI.
