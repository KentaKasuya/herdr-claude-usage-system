# Usage Glance: Agents + System for Herdr

Your coding agents' usage limits (Claude Code, Codex and Antigravity CLI) and your machine's CPU and memory, side by side in one tiny Herdr sidebar block. No network, no dependencies.

![Usage Glance: Agents + System](preview.png)

- **Agent limits:** one heading per agent, with its icon, then a row per limit window (5-hour and 7-day): the percentage used, a bar, the time left and when it resets.
  - **Claude:** from Claude Code's status line.
  - **Codex:** from Codex's own session logs (`~/.codex/sessions`); nothing to set up. If you set `CODEX_HOME` for Codex, Herdr needs the same setting in its environment.
  - **Antigravity:** from the Antigravity CLI (`agy`) status line. Gemini's limits show always; the third-party model limits appear once you use them.
- **Hide an agent:** the chevron at the right of a heading hides or shows that agent's bars. The heading stays, and the choice is remembered. (Sidebar only: the bottom-bar mode below shows every agent.)
- **This machine:** CPU and memory use (with GB used / total), updated every 3 seconds.
- **Hover** a heading to see when its numbers were last updated, or a row to see the full reset time.
- **15 languages:** English, Simplified Chinese, Traditional Chinese, Korean, Spanish, Portuguese, French, German, Italian, Russian, Polish, Turkish, Vietnamese, Indonesian and Hindi. It follows your system language and falls back to English; pick another with the command palette (`Usage Glance: Language → …`).

An agent you don't use simply doesn't show up. Numbers older than 2 hours are dimmed: that agent hasn't run lately, so they may be out of date.

## Requirements

- [Herdr](https://herdr.dev)
- [Node.js](https://nodejs.org) on your PATH
- At least one of: Claude Code on a plan with usage limits (Pro or Max), Codex signed in with a ChatGPT plan, the Antigravity CLI

## Install

The easy way: ask the Claude Code agent inside Herdr to add the mod from this repository. `RECIPE.md` tells it how.

The mod was called Claude Usage + System at first. Its folder, block id, commands and data folder keep that name (`claude-usage-system`), so existing setups keep working.

By hand:

1. Copy `mods/claude-usage-system/` to `~/.config/herdr-app/mods/`.
2. Add the block to a sidebar column of your own layout (`~/.config/herdr-app/layouts/<name>.json`).
   Herdr's own layouts (`main` and the others it ships) are replaced on every start, and an edit to one is moved aside to `<name>-edited`. Clone one first and edit the clone:

   ```sh
   herdr-app do layout.clone '{"name":"main","as":"my-layout"}'
   ```

   Then add this block to the sidebar column, for example just above `sidebar-footer`:

   ```json
   { "id": "claude-usage-system", "type": "block",
     "content": { "mod": "claude-usage-system" },
     "size": { "px": 88 }, "border": { "width": 1, "color": "border" } }
   ```

3. Point Claude Code's status line at the relay, in `~/.claude/settings.json`:

   ```json
   "statusLine": { "type": "command",
     "command": "node ~/.config/herdr-app/mods/claude-usage-system/statusline.mjs",
     "refreshInterval": 60 }
   ```

   Already have a status line? Keep it by passing it after `--then`:

   ```
   node ~/.config/herdr-app/mods/claude-usage-system/statusline.mjs --then "<your previous command>"
   ```

4. For Antigravity, do the same in `~/.gemini/antigravity-cli/settings.json`, with `--source agy`:

   ```json
   "statusLine": { "type": "command",
     "command": "node ~/.config/herdr-app/mods/claude-usage-system/statusline.mjs --source agy --then \"<your previous command>\"" }
   ```

   Leave out `--then "…"` if you had no status line there.

5. Run `herdr-app check ~/.config/herdr-app/mods/claude-usage-system`.

CPU and memory show within a few seconds, and Codex within about a minute if you have used it. Claude and Antigravity show after their next reply.

## How it works

- `statusline.mjs` receives a status line's data and saves the usage limits: Claude Code's to `~/.claude/claude-usage-system/usage.json`, and with `--source agy` the Antigravity CLI's to `agy.json` in the same folder.
- `sysmon.mjs` is started by the mod and writes CPU and memory to `sys.json` every 3 seconds. Every 30 seconds it also reads Codex's latest limits from the newest session logs into `codex.json`. It restarts itself every 9 minutes because Herdr limits a mod's programs to 10 minutes.
- Nothing is sent over the network, and no credentials are read.

## Options

Set them as `"props"` in the block's `content`:

- `"block": "<id>"`: the block's id, if it isn't `claude-usage-system`. The mod resizes that block to fit its rows.
- `"horizontal": true`: one row of meters for a full-width bar instead of the sidebar layout. It only changes how the block draws: put the block in a full-width spot yourself, e.g. turn the layout's root into a `column` holding the old root `row` and then this block. Groups move to a second line when the window is too narrow. The chevrons don't show in this mode.
- `"border": <px>`: the block's border width, so the mod sizes the block right (default 1, or 0 with `horizontal`). It doesn't draw the border; match it to the block's `"border"` in the layout.

## Adding a language

Add an entry to `STRINGS` in `main.js` and a line to `palette` in `mod.json`. Corrections to the existing translations are welcome.

## License

MIT
