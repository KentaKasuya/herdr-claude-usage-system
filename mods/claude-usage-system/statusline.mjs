#!/usr/bin/env node
// Claude Code statusLine relay for the claude-usage-system Herdr mod.
//
// 1) Writes the `rate_limits` part of the statusLine JSON to
//    ~/.claude/claude-usage-system/usage.json, which the mod reads.
//    With --source agy (Antigravity CLI's statusLine) it reads the `quota` part instead
//    and writes agy.json: { updatedAt, windows: { <bucket>: { usedPct, resetsAt } }, quota }.
// 2) If you already had a statusLine command, pass it after --then and it keeps working:
//      node statusline.mjs --then "<your previous command>"
//    It gets the same input, and its output becomes the status line.
//
// It never touches credentials and never fails the Claude Code session.
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

const DIR = join(homedir(), ".claude", "claude-usage-system");
const argv = process.argv.slice(2);
const SOURCE = argv.includes("--source") ? argv[argv.indexOf("--source") + 1] : "claude";
const FILE = join(DIR, SOURCE === "agy" ? "agy.json" : "usage.json");

// resets_at as epoch seconds (number in s or ms, or an ISO string).
function toSec(v) {
  if (typeof v === "number" && isFinite(v)) return v > 1e12 ? Math.floor(v / 1000) : Math.floor(v);
  if (typeof v === "string") {
    const n = Number(v);
    if (v.trim() !== "" && isFinite(n)) return toSec(n);
    const t = Date.parse(v);
    if (!isNaN(t)) return Math.floor(t / 1000);
  }
  return null;
}

// Several sessions write here, and an idle one keeps sending old numbers.
// Per window, keep the one with the later reset; for the same window, the higher usage.
function pick(old, cur) {
  if (!old) return cur;
  if (!cur) return old;
  if (cur.resetsAt == null || old.resetsAt == null) return cur;
  if (cur.resetsAt > old.resetsAt + 60) return cur;
  if (cur.resetsAt < old.resetsAt - 60) return old;
  return cur.usedPct >= old.usedPct ? cur : old;
}

// agy's quota: { <bucket>: { remaining_fraction, reset_time } } → rate_limits-like entries.
function fromAgy(q) {
  if (!q || typeof q !== "object") return null;
  const out = {};
  for (const [k, v] of Object.entries(q)) {
    const rf = v?.remaining_fraction;
    if (typeof rf !== "number") continue;
    out[k] = { used_percentage: (1 - rf) * 100, resets_at: v.reset_time ?? v.resets_at ?? v.reset_at ?? null };
  }
  return Object.keys(out).length ? out : null;
}

function record(raw) {
  const rl = SOURCE === "agy" ? fromAgy(raw?.quota) : raw?.rate_limits;
  if (!rl || typeof rl !== "object") return;
  const now = Math.floor(Date.now() / 1000);
  let prev = {};
  try { prev = JSON.parse(readFileSync(FILE, "utf8")); } catch { }
  const windows = { ...(prev.windows ?? {}) };
  for (const [key, w] of Object.entries(rl)) {
    const used = typeof w?.used_percentage === "number" ? Math.round(w.used_percentage * 10) / 10 : null;
    if (typeof used !== "number" || !(used >= 0 && used <= 100)) continue;
    const cur = { usedPct: used, resetsAt: toSec(w?.resets_at), seenAt: now };
    const chosen = pick(windows[key], cur);
    windows[key] = chosen === cur ? cur : { ...chosen, seenAt: now };
  }
  mkdirSync(DIR, { recursive: true });
  const tmp = join(DIR, `.usage.${process.pid}.tmp`);
  try {
    writeFileSync(tmp, JSON.stringify(SOURCE === "agy" ? { updatedAt: now, windows, quota: raw.quota } : { updatedAt: now, windows }, null, 1));
    renameSync(tmp, FILE);
  } catch {
    try { unlinkSync(tmp); } catch { } // another session was writing at the same moment
  }
}

function nextCommand(argv) {
  const i = argv.indexOf("--then");
  return i >= 0 && argv[i + 1] ? argv[i + 1] : null;
}

const chunks = [];
process.stdin.on("data", (c) => chunks.push(c));
process.stdin.on("end", () => {
  const input = Buffer.concat(chunks);
  try { record(JSON.parse(input.toString("utf8"))); } catch { }
  const next = nextCommand(argv);
  if (!next) return;
  try {
    const r = spawnSync(next, { input, shell: true, encoding: "buffer", timeout: 10000, windowsHide: true });
    if (r.stdout) process.stdout.write(r.stdout);
  } catch { }
});
