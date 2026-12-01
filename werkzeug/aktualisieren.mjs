#!/usr/bin/env node
// Holt den aktuellen Stand aus einem Checkout des öffentlichen Spiel-Repos (recurrentanalytics/Hockey)
// und schreibt daraus die Daten der Entwicklungsseite: daten/chronik.json, daten/galerie.json,
// bilder/*.png, daten/roadmap.md, daten/entscheidungen.md.
//
//   node werkzeug/aktualisieren.mjs --spiel ../Hockey [--zweig claude/inline-hockey-game-v0a0yo]
//
// Liest nur. Das Spiel-Repo wird nie verändert. Keine Abhängigkeiten außer Node und Git.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HIER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (n, std) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : std; };
const SPIEL = path.resolve(arg('spiel', '../Hockey'));
const ZWEIG = arg('zweig', 'claude/inline-hockey-game-v0a0yo');
const git = (...a) => execFileSync('git', ['-C', SPIEL, ...a], { encoding: 'utf8', maxBuffer: 64 << 20 });
const ref = (() => { for (const r of [`origin/${ZWEIG}`, ZWEIG, 'HEAD']) { try { git('rev-parse', '--verify', '-q', r); return r; } catch { /* next */ } } throw new Error('kein Zweig gefunden'); })();
const zeige = (p) => git('show', `${ref}:${p}`);

// Figuren der eigenen Familie bleiben aus der öffentlichen Galerie (Entscheidung des Besitzers steht aus).
const PRIVAT = /^(character\.(kind-[ab]|mama|papa)\.|ui\.portrait\.)/;

// ---- Chronik
const { themen, issues } = JSON.parse(fs.readFileSync(path.join(HIER, 'daten/themen.json'), 'utf8'));
const zuThema = new Map(); themen.forEach((t, i) => t.commits.forEach((h) => zuThema.set(h, i)));
const NEU = themen.length; // Bahn für Commits nach dem 30.11., die noch kein Thema haben
const zeilen = git('log', '--reverse', '--no-merges', '--format=%h%x1f%at%x1f%an%x1f%s', ref).trim().split('\n');
const commits = zeilen.map((z) => {
  const [h0, t, an, s] = z.split('\x1f'); const h = h0.slice(0, 7);
  let th = zuThema.get(h);
  if (th === undefined) { const k = s.match(/KRA-\d+/)?.[0]; th = k && issues[k] !== undefined ? issues[k] : (k ? themen.findIndex((x) => x.kra === k) : -1); if (th < 0) th = NEU; }
  const stand = s.match(/\(Stand (\d+)/)?.[1];
  const wer = /OpenCode/.test(an) ? 'O' : an === 'Claude' ? 'C' : 'B'; // Git-Autor: lokal (Besitzer), Cloud (Claude), OpenCode
  return [h, Number(t), th, stand ? Number(stand) : null, wer, s.slice(0, 200)];
});
fs.writeFileSync(path.join(HIER, 'daten/chronik.json'), JSON.stringify({
  erzeugt: new Date().toISOString(), zweig: ZWEIG, spielstand: git('rev-parse', '--short', ref).trim(),
  themen: [...themen.map(({ titel, art, kra }) => ({ titel, art, kra })), { titel: 'Neu, noch keinem Thema zugeordnet', art: '', kra: '' }],
  commits,
}));

// ---- Galerie: nur freigegebene Grafiken, ohne die privaten
const manifest = JSON.parse(zeige('assets/manifest.json')).assets;
fs.rmSync(path.join(HIER, 'bilder'), { recursive: true, force: true }); fs.mkdirSync(path.join(HIER, 'bilder'));
const galerie = manifest.filter((a) => a.approved && !PRIVAT.test(a.id)).map((a) => {
  const datei = a.id.replace(/\./g, '-') + '.png';
  fs.writeFileSync(path.join(HIER, 'bilder', datei), execFileSync('git', ['-C', SPIEL, 'show', `${ref}:assets/${a.file}`], { maxBuffer: 16 << 20 }));
  const q = typeof a.source === 'object' ? a.source : {};
  return { id: a.id, art: a.kind, bild: `bilder/${datei}`, w: a.frame.w, h: a.frame.h, frames: a.frames ?? 1, ms: a.frameMs ?? 120,
    freigabe: a.approved.date, modell: q.model ?? null, prompt: q.prompt ?? null, spritecook: q.asset_id ?? null };
});
fs.writeFileSync(path.join(HIER, 'daten/galerie.json'), JSON.stringify(galerie));
for (const t of ['tauwetter', 'bonny', 'bonny-jubel', 'bonny_jubel']) { // Logo und Maskottchen für den Kopf der Seite
  try { fs.writeFileSync(path.join(HIER, 'bilder', `titel-${t.replace('_', '-')}.png`), execFileSync('git', ['-C', SPIEL, 'show', `${ref}:assets/pixel/${t}.png`], { stdio: ['ignore', 'pipe', 'ignore'] })); } catch { /* name changed or missing */ }
}

// ---- die Wetterphysik des Spiels, unverändert, für das Fahrlabor (technik/)
fs.mkdirSync(path.join(HIER, 'technik'), { recursive: true });
fs.writeFileSync(path.join(HIER, 'technik/surface.js'), zeige('src/game/surface.js'));

// ---- Hockey-Überarbeitung: Messverlauf aller Stufen (docs/hockey/verlauf.json). Liegt er noch nicht im Hauptzweig,
// bleibt die zuletzt übernommene Datei stehen. Je Stufe: ist ihr Commit schon im Hauptzweig (im Spiel)?
try {
  const tv = JSON.parse(zeige('docs/hockey/verlauf.json'));
  tv.quelle = ZWEIG;
  fs.writeFileSync(path.join(HIER, 'daten/hockey-verlauf.json'), JSON.stringify(tv));
} catch { /* noch nicht im Hauptzweig */ }
try {
  const f = path.join(HIER, 'daten/hockey-verlauf.json'), tv = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const s of tv.stufen) { try { git('merge-base', '--is-ancestor', s.commit, ref); s.im_spiel = true; } catch { s.im_spiel = false; } }
  fs.writeFileSync(f, JSON.stringify(tv));
} catch { /* keine Datei */ }

// ---- Roadmap und Entscheidungen: die Texte aus dem Spiel-Repo, unverändert
fs.writeFileSync(path.join(HIER, 'daten/roadmap.md'), zeige('docs/ROADMAP.md'));
fs.writeFileSync(path.join(HIER, 'daten/entscheidungen.md'), zeige('docs/bibel/ENTSCHEIDUNGEN.md'));

console.log(`${commits.length} Commits (${commits.filter((c) => c[2] === NEU).length} ohne Thema), ${galerie.length} Bilder, Stand ${ref}`);
