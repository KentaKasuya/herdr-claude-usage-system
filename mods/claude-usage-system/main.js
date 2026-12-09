// Claude Usage + System: a sidebar block with Claude Code's usage limits (5-hour and
// weekly windows, with the time left until each resets) and this machine's CPU and memory.
//
// Data:
// - Claude limits come from usage.json, written by statusline.mjs (Claude Code's statusLine).
//   Time left is computed from the reset time, so it keeps counting down between reads.
// - CPU and memory come from sys.json, written by sysmon.mjs, which this mod starts.
// Both files live in ~/.claude/claude-usage-system/.
//
// Layout: a block in a column. Its id defaults to "claude-usage-system"; a different id can be
// passed as props.block. The mod measures its content and resizes that block to fit it.
//
// Language: follows the machine's language; anything not in STRINGS falls back to English.
// The command palette ("Claude Usage + System: Language → …") picks one by hand, kept in
// localStorage "lang". To add a language, add an entry to STRINGS and a line to mod.json's palette.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { home, appHome, readTextFile, run, theme, checking, exec, nextCommand, settings } from "herdr";

const MOD = "claude-usage-system";
const READ_MS = 15000;          // re-read usage.json (statusLine updates about every 60 s)
const TICK_MS = 30000;          // redraw the countdown
const STALE_SEC = 2 * 3600;     // older than this: Claude Code isn't running, so dim the Claude rows
const ORDER = ["five_hour", "seven_day"];
const SYS_READ_MS = 3000;       // re-read sys.json
const SYS_STALE_SEC = 20;       // older than this: hide the CPU and memory rows
const SYS_RUN_TIMEOUT = 10 * 60 * 1000; // exec's upper limit; sysmon.mjs exits before it
const GB = 1024 ** 3;
const PAD_Y = 7;                // top and bottom padding of the block
const BORDER = 1;               // the layout block's border width, inside its size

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

function label(L, key) {
  return L.labels[key] ?? key.replace(/_/g, " ");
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

function ago(L, sec) {
  if (sec < 90) return L.now;
  if (sec < 3600) return L.ago(L.dur(0, 0, Math.round(sec / 60)));
  if (sec < 86400) return L.ago(L.dur(0, Math.round(sec / 3600), 0));
  return L.ago(L.dur(Math.round(sec / 86400), 0, 0));
}

function zoom() {
  try { const z = Number(settings()?.zoom); return z > 0 ? z : 1; } catch { return 1; }
}

const clamp = (p) => Math.max(0, Math.min(100, p));

export default class ClaudeUsageSystem extends View {
  init(props, cx) {
    this.block = props?.block ?? MOD;
    this.data = null;
    this.sys = null;
    this.width = 268;
    this.height = -1;
    const dir = `${home()}/.claude/claude-usage-system`;
    this.usagePath = `${dir}/usage.json`;
    this.sysPath = `${dir}/sys.json`;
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
    cx.spawn(async (cx) => {
      const v = await this.readJson(this.usagePath);
      if (v !== undefined) this.data = v;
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

  windows(now) {
    const w = this.data?.windows ?? {};
    const keys = [...ORDER.filter((k) => w[k]), ...Object.keys(w).filter((k) => !ORDER.includes(k)).sort()];
    return keys.map((key) => {
      const x = w[key];
      const reset = typeof x.resetsAt === "number" ? x.resetsAt : null;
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
    const px = Math.ceil(contentHeight / zoom()) + 2 * (PAD_Y + BORDER);
    if (Math.abs(px - this.height) < 1) return;
    this.height = px;
    if (!checking()) run("layout.resize", { id: this.block, px });
  }

  render() {
    const t = theme();
    const now = Math.floor(Date.now() / 1000);
    const L = STRINGS[this.lang()];
    const list = this.windows(now);
    const sys = this.sysRows(L, now);
    const age = this.data?.updatedAt ? now - this.data.updatedAt : null;
    const stale = age == null || age > STALE_SEC;
    const tone = (p) => (p >= 90 ? t.ansi1 : p >= 70 ? t.ansi3 : t.ansi2);
    const narrow = this.width < 160;

    const root = v_flex().id(MOD).size_full().min_h(0).bg(t.chrome).text_color(t.foreground)
      .px(11).py(PAD_Y).overflow_hidden()
      .on_size_change((size, cx) => { this.width = size.width / zoom(); cx.notify(); });
    // Everything goes in `body`, which keeps its natural height; its size sets the block's.
    const body = v_flex().id(`${MOD}-body`).w_full().flex_none().gap(4)
      .on_size_change((size) => this.fit(size.height));
    // Only the Claude rows dim when stale; CPU and memory are always current.
    const claude = v_flex().gap(4).when(stale, (el) => el.opacity(0.55));

    const bar = (r) => div().w_full().h(5).rounded(3).bg(t.border)
      .child(div().h_full().rounded(3).bg(tone(r.used)).w(`${r.used}%`));
    const row = (r, name, note) => v_flex().id(`cus-${r.key}`).gap(3)
      .child(h_flex().gap(6).items_center().text_size(11)
        .child(div().flex_none().font_semibold().text_color(t.muted).child(name))
        .child(div().flex_none().font_semibold().text_color(tone(r.used)).child(`${Math.round(r.used)}%`))
        .child(div().flex_1())
        .child(div().flex_none().truncate().text_color(t.dim).child(note)))
      .child(bar(r));
    const withSys = (el) => !sys.length ? el : el
      .child(div().w_full().h(1).my(2).bg(t.border))
      .children(sys.map((r) => row(r, r.name, r.note)));

    if (narrow) {
      const nums = (rows) => rows.map((r) =>
        div().text_size(11).font_semibold().text_color(tone(r.used)).child(`${Math.round(r.used)}`));
      return root.child(body.items_center()
        .child(claude.items_center().children(list.length ? nums(list) : [div().text_size(11).text_color(t.dim).child("—")]))
        .children(nums(sys)));
    }

    if (!list.length) {
      return root.child(withSys(body.child(claude.child(div().text_size(11).text_color(t.dim).child(L.empty)))));
    }

    const note = (r) => r.reset == null ? "" : r.passed ? L.reset : `${left(L, r.reset - now)} · ${at(L, r.reset, now)}`;
    return root.child(withSys(body.child(claude
      .children(list.map((r) => row(r, label(L, r.key), note(r))))
      .child(div().text_size(10).text_color(t.dim).child(age == null ? "" : L.updated(ago(L, age)))))));
  }
}
