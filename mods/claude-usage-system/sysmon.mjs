// Samples this machine's CPU and memory every few seconds and writes
// ~/.claude/claude-usage-system/sys.json for the claude-usage-system Herdr mod.
//
// The mod starts it with `exec`, which allows at most 10 minutes, so it runs for
// RUN_MS and exits; the mod then starts it again. A lock file (holding the PID)
// keeps a second copy from running.
import os from "node:os";
import fs from "node:fs";
import path from "node:path";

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
  const free = os.freemem();
  const data = {
    updatedAt: Math.floor(Date.now() / 1000),
    cpuPct: Math.round(cpu * 10) / 10,
    memUsed: total - free,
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
