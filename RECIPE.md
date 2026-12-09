# Claude Usage + System

A small block in the sidebar that shows how much of your Claude plan you have used (the 5-hour window and the weekly window, each with a bar and the time left until it resets), and below a thin divider, this machine's CPU and memory use. Text follows your system language (15 languages), and you can pick another from the command palette.

![Claude Usage + System](preview.png)

## What you see

A block in a sidebar column, full width, with the theme's `chrome` background, 11px side padding and 7px top and bottom padding. From top to bottom:

- **One row per Claude limit window**, 5-hour first, then weekly, then any other window Claude Code reports (sorted by key). Each row is a line of 11px text and a 5px bar with 3px rounded ends under it:
  - left: the window name in semibold `muted` (`5-hour`, `Weekly`);
  - next to it: the used percentage, semibold, colored by level;
  - right: in `dim`, time left and the reset time, e.g. `2h 5m left · 16:59`; the reset time shows the weekday and date when it is not today (`Sat 12/12 16:59`); after the reset time passes, `Reset` and an empty bar.
  - the bar: `border` track, filled to the percentage in the level color.
- **Updated line**, 10px `dim`: `Updated 3m ago` (when usage.json was last written).
- **Divider**: a 1px `border` line with 2px vertical margin (only when the CPU and memory rows show).
- **CPU row** and **Memory row**, laid out like the Claude rows. The memory row's right side shows `13.4 / 15.7 GB`.

Level colors: under 70% `ansi2` (green), 70% to under 90% `ansi3` (yellow), 90% and over `ansi1` (red).

Before Claude Code has ever reported limits, the Claude part shows `Shows up once you use Claude Code` in 11px `dim`.

When the block is narrower than 160px, it shows only the rounded percentages stacked and centered, each in its level color.

## How it behaves

- The block sets its own height to fit: `18 + rows × 27 + 16` px for the Claude part, plus `9 + 2 × 27` px when the CPU and memory rows show, plus its 1px border. The measured height is in window pixels, while layout sizes are scaled by Herdr's zoom, so it is divided by `settings().zoom` first; otherwise the block comes out short at any zoom below 1 and clips the last row.
- The countdown redraws every 30 s; usage.json is re-read every 15 s; sys.json every 3 s.
- If usage.json is more than 2 hours old (no Claude Code session running), the Claude rows dim to 55% opacity. CPU and memory never dim.
- If sys.json is more than 20 s old (the sampler isn't running, e.g. Node.js missing), the divider and the CPU and memory rows disappear.
- Language: the machine's language if it is one of `en zh zh-TW ko es pt fr de it ru pl tr vi id hi` (Traditional Chinese for zh-TW, zh-HK, zh-MO and zh-Hant), otherwise English. Command palette entries `Claude Usage + System: Language → …` pick one (16 entries: Auto and the 15 languages); the choice is kept in the mod's `localStorage` under `lang` and survives restarts. `Auto (system)` clears it.
- No clicks, hovers or keys of its own.

## Built from

- `mods/claude-usage-system/`:
  - `main.js`: the view. `herdr` functions: `home`, `appHome`, `readTextFile`, `exec`, `run("layout.resize", {id, px})`, `theme`, `checking`, `nextCommand`, `settings` (for `zoom`); `cx.timer.every`, `cx.spawn`, `cx.sleep`; `localStorage`.
  - `mod.json`: `"place": "none"` and the 16 `palette` entries, each running `claude-usage-system.lang-<code>` (or `lang-auto`), delivered to the view through `nextCommand()`.
  - `statusline.mjs` (Node.js): Claude Code's `statusLine` command. It reads the statusLine JSON on stdin and writes its `rate_limits` (`used_percentage`, `resets_at`) to `~/.claude/claude-usage-system/usage.json` as `{ updatedAt, windows: { <key>: { usedPct, resetsAt, seenAt } } }`. Several sessions write to the same file and an idle one repeats old numbers, so per window it keeps the later `resetsAt`, and for the same window the higher `usedPct`. `--then "<command>"` runs a previous statusLine command with the same input and prints its output, so an existing status line keeps working.
  - `sysmon.mjs` (Node.js): started by the view with `exec("node", [sysmon.mjs])`. If `node` can't be started (a macOS app doesn't see a PATH that nvm sets in `.zshrc`), the next try runs it through the user's shell in interactive mode: `/bin/sh -c 'exec "${SHELL:-/bin/sh}" -ic "exec node \"\$0\"" "$1"' sh <sysmon.mjs>`; a failed start, or exit code 127 from that shell, switches back. Every 3 s it writes `~/.claude/claude-usage-system/sys.json` as `{ updatedAt, cpuPct, memUsed, memTotal, locale }`. CPU is the busy share of `os.cpus()` times between samples. Memory on Windows and Linux is `os.totalmem() - os.freemem()`; on macOS it runs `vm_stat` and uses Activity Monitor's "Memory Used" formula (active + inactive + speculative + wired + compressed - purgeable - file-backed pages, times the page size), falling back to `totalmem - freemem` if that fails. It exits after 9 minutes because `exec` allows at most 10; the view waits 5 s and starts it again. `sysmon.lock` (its PID) keeps a second copy from running.
- Layout: one block in a sidebar column, e.g. between the agents list and the footer:

  ```json
  { "id": "claude-usage-system", "type": "block",
    "content": { "mod": "claude-usage-system" },
    "size": { "px": 88 }, "border": { "width": 1, "color": "border" } }
  ```

  If the block's id is different, pass it as `"props": { "block": "<id>" }` so the mod can resize it.
- Claude Code: in `~/.claude/settings.json`,

  ```json
  "statusLine": { "type": "command",
    "command": "node ~/.config/herdr-app/mods/claude-usage-system/statusline.mjs",
    "refreshInterval": 60 }
  ```

  With an existing statusLine command, keep it: `... statusline.mjs --then "<previous command>"`.
- No art, no network access.

## Watch out

- It needs Node.js on the PATH that Herdr's `exec` and Claude Code see, or, for the sampler, on the PATH the user's interactive shell sets up (nvm in `.zshrc` is enough). Without it, the Claude part stays at "Shows up once you use Claude Code" and the CPU and memory rows never appear.
- Claude Code only sends `rate_limits` to the statusLine for plans that have them (Pro, Max). With an API key there is nothing to show.
- Replacing the user's `statusLine` silently would remove their status line: chain the old command with `--then`.
- CPU is computed from `os.cpus()` and can differ by a few points from Task Manager, Activity Monitor or `top`.
- On macOS, `os.freemem()` leaves out reclaimable cache and reads far too high; that is why `sysmon.mjs` uses `vm_stat` there. Apple silicon has no separate GPU memory, so GPU use is already part of this number.
- A mod can't learn its own block id, hence the `block` prop. A wrong id means the block keeps its layout size and may clip rows.
- Fonts: Hindi, Chinese and Korean need a system font with those scripts; Herdr falls back to what the system has.
- Translations other than English were machine-made and not checked by native speakers.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/claude-usage-system` passes.
- After a Claude Code reply, `~/.claude/claude-usage-system/usage.json` exists and the block shows the 5-hour and weekly rows with percentages and time left.
- Within a few seconds of Herdr starting, `~/.claude/claude-usage-system/sys.json` updates every 3 s and the CPU and memory rows show; the memory numbers match the system's own monitor.
- The block's height fits its rows with nothing clipped.
- `Claude Usage + System: Language → Deutsch` in the command palette switches the text to German; `Auto (system)` switches back.
- With `--then "<previous command>"`, the previous status line still shows in Claude Code.
