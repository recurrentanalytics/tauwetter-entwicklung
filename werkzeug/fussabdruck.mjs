// Fußabdruck der Entwicklung: zählt die Token aus den lokalen Claude-Code-Transkripten
// und schreibt nur Tagessummen je Modell nach daten/fussabdruck.json.
// Keine Inhalte, keine Pfade, keine Ordner- oder Benutzernamen in der Ausgabe.
//
// Aufruf: node werkzeug/fussabdruck.mjs [--aus daten/fussabdruck.json]
// Methode: Notiz FUSSABDRUCK_METHODE.md der Leitung (Stand 01.12.2026).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const ausIdx = args.indexOf("--aus");
const AUS = ausIdx >= 0 ? args[ausIdx + 1] : path.join(path.dirname(new URL(import.meta.url).pathname), "..", "daten", "fussabdruck.json");
const WURZEL = path.join(os.homedir(), ".claude", "projects");
const PASST = /hockey|tauwetter|godot/i;
// Commits für die Schätzung der Zeit vor dem ersten Transkript (Cloud-Sitzung ohne Messdaten):
// Spiel-Repo als eigener Spiegel (fasst die Arbeitskopien nicht an), Godot-Repos nur lesend (nur Zeitstempel, privat bleibt privat).
const SPIEGEL = path.join(os.homedir(), "Library", "Caches", "tauwetter-fussabdruck", "hockey.git");
const GODOT = ["tauwetter-godot-playground", "tauwetter-godot"].map(n => path.join(os.homedir(), n));

// Annahmen (Spanne und beste Schätzung), siehe Methode
const ANNAHMEN = {
  gewichte: { ausgabe: 1, cache_schreiben: 0.25, eingabe: 0.2, cache_lesen: 0.02 },
  modellfaktor: { opus: 1, fable: 2, sonnet: 0.5, haiku: 0.025 },
  mwh_je_token: [0.5, 1.5, 3],
  wasser_rz_l_je_kwh: [0.2, 1, 1.8],
  wasser_strom_l_je_kwh: [1, 2.5, 4],
  co2_kg_je_kwh: [0.1, 0.35, 0.4],
};

const familie = m => (String(m).match(/opus|fable|sonnet|haiku/i) || [""])[0].toLowerCase();
const tagBerlin = ts => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date(ts));

function* dateien(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* dateien(p);
    else if (e.name.endsWith(".jsonl")) yield p;
  }
}

let erstes = null; // frühester Zeitstempel eines gemessenen Aufrufs
const gesehen = new Map(); // (message.id|requestId) -> Eintrag; bei Wiederholung den mit der größten Ausgabe behalten
for (const ordner of fs.readdirSync(WURZEL)) {
  if (!PASST.test(ordner)) continue;
  for (const datei of dateien(path.join(WURZEL, ordner))) {
    const rl = readline.createInterface({ input: fs.createReadStream(datei), crlfDelay: Infinity });
    for await (const zeile of rl) {
      if (!zeile.includes('"usage"')) continue;
      let o; try { o = JSON.parse(zeile); } catch { continue; }
      const u = o?.message?.usage, fam = familie(o?.message?.model);
      if (!u || !fam || !o.timestamp) continue;
      if (!erstes || o.timestamp < erstes) erstes = o.timestamp;
      const schluessel = `${o.message.id}|${o.requestId ?? ""}`;
      const alt = gesehen.get(schluessel);
      if (alt && alt.ausgabe >= (u.output_tokens ?? 0)) continue;
      gesehen.set(schluessel, {
        tag: tagBerlin(o.timestamp), modell: fam,
        eingabe: u.input_tokens ?? 0, cache_schreiben: u.cache_creation_input_tokens ?? 0,
        cache_lesen: u.cache_read_input_tokens ?? 0, ausgabe: u.output_tokens ?? 0,
      });
    }
  }
}

const tage = {};
for (const e of gesehen.values()) {
  const t = (tage[e.tag] ??= {});
  const m = (t[e.modell] ??= { anfragen: 0, eingabe: 0, cache_schreiben: 0, cache_lesen: 0, ausgabe: 0 });
  m.anfragen++;
  for (const k of ["eingabe", "cache_schreiben", "cache_lesen", "ausgabe"]) m[k] += e[k];
}

const aequivalente = m => Object.entries(ANNAHMEN.gewichte).reduce((s, [k, g]) => s + g * m[k], 0);
const verlauf = Object.keys(tage).sort().map(tag => {
  const modelle = tage[tag];
  let aeq = 0;
  for (const [fam, m] of Object.entries(modelle)) {
    m.aequivalente = Math.round(aequivalente(m) * ANNAHMEN.modellfaktor[fam]);
    aeq += m.aequivalente;
  }
  return { tag, aequivalente: aeq, modelle };
});

// Schätzung für die Lücke: mittlerer Verbrauch je Commit der gemessenen Zeit mal Commits davor
const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 64 << 20 });
if (!fs.existsSync(SPIEGEL)) { fs.mkdirSync(path.dirname(SPIEGEL), { recursive: true }); git("clone", "-q", "--mirror", "https://github.com/recurrentanalytics/Hockey.git", SPIEGEL); }
else git("-C", SPIEGEL, "fetch", "-q", "--prune");
const commits = new Map();
for (const repo of [SPIEGEL, ...GODOT]) {
  if (!fs.existsSync(repo)) continue;
  for (const z of git("-C", repo, "log", "--all", "--format=%H %at").trim().split("\n")) { const [h, t] = z.split(" "); if (h) commits.set(h, +t * 1000); }
}
const grenze = Date.parse(erstes), summeGemessen = verlauf.reduce((s, t) => s + t.aequivalente, 0);
const davor = [...commits.values()].filter(t => t < grenze), danach = [...commits.values()].filter(t => t >= grenze).length;
const jeCommit = danach ? summeGemessen / danach : 0;
const schaetzTage = {};
for (const t of davor) { const tag = tagBerlin(t); schaetzTage[tag] = (schaetzTage[tag] ?? 0) + 1; }
const schaetzung = {
  hinweis: "geschätzt aus der Zahl der Commits, Cloud-Sitzung ohne Messdaten",
  bis: erstes, commits: davor.length, commits_gemessen: danach,
  aequivalente_je_commit: Math.round(jeCommit), spanne_doppelt: true,
  tage: Object.keys(schaetzTage).sort().map(tag => ({ tag, commits: schaetzTage[tag], aequivalente: Math.round(schaetzTage[tag] * jeCommit) })),
};

const json = {
  stand: new Date().toISOString(),
  hinweis: "Schätzung mit Spannen. Nur Tagessummen aus den lokalen Claude-Code-Transkripten; Arbeit vor dem 27.11.2026 lief in der claude.ai-Cloud und fehlt.",
  annahmen: ANNAHMEN,
  verlauf,
  schaetzung,
};
fs.writeFileSync(AUS, JSON.stringify(json, null, 1) + "\n");
const summe = verlauf.reduce((s, t) => s + t.aequivalente, 0);
console.log(`Schätzung: ${davor.length} Commits vor dem ersten Transkript, ${danach} danach, +${(100 * davor.length / Math.max(1, danach)).toFixed(0)} %`);
console.log(`${verlauf.length} Tage, ${gesehen.size} Anfragen, ${(summe / 1e6).toFixed(1)} Mio. Äquivalente, beste Schätzung ${(summe * 1.5e-6).toFixed(0)} kWh -> ${AUS}`);
