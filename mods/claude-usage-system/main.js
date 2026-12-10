// Claude Usage + System: a sidebar block with the usage limits of Claude Code, Codex and
// Antigravity CLI (5-hour and weekly windows, with the time left until each resets) and this
// machine's CPU and memory. Each agent's heading has a chevron that hides or shows its rows.
//
// Data:
// - Claude limits come from usage.json, written by statusline.mjs (Claude Code's statusLine).
//   Time left is computed from the reset time, so it keeps counting down between reads.
// - CPU and memory come from sys.json, written by sysmon.mjs, which this mod starts.
// Both files live in ~/.claude/claude-usage-system/.
//
// - Codex limits come from codex.json, which sysmon.mjs fills from Codex's session logs.
// - Antigravity CLI (agy) limits come from agy.json, written by statusline.mjs --source agy.
//
// Layout: a block in a column. Its id defaults to "claude-usage-system"; a different id can be
// passed as props.block. The mod measures its content and resizes that block to fit it.
// props.horizontal: true draws one row of meters (Claude, Codex, agy, CPU, memory) for a
// full-width bar; props.border is the block's border width (default 1, or 0 when horizontal).
//
// Language: follows the machine's language; anything not in STRINGS falls back to English.
// The command palette ("Claude Usage + System: Language → …") picks one by hand, kept in
// localStorage "lang". To add a language, add an entry to STRINGS and a line to mod.json's palette.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { home, appHome, readTextFile, run, theme, checking, exec, nextCommand, settings, props as layoutProps } from "herdr";

const MOD = "claude-usage-system";
const READ_MS = 15000;          // re-read usage.json, codex.json and agy.json
const TICK_MS = 30000;          // redraw the countdown
const STALE_SEC = 2 * 3600;     // older than this: that agent hasn't run lately, so dim its rows
const ORDER = ["five_hour", "seven_day"];
const SYS_READ_MS = 3000;       // re-read sys.json
const SYS_STALE_SEC = 20;       // older than this: hide the CPU and memory rows
const SYS_RUN_TIMEOUT = 10 * 60 * 1000; // exec's upper limit; sysmon.mjs exits before it
const GB = 1024 ** 3;
const PAD_Y = 7;                // top and bottom padding of the block
const BORDER = 1;               // the layout block's border width, inside its size
const SOURCES = ["claude", "codex", "agy"];
const FILES = { claude: "usage.json", codex: "codex.json", agy: "agy.json" };
const NAMES = { claude: "Claude", codex: "Codex", agy: "Antigravity" };
// Herdr's own program icons (full color), relative to its home folder.
const ICONS = { claude: "icons/claude.svg", codex: "icons/codex.svg", agy: "icons/antigravity.svg" };
const ICON = 14;
const PAD_BAR = 5;              // top and bottom padding of the horizontal bar
const METER_W = 50;             // bar width of one meter in the horizontal bar
const METER_H = 7;              // its height
const VTEXT = 12;               // text size in the sidebar (vertical) layout
const VBAR_H = 6;               // bar height there
const BAR_TEXT = 13;            // text size in the horizontal bar
const BAR_PAD_X = 12;           // its left and right padding
const BAR_GAP = 14;             // space between a group and the line between groups

// One entry per language. `units` are the suffixes for days, hours and minutes, joined by `sep`.
function lang(o) {
  return {
    labels: {
      five_hour: o.five,
      seven_day: o.week,
      seven_day_opus: `${o.week} Opus`,
      seven_day_sonnet: `${o.week} Sonnet`,
    },
    reset: o.reset,
    dur: (d, h, m) => {
      const parts = d ? [d + o.units[0], h ? h + o.units[1] : ""] : h ? [h + o.units[1], m ? m + o.units[2] : ""] : [m + o.units[2]];
      return parts.filter(Boolean).join(o.sep ?? " ");
    },
    left: o.left,
    ago: o.ago,
    day: (d, hm) => `${o.date(o.wd[d.getDay()], d.getMonth() + 1, d.getDate())} ${hm}`,
    wd: o.wd,
    now: o.now,
    updated: o.updated,
    empty: o.empty,
    memory: o.memory,
  };
}

const STRINGS = {
  en: lang({
    five: "5-hour", week: "Weekly", reset: "Reset", units: ["d", "h", "m"],
    left: (s) => `${s} left`, ago: (s) => `${s} ago`, now: "just now", updated: (s) => `Updated ${s}`,
    wd: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], date: (w, m, d) => `${w} ${m}/${d}`,
    empty: "Shows up once you use Claude Code", memory: "Memory",
  }),
  zh: lang({
    five: "5小时", week: "每周", reset: "已重置", units: ["天", "小时", "分钟"], sep: "",
    left: (s) => `剩余${s}`, ago: (s) => `${s}前`, now: "刚刚", updated: (s) => `更新于${s}`,
    wd: ["日", "一", "二", "三", "四", "五", "六"], date: (w, m, d) => `${m}/${d}(周${w})`,
    empty: "使用 Claude Code 后显示", memory: "内存",
  }),
  "zh-TW": lang({
    five: "5小時", week: "每週", reset: "已重設", units: ["天", "小時", "分鐘"], sep: "",
    left: (s) => `剩餘${s}`, ago: (s) => `${s}前`, now: "剛剛", updated: (s) => `更新於${s}`,
    wd: ["日", "一", "二", "三", "四", "五", "六"], date: (w, m, d) => `${m}/${d}(週${w})`,
    empty: "使用 Claude Code 後顯示", memory: "記憶體",
  }),
  ko: lang({
    five: "5시간", week: "주간", reset: "초기화됨", units: ["일", "시간", "분"],
    left: (s) => `${s} 남음`, ago: (s) => `${s} 전`, now: "방금", updated: (s) => `업데이트 ${s}`,
    wd: ["일", "월", "화", "수", "목", "금", "토"], date: (w, m, d) => `${m}/${d}(${w})`,
    empty: "Claude Code를 사용하면 표시됩니다", memory: "메모리",
  }),
  es: lang({
    five: "5 horas", week: "Semanal", reset: "Reiniciado", units: [" d", " h", " min"],
    left: (s) => `quedan ${s}`, ago: (s) => `hace ${s}`, now: "ahora mismo", updated: (s) => `Actualizado ${s}`,
    wd: ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"], date: (w, m, d) => `${w} ${d}/${m}`,
    empty: "Aparece cuando usas Claude Code", memory: "Memoria",
  }),
  pt: lang({
    five: "5 horas", week: "Semanal", reset: "Redefinido", units: [" d", " h", " min"],
    left: (s) => `faltam ${s}`, ago: (s) => `há ${s}`, now: "agora mesmo", updated: (s) => `Atualizado ${s}`,
    wd: ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"], date: (w, m, d) => `${w} ${d}/${m}`,
    empty: "Aparece quando você usa o Claude Code", memory: "Memória",
  }),
  fr: lang({
    five: "5 heures", week: "Hebdo", reset: "Réinitialisé", units: [" j", " h", " min"],
    left: (s) => `encore ${s}`, ago: (s) => `il y a ${s}`, now: "à l'instant", updated: (s) => `Mis à jour ${s}`,
    wd: ["dim", "lun", "mar", "mer", "jeu", "ven", "sam"], date: (w, m, d) => `${w} ${d}/${m}`,
    empty: "S'affiche dès que vous utilisez Claude Code", memory: "Mémoire",
  }),
  de: lang({
    five: "5 Std.", week: "Wöchentlich", reset: "Zurückgesetzt", units: [" T", " Std.", " Min."],
    left: (s) => `noch ${s}`, ago: (s) => `vor ${s}`, now: "gerade eben", updated: (s) => `Aktualisiert ${s}`,
    wd: ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"], date: (w, m, d) => `${w} ${d}.${m}.`,
    empty: "Erscheint, sobald du Claude Code nutzt", memory: "Speicher",
  }),
  it: lang({
    five: "5 ore", week: "Settimanale", reset: "Azzerato", units: [" g", " h", " min"],
    left: (s) => `mancano ${s}`, ago: (s) => `${s} fa`, now: "proprio ora", updated: (s) => `Aggiornato ${s}`,
    wd: ["dom", "lun", "mar", "mer", "gio", "ven", "sab"], date: (w, m, d) => `${w} ${d}/${m}`,
    empty: "Appare quando usi Claude Code", memory: "Memoria",
  }),
  ru: lang({
    five: "5 часов", week: "Неделя", reset: "Сброшено", units: [" д", " ч", " мин"],
    left: (s) => `осталось ${s}`, ago: (s) => `${s} назад`, now: "только что", updated: (s) => `Обновлено ${s}`,
    wd: ["вс", "пн", "вт", "ср", "чт", "пт", "сб"], date: (w, m, d) => `${w} ${d}.${m}`,
    empty: "Появится, когда вы начнёте использовать Claude Code", memory: "Память",
  }),
  pl: lang({
    five: "5 godzin", week: "Tygodniowo", reset: "Zresetowano", units: [" d", " godz.", " min"],
    left: (s) => `zostało ${s}`, ago: (s) => `${s} temu`, now: "przed chwilą", updated: (s) => `Zaktualizowano ${s}`,
    wd: ["nd", "pn", "wt", "śr", "cz", "pt", "sb"], date: (w, m, d) => `${w} ${d}.${m}`,
    empty: "Pojawi się, gdy użyjesz Claude Code", memory: "Pamięć",
  }),
  tr: lang({
    five: "5 saat", week: "Haftalık", reset: "Sıfırlandı", units: [" g", " sa", " dk"],
    left: (s) => `${s} kaldı`, ago: (s) => `${s} önce`, now: "az önce", updated: (s) => `Güncellendi: ${s}`,
    wd: ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"], date: (w, m, d) => `${d}.${m} ${w}`,
    empty: "Claude Code'u kullandığınızda görünür", memory: "Bellek",
  }),
  vi: lang({
    five: "5 giờ", week: "Hằng tuần", reset: "Đã đặt lại", units: [" ngày", " giờ", " phút"],
    left: (s) => `còn ${s}`, ago: (s) => `${s} trước`, now: "vừa xong", updated: (s) => `Cập nhật ${s}`,
    wd: ["CN", "T2", "T3", "T4", "T5", "T6", "T7"], date: (w, m, d) => `${w} ${d}/${m}`,
    empty: "Hiển thị khi bạn dùng Claude Code", memory: "Bộ nhớ",
  }),
  id: lang({
    five: "5 jam", week: "Mingguan", reset: "Direset", units: [" hr", " j", " mnt"],
    left: (s) => `sisa ${s}`, ago: (s) => `${s} lalu`, now: "baru saja", updated: (s) => `Diperbarui ${s}`,
    wd: ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"], date: (w, m, d) => `${w} ${d}/${m}`,
    empty: "Muncul setelah Anda memakai Claude Code", memory: "Memori",
  }),
  hi: lang({
    five: "5 घंटे", week: "साप्ताहिक", reset: "रीसेट हो गया", units: [" दिन", " घं", " मि"],
    left: (s) => `${s} बाकी`, ago: (s) => `${s} पहले`, now: "अभी-अभी", updated: (s) => `अपडेट ${s}`,
    wd: ["रवि", "सोम", "मंगल", "बुध", "गुरु", "शुक्र", "शनि"], date: (w, m, d) => `${w} ${d}/${m}`,
    empty: "Claude Code इस्तेमाल करने पर दिखेगा", memory: "मेमोरी",
  }),
};
const FALLBACK = "en";

// "de-DE" → "de"; Traditional Chinese (zh-TW, zh-HK, zh-MO, zh-Hant) → "zh-TW". Null if not in STRINGS.
function pickLang(tag) {
  const t = String(tag ?? "").toLowerCase().replace(/_/g, "-");
  if (!t) return null;
  if (t.startsWith("zh")) return /hant|-tw|-hk|-mo/.test(t) ? "zh-TW" : "zh";
  const base = t.split("-")[0];
  return STRINGS[base] ? base : null;
}

function osLang() {
  try {
    return pickLang(Intl.DateTimeFormat().resolvedOptions().locale);
  } catch {
    return null;
  }
}

function left(L, sec) {
  if (sec <= 0) return L.reset;
  const m = Math.ceil(sec / 60);
  if (m < 60) return L.left(L.dur(0, 0, m));
  const h = Math.floor(m / 60);
  if (h < 24) return L.left(L.dur(0, h, m % 60));
  return L.left(L.dur(Math.floor(h / 24), h % 24, 0));
}

function at(L, sec, now) {
  const d = new Date(sec * 1000);
  const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (d.toDateString() === new Date(now * 1000).toDateString()) return hm;
  return L.day(d, hm);
}

// Shorter than at(): "6:16" today, "Sun 7:00" within the week, else "12/17 18:20".
function atShort(L, sec, now) {
  const d = new Date(sec * 1000);
  const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (d.toDateString() === new Date(now * 1000).toDateString()) return hm;
  // A weekday alone would read as today when it is a week out: give the date then.
  const sameWeekday = d.getDay() === new Date(now * 1000).getDay();
  return sec - now < 7 * 86400 && !sameWeekday ? `${L.wd[d.getDay()]} ${hm}` : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

function ago(L, sec) {
  if (sec < 90) return L.now;
  if (sec < 3600) return L.ago(L.dur(0, 0, Math.round(sec / 60)));
  if (sec < 86400) return L.ago(L.dur(0, Math.round(sec / 3600), 0));
  return L.ago(L.dur(Math.round(sec / 86400), 0, 0));
}

// Time left without the "left" word, for the horizontal bar: "2h 10m", "3d 4h".
function span(L, sec) {
  if (sec <= 0) return L.reset;
  const m = Math.ceil(sec / 60);
  if (m < 60) return L.dur(0, 0, m);
  const h = Math.floor(m / 60);
  if (h < 24) return L.dur(0, h, m % 60);
  return L.dur(Math.floor(h / 24), h % 24, 0);
}

// Window key → short label and sort order: five_hour / gemini-5h → "5h", seven_day /
// gemini-weekly → "7d", seven_day_opus → "Opus 7d", 3p-5h → "3P 5h". Unprefixed ones first.
function short(key) {
  const k = key.toLowerCase();
  const win = /5h|five/.test(k) ? "5h" : /week|7d|seven/.test(k) ? "7d" : null;
  if (!win) return { label: key.replace(/_/g, " "), order: `2${k}` };
  const rest = k.replace(/five_hour|seven_day|weekly|5h|7d/, "").replace(/^[-_]+|[-_]+$/g, "");
  const prefix = rest === "" || rest === "gemini" ? "" : rest === "3p" ? "3P" : rest[0].toUpperCase() + rest.slice(1);
  return { label: prefix ? `${prefix} ${win}` : win, order: `${prefix ? 1 : 0}${prefix}${win === "5h" ? 0 : 1}` };
}

function zoom() {
  try { const z = Number(settings()?.zoom); return z > 0 ? z : 1; } catch { return 1; }
}

const clamp = (p) => Math.max(0, Math.min(100, p));

export default class ClaudeUsageSystem extends View {
  init(_props, cx) {
    // The layout block's content.props arrive through herdr's props(), not init's argument.
    let props = null;
    try { props = layoutProps(); } catch { }
    this.block = props?.block ?? MOD;
    this.horizontal = !!props?.horizontal;
    this.border = typeof props?.border === "number" ? props.border : this.horizontal ? 0 : BORDER;
    this.data = null;
    this.sys = null;
    this.width = this.horizontal ? 0 : 268;
    this.height = -1;
    this.ensureState();
    this.monitor = `${appHome()}/mods/${MOD}/sysmon.mjs`;
    try { this.langSetting = localStorage.getItem("lang") ?? "auto"; } catch { this.langSetting = "auto"; }
    if (checking()) return;
    this.listen(cx);
    cx.timer.every(READ_MS, (cx) => this.loadUsage(cx));
    cx.timer.every(TICK_MS, (cx) => cx.notify());
    cx.timer.every(SYS_READ_MS, (cx) => this.loadSys(cx));
    this.loadUsage(cx);
    this.startMonitor(cx);
  }

  // Herdr hot-reloads this module into the running instance without calling init again, so
  // an instance from an older version can lack these fields or hold an older data shape.
  ensureState() {
    if (this.horizontal == null) this.horizontal = false;
    if (typeof this.border !== "number") this.border = this.horizontal ? 0 : BORDER;
    if (!this.data || !("claude" in this.data)) {
      // Older versions kept Claude's usage.json itself in this.data.
      const old = this.data?.windows ? this.data : null;
      this.data = { claude: old, codex: null, agy: null };
    }
    this.groupW ??= {};             // horizontal bar: each group's measured width
    if (!this.collapsed) {          // providers whose bars are hidden (sidebar layout), kept across restarts
      try { this.collapsed = JSON.parse(localStorage.getItem("collapsed") ?? "{}") ?? {}; } catch { this.collapsed = {}; }
    }
    if (!this.paths) {
      const dir = `${home()}/.claude/claude-usage-system`;
      this.paths = Object.fromEntries(SOURCES.map((s) => [s, `${dir}/${FILES[s]}`]));
      this.sysPath = `${dir}/sys.json`;
    }
  }

  toggleCollapsed(src, cx) {
    this.collapsed[src] = !this.collapsed[src];
    if (!this.collapsed[src]) delete this.collapsed[src];
    try { localStorage.setItem("collapsed", JSON.stringify(this.collapsed)); } catch { }
    cx.notify();
  }

  // Picked by hand > the machine's language (from Intl here, else the locale sysmon.mjs reports) > English.
  lang() {
    if (this.langSetting !== "auto" && STRINGS[this.langSetting]) return this.langSetting;
    return osLang() ?? pickLang(this.sys?.locale) ?? FALLBACK;
  }

  // Palette commands (mod.json): lang-auto, lang-<code>, lang-next.
  listen(cx) {
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        let next = null;
        if (c === "lang-auto") next = "auto";
        else if (c === "lang-next") {
          const codes = Object.keys(STRINGS);
          next = codes[(codes.indexOf(this.lang()) + 1) % codes.length];
        } else if (c.startsWith("lang-") && STRINGS[c.slice(5)]) next = c.slice(5);
        if (next == null) continue;
        this.langSetting = next;
        try {
          if (next === "auto") localStorage.removeItem("lang");
          else localStorage.setItem("lang", next);
        } catch { }
        cx.notify();
      }
    });
  }

  // sysmon.mjs exits after about 9 minutes (exec allows 10), so start it again each time.
  // It refuses to run twice, so an extra start is harmless.
  // If "node" can't be started (macOS apps don't see a PATH that nvm sets in .zshrc), the next
  // try goes through the user's shell in interactive mode, which reads it; a failure flips back.
  startMonitor(cx) {
    cx.spawn(async (cx) => {
      let viaShell = false;
      for (;;) {
        try {
          if (viaShell) {
            // 127: the shell started but found no node, so go back to trying it directly.
            const r = await exec("/bin/sh", ["-c", 'exec "${SHELL:-/bin/sh}" -ic "exec node \\"\\$0\\"" "$1"', "sh", this.monitor],
              { timeout: SYS_RUN_TIMEOUT });
            if (r?.code === 127) viaShell = false;
          } else {
            await exec("node", [this.monitor], { timeout: SYS_RUN_TIMEOUT });
          }
        } catch {
          viaShell = !viaShell;
        }
        await cx.sleep(5000);
      }
    });
  }

  async readJson(path) {
    try {
      const text = await readTextFile(path);
      return text ? JSON.parse(text) : null;
    } catch {
      return undefined; // mid-write or unreadable: keep the previous value
    }
  }

  loadUsage(cx) {
    this.ensureState();
    cx.spawn(async (cx) => {
      for (const s of SOURCES) {
        const v = await this.readJson(this.paths[s]);
        if (v !== undefined) this.data[s] = v;
      }
      cx.notify();
    });
  }

  loadSys(cx) {
    cx.spawn(async (cx) => {
      const v = await this.readJson(this.sysPath);
      if (v !== undefined) this.sys = v;
      cx.notify();
    });
  }

  windows(src, now) {
    const w = this.data[src]?.windows ?? {};
    const keys = [...ORDER.filter((k) => w[k]), ...Object.keys(w).filter((k) => !ORDER.includes(k)).sort()];
    return keys.map((key) => {
      const x = w[key];
      // agy reports an untouched bucket with a reset time of 1970: no window running.
      const reset = typeof x.resetsAt === "number" && x.resetsAt > 0 ? x.resetsAt : null;
      const passed = reset != null && reset <= now;
      return { key, used: passed ? 0 : clamp(x.usedPct), reset, passed };
    });
  }

  sysRows(L, now) {
    const s = this.sys;
    if (!s || typeof s.updatedAt !== "number" || now - s.updatedAt > SYS_STALE_SEC) return [];
    const mem = s.memTotal > 0 ? (s.memUsed / s.memTotal) * 100 : 0;
    return [
      { key: "cpu", name: "CPU", used: clamp(s.cpuPct), note: "" },
      { key: "mem", name: L.memory, used: clamp(mem),
        note: `${(s.memUsed / GB).toFixed(1)} / ${(s.memTotal / GB).toFixed(1)} GB` },
    ];
  }

  // Fit the block to the content's measured height plus the vertical padding, so rows never
  // clip whatever the font, zoom or language. The content doesn't stretch, so this can't loop.
  // on_size_change reports window px, while layout sizes are scaled by the zoom: divide by it.
  fit(contentHeight) {
    this.ensureState();
    const px = Math.ceil(contentHeight / zoom()) + 2 * ((this.horizontal ? PAD_BAR : PAD_Y) + this.border);
    if (Math.abs(px - this.height) < 1) return;
    this.height = px;
    if (!checking()) run("layout.resize", { id: this.block, px });
  }

  // One row: [Claude 5h ▬ 12% 2h 10m  7d ▬ 30% 3d 4h] | [Codex …] | [agy …] | [CPU … Memory …].
  // When the window is too narrow, groups move to more lines and fit() grows the block.
  // The lines are packed here from each group's measured width: flex_wrap draws the extra
  // line, but the measured height doesn't include it, so fit() would clip it.
  renderBar(t, L, now, tone, sys) {
    const root = v_flex().id(MOD).size_full().min_h(0).bg(t.chrome).text_color(t.foreground)
      .px(BAR_PAD_X).py(PAD_BAR).overflow_hidden()
      .on_size_change((size, cx) => { this.width = size.width / zoom(); cx.notify(); });
    const body = v_flex().id(`${MOD}-body`).w_full().flex_none().gap(4).text_size(BAR_TEXT)
      .on_size_change((size) => this.fit(size.height));
    // Remember each group's natural width (layout px); a change redraws with new lines.
    const measured = (id, el) => el.on_size_change((size, cx) => {
      const w = size.width / zoom();
      if (Math.abs((this.groupW[id] ?? -1) - w) < 1) return;
      this.groupW[id] = w;
      cx.notify();
    });
    const meter = (id, name, used, note, tip) => {
      const el = h_flex().id(id).flex_none().gap(6).items_center()
        .child(div().flex_none().text_color(t.muted).child(name))
        .child(div().flex_none().w(METER_W).h(METER_H).rounded(4).bg(t.border)
          .child(div().h_full().rounded(4).bg(tone(used)).w(`${used}%`)))
        .child(div().flex_none().font_semibold().text_color(tone(used)).child(`${Math.round(used)}%`))
        .when(!!note, (el) => el.child(div().flex_none().text_color(t.dim).child(note)));
      return tip ? el.tooltip(tip) : el;
    };
    const groups = [];
    const ids = [];
    for (const src of SOURCES) {
      const { rows, age, stale } = this.sourceRows(src, now);
      if (!rows.length) continue;
      ids.push(src);
      groups.push(measured(src, h_flex().id(`cus-bar-${src}`).flex_none().gap(10).items_center()
        .when(stale, (el) => el.opacity(0.55))
        .child(h_flex().id(`cus-bar-${src}-name`).flex_none().gap(6).items_center()
          .child(image(ICONS[src]).size(ICON).flex_none())
          .child(div().font_semibold().child(NAMES[src]))
          .tooltip(age == null ? NAMES[src] : `${NAMES[src]} · ${L.updated(ago(L, age))}`))
        .children(rows.map((r) => meter(`cus-bar-${src}-${r.key}`, r.label, r.used,
          r.reset == null ? "" : r.passed ? L.reset : span(L, r.reset - now),
          r.reset == null ? "" : `${NAMES[src]} ${r.label} · ${L.reset} ${at(L, r.reset, now)}`)))));
    }
    if (sys.length) {
      ids.push("sys");
      groups.push(measured("sys", h_flex().id("cus-bar-sys").flex_none().gap(10).items_center()
        // Short memory text so the bar stays on one line: "Mem … 30/126G" (full figures on hover).
        .children(sys.map((r) => r.key !== "mem" ? meter(`cus-bar-${r.key}`, r.name, r.used, r.note, "")
          : meter(`cus-bar-mem`, "Mem", r.used,
            `${Math.round(this.sys.memUsed / GB)}/${Math.round(this.sys.memTotal / GB)}G`, `${r.name} ${r.note}`)))));
    }
    if (!groups.length) return root.child(body.child(div().text_color(t.dim).child(L.empty)));
    // Greedy packing; before the first measurement everything sits on one line.
    const avail = this.width > 0 ? this.width - 2 * BAR_PAD_X : Infinity;
    const lines = [[]];
    let used = 0;
    groups.forEach((g, i) => {
      const w = this.groupW[ids[i]] ?? 0;
      const add = used ? 2 * BAR_GAP + 1 + w : w;
      if (used && used + add > avail) { lines.push([]); used = w; } else used += add;
      lines[lines.length - 1].push(g);
    });
    return root.child(body.children(lines.map((line, n) => h_flex().id(`${MOD}-line-${n}`).flex_none()
      .items_center().gap(BAR_GAP)
      .children(line.flatMap((g, i) => (i ? [div().flex_none().w(1).h(14).bg(t.border), g] : [g]))))));
  }

  render() {
    this.ensureState();
    const t = theme();
    const now = Math.floor(Date.now() / 1000);
    const L = STRINGS[this.lang()];
    const sys = this.sysRows(L, now);
    const tone = (p) => (p >= 90 ? t.ansi1 : p >= 70 ? t.ansi3 : t.ansi2);
    if (this.horizontal) return this.renderBar(t, L, now, tone, sys);
    const narrow = this.width < 160;

    const root = v_flex().id(MOD).size_full().min_h(0).bg(t.chrome).text_color(t.foreground)
      .px(11).py(PAD_Y).overflow_hidden()
      .on_size_change((size, cx) => { this.width = size.width / zoom(); cx.notify(); });
    // Everything goes in `body`, which keeps its natural height; its size sets the block's.
    const body = v_flex().id(`${MOD}-body`).w_full().flex_none().gap(9).text_size(VTEXT)
      .on_size_change((size) => this.fit(size.height));
    const groups = SOURCES.map((src) => ({ src, ...this.sourceRows(src, now) })).filter((g) => g.rows.length);

    if (narrow) {
      const num = (r) => div().font_semibold().text_color(tone(r.used)).child(`${Math.round(r.used)}`);
      return root.child(body.gap(4).items_center()
        .children(groups.map((g) => v_flex().items_center().gap(4).when(g.stale, (el) => el.opacity(0.55))
          .child(image(ICONS[g.src]).size(ICON).flex_none())
          // A provider collapsed in the wide sidebar shows only its icon here too.
          .children(this.collapsed[g.src] ? [] : g.rows.map(num))))
        .children(sys.map(num)));
    }

    // One heading per source, then a row per window:
    // "5h  61%            2d 4h · Sun 7:00" and a bar the width of the sidebar.
    const row = (id, name, used, note, tip, muted) => {
      const el = v_flex().id(id).gap(3)
        .child(h_flex().gap(6).items_center()
          .child(div().flex_none().font_semibold().when(muted, (el) => el.text_color(t.muted)).child(name))
          .child(div().flex_none().font_semibold().text_color(tone(used)).child(`${Math.round(used)}%`))
          .child(div().flex_1())
          .child(div().min_w(0).truncate().text_color(t.dim).child(note)))
        .child(div().w_full().h(VBAR_H).rounded(4).bg(t.border)
          .child(div().h_full().rounded(4).bg(tone(used)).w(`${used}%`)));
      return tip ? el.tooltip(tip) : el;
    };
    // The heading's right edge has a button that hides or shows that provider's bars.
    const toggle = (src, open) => h_flex().id(`cus-v-${src}-toggle`).size(20).flex_none().items_center()
      .justify_center().rounded(5).text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .cursor_pointer().tooltip(open ? `Hide ${NAMES[src]} usage` : `Show ${NAMES[src]} usage`)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => this.toggleCollapsed(src, cx))
      .child(svg(`mods/workspace-chrome/${open ? "chevron-down" : "chevron-right"}.svg`).size(13).flex_none());
    const items = groups.map((g) => v_flex().id(`cus-v-${g.src}`).gap(5)
      .child(h_flex().gap(6).items_center()
        .child(h_flex().id(`cus-v-${g.src}-name`).flex_1().min_w(0).gap(6).items_center()
          .when(g.stale, (el) => el.opacity(0.55))
          .child(image(ICONS[g.src]).size(ICON).flex_none())
          .child(div().font_semibold().child(NAMES[g.src]))
          .tooltip(g.age == null ? NAMES[g.src] : `${NAMES[g.src]} · ${L.updated(ago(L, g.age))}`))
        .child(toggle(g.src, !this.collapsed[g.src])))
      .when(!this.collapsed[g.src], (el) => el.child(v_flex().gap(5).when(g.stale, (el) => el.opacity(0.55))
      .children(g.rows.map((r) => row(`cus-v-${g.src}-${r.key}`, r.label, r.used,
        r.reset == null ? "" : r.passed ? L.reset : `${span(L, r.reset - now)} · ${atShort(L, r.reset, now)}`,
        r.reset == null ? "" : `${NAMES[g.src]} ${r.label} · ${left(L, r.reset - now)} · ${at(L, r.reset, now)}`, true))))));
    if (!items.length) items.push(div().text_color(t.dim).child(L.empty));
    if (sys.length) {
      items.push(div().w_full().h(1).bg(t.border));
      items.push(...sys.map((r) => row(`cus-v-${r.key}`, r.name, r.used, r.note, "", false)));
    }
    return root.child(body.children(items));
  }

  // One source's limit rows for display: short labels, sorted, plus how old the data is.
  sourceRows(src, now) {
    const rows = this.windows(src, now)
      // agy lists third-party (Claude/GPT) buckets even when they were never used.
      .filter((r) => !(src === "agy" && r.key.startsWith("3p") && r.reset == null && r.used === 0))
      .map((r) => ({ ...r, ...short(r.key) }))
      .sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0));
    const updated = this.data[src]?.updatedAt;
    const age = typeof updated === "number" ? now - updated : null;
    return { rows, age, stale: age == null || age > STALE_SEC };
  }
}
