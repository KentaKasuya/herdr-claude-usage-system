// Samples this machine's CPU and memory every few seconds and writes
// ~/.claude/claude-usage-system/sys.json for the claude-usage-system Herdr mod.
// Every CODEX_STEP_MS it also reads Codex's latest rate limits from its session logs
// (~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl) into codex.json, in usage.json's shape.
//
// The mod starts it with `exec`, which allows at most 10 minutes, so it runs for
// RUN_MS and exits; the mod then starts it again. A lock file (holding the PID)
// keeps a second copy from running.
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const DIR = path.join(os.homedir(), ".claude", "claude-usage-system");
const OUT = path.join(DIR, "sys.json");
const LOCK = path.join(DIR, "sysmon.lock");
const STEP_MS = 3000;
const CODEX_STEP_MS = 30000;
const CODEX_OUT = path.join(DIR, "codex.json");
const CODEX_SESSIONS = path.join(process.env.CODEX_HOME || path.join(os.homedir(), ".codex"), "sessions");
const TAIL_BYTES = 1024 * 1024;
const RUN_MS = 9 * 60 * 1000;

fs.mkdirSync(DIR, { recursive: true });

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

try {
  const pid = Number(fs.readFileSync(LOCK, "utf8"));
  if (pid && pid !== process.pid && alive(pid)) process.exit(0);
} catch { /* no lock */ }
fs.writeFileSync(LOCK, String(process.pid));
process.on("exit", () => {
  try { if (Number(fs.readFileSync(LOCK, "utf8")) === process.pid) fs.unlinkSync(LOCK); } catch { }
});
for (const s of ["SIGINT", "SIGTERM", "SIGBREAK"]) process.on(s, () => process.exit(0));

function cpuTimes() {
  let idle = 0, total = 0;
  for (const c of os.cpus()) {
    const t = c.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.idle + t.irq;
  }
  return { idle, total };
}

// Memory in use, in bytes.
// macOS: os.freemem() leaves out cache the system can reclaim, so it reads far too high.
// Use vm_stat and the formula behind Activity Monitor's "Memory Used" (app memory + wired
// + compressed): active + inactive + speculative + wired + compressed - purgeable - file-backed.
// Elsewhere (and if vm_stat fails): total - free, which on Windows and Linux already
// counts reclaimable cache as free.
function parseVmStat(text) {
  const size = Number(/page size of (\d+) bytes/.exec(text)?.[1]);
  if (!size) return null;
  const get = (name) => {
    const m = new RegExp(`^${name}:\\s+(\\d+)`, "m").exec(text);
    return m ? Number(m[1]) : null;
  };
  const f = {
    active: get("Pages active"),
    inactive: get("Pages inactive"),
    speculative: get("Pages speculative"),
    wired: get("Pages wired down"),
    compressed: get("Pages occupied by compressor"),
    purgeable: get("Pages purgeable"),
    fileBacked: get("File-backed pages"),
  };
  if (Object.values(f).some((v) => v == null)) return null;
  const pages = f.active + f.inactive + f.speculative + f.wired + f.compressed - f.purgeable - f.fileBacked;
  return pages > 0 ? pages * size : null;
}

function memUsed(total) {
  if (process.platform === "darwin") {
    try {
      const used = parseVmStat(execFileSync("vm_stat", { encoding: "utf8", timeout: 2000 }));
      if (used != null) return Math.min(used, total);
    } catch { /* fall back below */ }
  }
  return total - os.freemem();
}

// The machine's language (e.g. "ja-JP"), for when the mod can't tell.
let LOCALE = null;
try { LOCALE = Intl.DateTimeFormat().resolvedOptions().locale; } catch { }

// Newest-first subfolders (YYYY, MM, DD are zero-padded, so names sort by date).
function subdirs(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory())
      .map((e) => e.name).sort().reverse().map((n) => path.join(dir, n));
  } catch { return []; }
}

// The rollout files of the two newest days, newest first (a session can run past midnight).
function recentRollouts() {
  const days = [];
  for (const y of subdirs(CODEX_SESSIONS)) {
    for (const m of subdirs(y)) {
      for (const d of subdirs(m)) { days.push(d); if (days.length >= 2) break; }
      if (days.length >= 2) break;
    }
    if (days.length >= 2) break;
  }
  const files = [];
  for (const d of days) {
    try {
      for (const n of fs.readdirSync(d)) {
        if (!n.endsWith(".jsonl")) continue;
        const f = path.join(d, n);
        files.push({ f, t: fs.statSync(f).mtimeMs });
      }
    } catch { }
  }
  return files.sort((a, b) => b.t - a.t).slice(0, 4).map((x) => x.f);
}

// The last rate_limits event in a file: { ms (epoch ms), rl }.
function lastRateLimits(file) {
  let fd;
  try {
    fd = fs.openSync(file, "r");
    const size = fs.fstatSync(fd).size;
    const len = Math.min(size, TAIL_BYTES);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    const lines = buf.toString("utf8").split("\n");
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!lines[i].includes('"rate_limits"')) continue;
      let e; try { e = JSON.parse(lines[i]); } catch { continue; }
      const rl = e?.payload?.rate_limits ?? e?.rate_limits;
      if (!rl || (rl.limit_id && rl.limit_id !== "codex")) continue;
      if (!rl.primary && !rl.secondary) continue;
      // Milliseconds: two sessions can report within the same second.
      const ms = Date.parse(e.timestamp);
      return { ms: isFinite(ms) ? ms : fs.fstatSync(fd).mtimeMs, rl };
    }
  } catch { } finally { if (fd != null) try { fs.closeSync(fd); } catch { } }
  return null;
}

function codexWindowKey(minutes) {
  if (minutes === 300) return "five_hour";
  if (minutes === 10080) return "seven_day";
  return `${minutes}m`;
}

let codexLast = "";
function sampleCodex() {
  let best = null;
  for (const f of recentRollouts()) {
    const r = lastRateLimits(f);
    if (r && (!best || r.ms > best.ms)) best = r;
  }
  if (!best) return;
  const at = Math.floor(best.ms / 1000);
  const windows = {};
  for (const w of [best.rl.primary, best.rl.secondary]) {
    if (!w || typeof w.used_percent !== "number" || typeof w.window_minutes !== "number") continue;
    const resetsAt = typeof w.resets_at === "number" ? w.resets_at
      : typeof w.resets_in_seconds === "number" ? at + w.resets_in_seconds : null;
    windows[codexWindowKey(w.window_minutes)] = { usedPct: w.used_percent, resetsAt };
  }
  const text = JSON.stringify({ updatedAt: at, windows, plan: best.rl.plan_type ?? null });
  if (text === codexLast) return;
  const tmp = CODEX_OUT + ".tmp";
  try {
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, CODEX_OUT);
    codexLast = text;
  } catch { try { fs.unlinkSync(tmp); } catch { } }
}

let prev = cpuTimes();
const end = Date.now() + RUN_MS;

function sample() {
  const cur = cpuTimes();
  const dt = cur.total - prev.total;
  const cpu = dt > 0 ? (1 - (cur.idle - prev.idle) / dt) * 100 : 0;
  prev = cur;
  const total = os.totalmem();
  const data = {
    updatedAt: Math.floor(Date.now() / 1000),
    cpuPct: Math.round(cpu * 10) / 10,
    memUsed: memUsed(total),
    memTotal: total,
    locale: LOCALE,
  };
  const tmp = OUT + ".tmp";
  try {
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, OUT);
  } catch { /* collided with the reader; next round */ }
  if (Date.now() >= end) process.exit(0);
}

setInterval(sample, STEP_MS);
sampleCodex();
setInterval(sampleCodex, CODEX_STEP_MS);
