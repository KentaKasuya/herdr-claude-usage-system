# Claude Usage + System for Herdr

A Herdr mod that puts your Claude plan usage and your machine's CPU and memory in one small sidebar block.

![Claude Usage + System](preview.png)

- **Claude limits:** the 5-hour and weekly windows, each with a bar, the time left and when it resets.
- **This machine:** CPU and memory use (with GB used / total), updated every 3 seconds.
- **15 languages:** English, Simplified Chinese, Traditional Chinese, Korean, Spanish, Portuguese, French, German, Italian, Russian, Polish, Turkish, Vietnamese, Indonesian and Hindi. It follows your system language and falls back to English; pick another with the command palette (`Claude Usage + System: Language → …`).

## Requirements

- [Herdr](https://herdr.dev)
- [Node.js](https://nodejs.org) on your PATH
- Claude Code on a plan with usage limits (Pro or Max)

## Install

The easy way: ask the Claude Code agent inside Herdr to add the mod from this repository. `RECIPE.md` tells it how.

By hand:

1. Copy `mods/claude-usage-system/` to `~/.config/herdr-app/mods/`.
2. Add the block to a sidebar column of your layout (`~/.config/herdr-app/layouts/<name>.json`):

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

4. Run `herdr-app check ~/.config/herdr-app/mods/claude-usage-system`.

The Claude rows appear after your next Claude Code reply; CPU and memory within a few seconds.

## How it works

- `statusline.mjs` receives Claude Code's status line data and saves the usage limits to `~/.claude/claude-usage-system/usage.json`.
- `sysmon.mjs` is started by the mod and writes CPU and memory to `~/.claude/claude-usage-system/sys.json` every 3 seconds. It restarts itself every 9 minutes because Herdr limits a mod's programs to 10 minutes.
- Nothing is sent over the network, and no credentials are read.

## Adding a language

Add an entry to `STRINGS` in `main.js` and a line to `palette` in `mod.json`. Corrections to the existing translations are welcome.

## License

MIT
