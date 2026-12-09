// Samples this machine's CPU and memory every few seconds and writes
// ~/.claude/claude-usage-system/sys.json for the claude-usage-system Herdr mod.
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
