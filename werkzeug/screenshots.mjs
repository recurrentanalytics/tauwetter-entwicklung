#!/usr/bin/env node
// Screenshots des Browserspiels „Tauwetter" für die Entwicklungsseite.
//
// Aufruf:
//   node werkzeug/screenshots.mjs <klon-des-spiel-repos> [--nur name1,name2] [--ziel <ordner>]
// Beispiel:
//   git clone https://github.com/recurrentanalytics/Hockey.git /tmp/spiel
//   node werkzeug/screenshots.mjs /tmp/spiel
//   node werkzeug/screenshots.mjs /tmp/spiel --nur 03-iso-winter-morgen,15-halle-tor
//
// Was es tut:
//   - für jeden Stand (commit: null = der ausgecheckte Stand des Klons, sonst ein Commit) einen Worktree im Klon
//     anlegen (`git worktree add --detach`), einen kleinen statischen Server auf 127.0.0.1 (Ports ab 8170) starten,
//   - ein frisches Chromium-Profil (Playwright, Software-Rendering SwiftShader) mit 1600×900 öffnen; alle Anfragen,
//     die den lokalen Server verlassen, werden blockiert (kein Wetter, keine Google-Kacheln, keine Namen),
//   - Wetter/Tageszeit/Jahreszeit über localStorage „boniWeather" = { mode: 'pick', look, season, hour } setzen
//     (src/intro/environment.js), die Ansicht über URL-Schalter (?sicht=iso|schraeg|fahren, ?ohneanflug, ?anflug=1),
//   - mehrere Bilder je Seite möglich (Anflug: nach festen Sekunden), als JPG nach <ziel>/screenshots/name.jpg (1600 px,
//     Qualität 74) und name-klein.jpg (800 px), beides mit macOS `sips` aus einem PNG im Temp-Ordner (keine PNGs im Ziel),
//   - eine feste Kamera für Bilder wie die echten Fotos: blick() setzt Auge und Ziel in UTM (Ost, Nord, Höhe),
//     ohneRahmen() blendet Knöpfe und Hinweise aus; serie: n Bilder hintereinander, das rötlichste bleibt (ffmpeg),
//   - <ziel>/daten/screenshots.json ergänzen: die Einträge der eben gemachten Bilder werden ersetzt oder angehängt,
//     alle anderen bleiben, wie sie sind (--liste: nur die Einträge der vorhandenen Bilder aus --nur neu schreiben).
// Playwright: aus dem Klon (dort `npm ci`), sonst ~/Hockey-Max/node_modules, oder PLAYWRIGHT_DIR=<ordner mit node_modules>.
// CesiumJS für die alten Stände (28.-29.11.) kommt ebenfalls aus node_modules des Klons.
// Danach werden Server und Worktrees wieder entfernt.

import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const KLON = path.resolve(args[0] ?? '.');
// Playwright: from PLAYWRIGHT_DIR, else the clone (after `npm ci` there), else ~/Hockey-Max
const pwDir = [process.env.PLAYWRIGHT_DIR, KLON, path.join(os.homedir(), 'Hockey-Max')].find((d) => d && fs.existsSync(path.join(d, 'node_modules/playwright')));
if (!pwDir) throw new Error('Playwright nicht gefunden: im Klon `npm ci` ausführen oder PLAYWRIGHT_DIR setzen');
const { chromium } = createRequire(path.join(pwDir, 'node_modules/'))('playwright');
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const NUR = opt('--nur')?.split(',') ?? null;
const NUR_LISTE = args.includes('--liste'); // no pictures: only the list entries of the pictures named in --nur (texts changed)
const ZIEL = path.resolve(opt('--ziel') ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const W = 1600, H = 900;

// ------------------------------------------------------------------ helpers for the shots
const wetter = (look, season, hour) => ({ boniWeather: { mode: 'pick', look, season, hour } });
/** The 3D world (Three.js, since Stand 123) stands: window.welt3 there and the loading class gone. */
const weltBereit = (p) => p.waitForFunction(() => window.welt3 && !document.body.classList.contains('laedt'), null, { timeout: 240_000 });
const rad = async (p, dy, n = 1) => { await p.mouse.move(W / 2, H / 2); for (let i = 0; i < n; i++) { await p.mouse.wheel(0, dy); await p.waitForTimeout(150); } };
const fahre = async (p, plan) => { for (const [tasten, ms] of plan) { for (const t of tasten) await p.keyboard.down(t); await p.waitForTimeout(ms); for (const t of tasten) await p.keyboard.up(t); } };
const szene = (p) => p.evaluate(() => window.app?.top?.constructor?.name ?? null);
async function weiterBis(p, taste, ziel) { // (tests/e2e/fixtures.mjs, advance)
  for (let i = 0; i < 10; i++) {
    if (await szene(p) === ziel) return;
    await p.keyboard.press(taste);
    for (let w = 0; w < 8000; w += 200) { if (await szene(p) === ziel) return; await p.waitForTimeout(200); }
  }
  throw new Error('Szene ' + ziel + ' nicht erreicht');
}
/** Hall (index.html): title → menus → the match. Each menu picks the entry that starts a match against the computer
 * (today „LOS GEHTS"; on 26.11. „PLAY VS AI", then „START" in the match setup). */
async function halleSpiel(p) {
  await p.waitForFunction(() => window.app?.top, null, { timeout: 60_000 });
  for (let i = 0; i < 40; i++) {
    const s = await szene(p);
    if (s === 'RinkScene') return;
    await p.evaluate(() => {
      const m = window.app.top.menu; if (!m?.items) return;
      const k = m.items.findIndex((x) => ['LOS GEHTS', 'PLAY VS AI', 'START'].includes(x.label));
      m.index = k >= 0 ? k : 0;
    });
    await p.keyboard.press('Enter');
    for (let w = 0; w < 6000 && await szene(p) === s; w += 200) await p.waitForTimeout(200);
  }
  throw new Error('kein Spiel erreicht');
}
/** Put the ball into the net the home side attacks until a goal counts (tests/e2e/fixtures.mjs, scoreHomeGoal). */
async function heimTor(p) {
  const vor = await p.evaluate(() => window.app.top.match.score.home);
  for (let i = 0; i < 200; i++) {
    const n = await p.evaluate(async (start) => {
      const m = window.app.top.match, b = m.puck, { RINK } = await import('/src/config.js');
      if (m.score.home > start) return 1;
      if (m.state === 'play') {
        const a = m.sides.home.attack;
        for (const g of m.goalies) g.clearT = 5;
        for (const s of m.skaters) s.hasPuck = false;
        b.carrier = null; b.holder = null; b.pos.x = a * (RINK.goalLineX + 0.3); b.pos.y = 0; b.z = 0.05; b.vel.x = 0; b.vel.y = 0; b.vz = 0; b.mouth = { [a]: true };
      }
      return 0;
    }, vor);
    if (n) return;
    await p.waitForTimeout(300);
  }
  throw new Error('kein Tor');
}

/** The old CesiumJS world (28.–29.11.): CesiumJS from the clone's node_modules; ready when #status says so (or after 2 min). */
const CESIUM = 'cesiumBase=' + encodeURIComponent('/node_modules/cesium/Build/Cesium/');
const cesiumBereit = async (p) => { await p.waitForFunction(() => /bereit|eigene Kopie/.test(document.getElementById('status')?.textContent ?? ''), null, { timeout: 120_000 }).catch(() => {}); };
/** In the world (welt.html): „Spiel starten" opens the game's menu over the court, Enter starts the match. */
async function weltSpiel(p) {
  await p.evaluate(() => document.getElementById('spielstart').click());
  await p.waitForFunction(() => window.app?.top?.constructor?.name === 'MainMenuScene', null, { timeout: 60_000 });
  await p.waitForTimeout(1500);
  await weiterBis(p, 'Enter', 'RinkScene');
}

/** The frame of the world (buttons, hints, „Spiel starten“) hidden: a picture of the world alone. */
const ohneRahmen = (p) => p.addStyleTag({ content: '#obenLinks,#obenRechts,#hinweis,#meldung,#fahrpad,#spielstart,#untertitel{display:none!important}' });
/** A fixed eye for a picture like a photo: the figure set down at `figur` (UTM east/north, so the quarter round it is
 * drawn as in the driving view), the camera at `auge` looking at `ziel` (UTM east, north, metres above the ground).
 * The world's own camera is overridden just before each draw (window.welt3.renderer.render). */
async function blick(p, { figur, auge, ziel, fov }) {
  await ohneRahmen(p);
  await p.evaluate(async ({ figur, auge, ziel, fov }) => {
    const w = window.welt3, r = w.renderer;
    const rahmen = await (await fetch('/locations/boni/geo/rahmen.json')).json(), [E0, N0] = rahmen.ursprung_utm32;
    if (figur) w.z.ab = w.zumPlatz(figur);
    const ins = ([e, n, h]) => new w.THREE.Vector3(e - E0, h, -(n - N0)), a = ins(auge), z = ins(ziel);
    const eigen = r.__eigen ?? (r.__eigen = r.render.bind(r));
    r.render = (szene, kam) => { if (kam.isPerspectiveCamera) { kam.position.copy(a); kam.lookAt(z); if (fov) { kam.fov = fov; kam.updateProjectionMatrix(); } } return eigen(szene, kam); };
  }, { figur, auge, ziel, fov });
}
/** Old halls (26.11.): a little skating with the arrow keys, so the picture is taken mid-play. */
const laufen = (p) => fahre(p, [[['ArrowRight'], 900], [['ArrowUp', 'ArrowRight'], 700], [['ArrowLeft'], 500]]);
/** A goal if the hall of that day knows the parts heimTor() needs; otherwise just play on. */
const vielleichtTor = async (p) => { try { await heimTor(p); } catch { await laufen(p); } };
/** The match setup's first screen of 26.11.: from the title one Enter on to the main menu. */
async function halleMenue(p) {
  await p.waitForFunction(() => window.app?.top, null, { timeout: 60_000 });
  const s = await szene(p); await p.keyboard.press('Enter');
  for (let w = 0; w < 6000 && await szene(p) === s; w += 200) await p.waitForTimeout(200);
}

// ------------------------------------------------------------------ the shots, in the order of the page
// A run (Lauf) is one page in a fresh browser profile: commit (null = the clone as checked out), seite (path and URL
// switches), ls (localStorage before the page's scripts), bereit(p) (until the page stands, default: the 3D world),
// then its pictures in order: tun(p) before the picture, then warte ms (or nach: ms since the page was opened).
const HEUTE = { art: 'heute', commit: null, stand: 'Stand 150 (30.11.)' };
// the first hours of 26.11.: earlier pictures, marked for their own row on the page
const FRUEH = { art: 'frueher', extra: { fruehe_stunden: true } };
const LAEUFE = [
  // ---- today: the approach from space (?anflug=1 shows it although seen; &video=0 draws it live instead of the video)
  { ...HEUTE, seite: 'welt.html?anflug=1&video=0&ton=0', ls: wetter('snow', 'winter', 14), bereit: () => {}, bilder: [
    { name: '01-anflug-viertel', nach: 25_000, titel: 'Anflug: der Boni von oben', ansicht: 'Anflug', zeit: 'Nachmittag', jahreszeit: 'Winter',
      text: 'Beim Anflug aus dem All: die ganze Stadt grau und verschneit, nur das Viertel um den Boni hat noch Farbe.' },
    { name: '02-anflug-stadt', nach: 38_000, titel: 'Anflug über die graue Stadt', ansicht: 'Anflug', zeit: 'Nachmittag', jahreszeit: 'Winter',
      text: 'Hannover als blasses Architekturmodell unter Schnee, mit der Eilenriede; darunter läuft die Erzählung des Intros.' },
  ] },
  // ---- today: the views (?sicht=iso|schraeg|fahren) at picked times and seasons (localStorage boniWeather)
  { ...HEUTE, seite: 'welt.html?sicht=iso&ton=0', ls: wetter('snow', 'winter', 10), bilder: [
    { name: '03-iso-winter-morgen', warte: 20_000, titel: 'Iso-Ansicht im Schnee', ansicht: 'Iso', zeit: 'Morgen', jahreszeit: 'Winter',
      text: 'Das Viertel um den Boni in der Iso-Ansicht an einem verschneiten Wintermorgen: kahle Bäume, Altbauten, der Platz in der Mitte.' },
  ] },
  { ...HEUTE, seite: 'welt.html?sicht=fahren&ton=0', ls: wetter('sun', 'fruehling', 9), bilder: [
    { name: '04-fahren-fruehling-morgen', tun: (p) => rad(p, 300, 2), warte: 15_000, titel: 'Frühlingsmorgen am Platz', ansicht: 'Viertel', zeit: 'Morgen', jahreszeit: 'Frühling',
      text: 'Die Fahrsicht hinter der Spielfigur, etwas herausgezoomt: frisches Grün, Zuschauer am Zaun, Wimpelketten über dem Platz.' },
  ] },
  { ...HEUTE, seite: 'welt.html?sicht=fahren&ton=0', ls: wetter('sun', 'sommer', 12), bilder: [
    { name: '05-viertel-sommer-mittag', tun: (p) => rad(p, 300, 6), warte: 15_000, titel: 'Sommermittag im Viertel', ansicht: 'Viertel', zeit: 'Mittag', jahreszeit: 'Sommer',
      text: 'Hoch über der Figur: der Boni-Platz zwischen Bäumen, Straßen mit parkenden Autos und die Gründerzeithäuser ringsum.' },
  ] },
  { ...HEUTE, seite: 'welt.html?sicht=schraeg&ton=0', ls: wetter('sun', 'sommer', 13), bilder: [
    { name: '06-ueberblick-sommer', warte: 20_000, titel: 'Überblick über das Viertel', ansicht: 'Überblick', zeit: 'Mittag', jahreszeit: 'Sommer',
      text: 'Der freie Überblick: das farbige Viertel mit roten Dächern, dahinter die Stadt der Großen in Grau und Weiß.' },
  ] },
  { ...HEUTE, seite: 'welt.html?sicht=fahren&ton=0', ls: wetter('partly', 'herbst', 16.5), bilder: [
    { name: '07-herbst-nachmittag', tun: async (p) => { await rad(p, 300, 5); await p.mouse.move(800, 450); await p.mouse.down(); await p.mouse.move(1100, 450, { steps: 20 }); await p.mouse.up(); }, warte: 15_000,
      titel: 'Herbstnachmittag', ansicht: 'Viertel', zeit: 'Nachmittag', jahreszeit: 'Herbst',
      text: 'Goldenes Laub auf dem Platz und in den Kronen, tief stehende Sonne, die Buden am Rand.' },
  ] },
  { ...HEUTE, seite: 'welt.html?sicht=iso&ton=0', ls: wetter('clouds', 'herbst', 19), bilder: [
    { name: '08-iso-herbst-abend', warte: 20_000, titel: 'Herbstabend mit Laternen', ansicht: 'Iso', zeit: 'Abend', jahreszeit: 'Herbst',
      text: 'Die Iso-Ansicht am Abend: erleuchtete Fenster, Laternen an den Wegen, das Viertel im letzten Licht.' },
  ] },
  { ...HEUTE, seite: 'welt.html?sicht=fahren&ton=0', ls: wetter('snow', 'winter', 17.5), bilder: [
    { name: '09-winter-abend-laternen', tun: (p) => rad(p, 300, 5), warte: 15_000, titel: 'Winterabend mit Laternen', ansicht: 'Viertel', zeit: 'Abend', jahreszeit: 'Winter',
      text: 'Ein Winterabend am Boni: Schnee fällt, die Laternen werfen warme Lichtkegel, in den Häusern brennt Licht.' },
  ] },
  { ...HEUTE, seite: 'welt.html?sicht=fahren&ton=0', ls: wetter('sun', 'sommer', 23.5), bilder: [
    { name: '10-sommer-nacht', tun: (p) => rad(p, 300, 4), warte: 15_000, titel: 'Sommernacht', ansicht: 'Viertel', zeit: 'Nacht', jahreszeit: 'Sommer',
      text: 'Kurz vor Mitternacht: der Platz liegt still, nur Laternen und Lichterketten leuchten zwischen den Bäumen.' },
  ] },
  { ...HEUTE, seite: 'welt.html?sicht=fahren&ton=0', ls: wetter('snow', 'winter', 13), bilder: [
    { name: '11-platz-winter', warte: 15_000, titel: 'Auf dem Platz', ansicht: 'Platz', zeit: 'Mittag', jahreszeit: 'Winter',
      text: 'Die Spielfigur auf dem Boni-Platz im Schnee, die Zuschauer am Zaun warten auf das nächste Spiel.' },
  ] },
  // ---- today: the match in the world (the game's menu over the court, then 3 against 3 on the Boni)
  { ...HEUTE, seite: 'welt.html?sicht=fahren&ton=0', ls: wetter('sun', 'sommer', 16), bilder: [
    { name: '12-boni-spiel', tun: weltSpiel, warte: 14_000, titel: 'Spiel auf dem Boni', ansicht: 'Spiel', zeit: 'Nachmittag', jahreszeit: 'Sommer',
      text: 'Das Hockeyspiel läuft direkt in der 3D-Welt: Borstentiere gegen Blazers, drei gegen drei mit Torhütern, Zuschauer am Zaun.' },
  ] },
  // ---- today: the story's white start (?akt=0): everything under snow, only the red ball in the middle of the court
  { ...HEUTE, seite: 'welt.html?akt=0&ohneanflug&ton=0', bilder: [
    { name: '13-geschichte-weisser-anfang', tun: (p) => rad(p, 300, 5), warte: 12_000, titel: 'Der weiße Anfang', ansicht: 'Geschichte', zeit: 'Nachmittag', jahreszeit: 'Winter',
      text: 'Der Beginn der Geschichte: alles weiß und still, auch der Boni; nur der rote Ball glimmt mitten auf dem Platz.' },
  ] },
  // ---- today: the hall (index.html), the 2D game: a match and a goal
  { ...HEUTE, seite: 'index.html', bereit: halleSpiel, bilder: [
    { name: '14-halle-spiel', warte: 12_000, titel: 'Die Halle', ansicht: 'Halle', zeit: '–', jahreszeit: '–',
      text: 'Das 2D-Hockeyspiel in der Halle von heute: Borstentiere gegen Blazers, Anzeigetafel und Spielhinweise.' },
    { name: '15-halle-tor', tun: heimTor, warte: 700, titel: 'Tor in der Halle', ansicht: 'Halle', zeit: '–', jahreszeit: '–',
      text: 'Tor für die Borstentiere: „Tooor!“, und Bonny, das Wildschwein-Maskottchen, jubelt mit.' },
  ] },
  // ---- history
  { art: 'frueher', commit: '57193e6', stand: '26.11. Halle', seite: 'index.html', bereit: halleSpiel, bilder: [
    { name: '16-frueher-halle-chibi', warte: 10_000, titel: 'Erster Tag: Chibi-Figuren', ansicht: 'Halle', zeit: '–', jahreszeit: '–',
      text: 'Der erste Tag des Projekts: das Hockeyspiel in der Halle, die Spieler als runde Chibi-Kinder, noch mit englischer Bedienung.' },
  ] },
  { art: 'frueher', commit: '3209495', stand: 'Stand 18 (28.11.)', seite: `welt.html?${CESIUM}&sicht=schraeg`, bereit: cesiumBereit, bilder: [
    { name: '17-frueher-cesium-welt', warte: 25_000, titel: 'Die erste Weltansicht', ansicht: 'Überblick', zeit: '–', jahreszeit: '–',
      text: 'Die erste 3D-Welt mit CesiumJS: das Viertel um den Boni als rote Gebäudevolumen auf dem Luftbild, mit Bäumen und dem Bolzplatz; links die Werkstatt-Tafel.' },
  ] },
  { art: 'frueher', commit: '02b8ea9', stand: 'Stand 44 (28.11.)', seite: `welt.html?${CESIUM}&sicht=schraeg`, bereit: cesiumBereit, bilder: [
    { name: '18-frueher-belebtes-viertel', warte: 25_000, titel: 'Das belebte Viertel', ansicht: 'Überblick', zeit: '–', jahreszeit: '–',
      text: 'Stand 44: Fassaden, Dächer, parkende Autos und das Volksfest am Platz bringen Leben ins Viertel, noch in CesiumJS.' },
  ] },
  { art: 'frueher', commit: '85b90b0', stand: 'Stand 75 (29.11.)', seite: `welt.html?${CESIUM}&grafik=iso`, bereit: cesiumBereit, bilder: [
    { name: '19-frueher-grafik-b', warte: 25_000, titel: 'Grafik B in Iso', ansicht: 'Iso', zeit: '–', jahreszeit: '–',
      text: 'Stand 75: Grafik B, die isometrische Pixel-Ansicht in CesiumJS, hier im Herbstlaub.' },
  ] },
  { art: 'frueher', commit: 'b011fd1', stand: 'Stand 125 (29.11.)', seite: 'welt.html?sicht=schraeg&ton=0', bilder: [
    { name: '20-frueher-weisse-stadt', warte: 20_000, titel: 'Die weiße Stadt', ansicht: 'Überblick', zeit: '–', jahreszeit: '–',
      text: 'Stand 125, schon mit Three.js: zum ersten Mal steht das weiße Architekturmodell der Stadt rings um das farbige Viertel.' },
  ] },
  // ---- the very first hours (26.11.2026, times of the commits in Hannover time): the hall (index.html) after each step
  { ...FRUEH, commit: '8de1e59', stand: '26.11. 13:39, Phase 1', seite: 'index.html', bereit: halleMenue, bilder: [
    { name: 'frueh01-titel', warte: 2500, titel: 'Der allererste Titel', ansicht: 'Halle', zeit: '–', jahreszeit: '–', text: 'Phase 1, kurz nach Mittag: Das Spiel heißt noch „Inline Hockey“, 4 gegen 4 Rollhockey; hinter dem Schriftzug fahren zwei Figuren über ein graues Feld.' },
  ] },
  { ...FRUEH, commit: '8de1e59', stand: '26.11. 13:39, Phase 1', seite: 'index.html', bereit: halleSpiel, bilder: [
    { name: 'frueh02-erstes-feld', tun: laufen, warte: 2500, titel: 'Das erste Feld', ansicht: 'Halle', zeit: '–', jahreszeit: '–', text: 'Eine einzige Figur auf grauem Karo, rote und blaue Linien, oben eine flimmernde Tribüne. Kein Puck, kein Gegner: In Phase 1 konnte man nur fahren.' },
  ] },
  { ...FRUEH, commit: 'a30a69b', stand: '26.11. 13:58, Puck und Torhüter', seite: 'index.html', bereit: halleSpiel, bilder: [
    { name: 'frueh03-puck-torhueter', tun: laufen, warte: 6000, titel: 'Puck und Torhüter', ansicht: 'Halle', zeit: '–', jahreszeit: '–', text: 'Zwanzig Minuten später: Schießen, Passen und Torhüter sind drin, oben zählt die Anzeige Tore und Schüsse, unten stehen die Tasten auf Englisch.' },
  ] },
  { ...FRUEH, commit: 'fdc143d', stand: '26.11. 14:20, Team-KI', seite: 'index.html', bereit: halleSpiel, bilder: [
    { name: 'frueh04-team-ki', warte: 12_000, titel: 'Vier gegen vier', ansicht: 'Halle', zeit: '–', jahreszeit: '–', text: 'Die Team-KI: Blazers gegen Waves, Rot gegen Blau, die Computerspieler suchen sich ihre Plätze. Noch alles klein und grau.' },
  ] },
  { ...FRUEH, commit: '237cc39', stand: '26.11. 14:52, Ton und Torjubel', seite: 'index.html', bereit: halleSpiel, bilder: [
    { name: 'frueh05-torjubel', tun: async (p) => { await p.waitForTimeout(6000); await vielleichtTor(p); }, warte: 600, titel: 'Das erste „GOAL!“', ansicht: 'Halle', zeit: '–', jahreszeit: '–', text: 'Mit Ton und Torjubel: ein breites Band „GOAL!“ quer über das Feld, oben steht es 1:0 für die Blazers.' },
  ] },
  { ...FRUEH, commit: '48378bf', stand: '26.11. 15:11, Auszeiten und Statistik', seite: 'index.html', bereit: halleSpiel, bilder: [
    { name: 'frueh06-spielzuege', warte: 12_000, titel: 'Überzahl', ansicht: 'Halle', zeit: '–', jahreszeit: '–', text: 'Auszeiten, Müdigkeit, Strafen: Oben läuft „Power Play“, ein Torhüter steht vor seinem Netz, Bully am Punkt.' },
  ] },
  { ...FRUEH, commit: '8c5130f', stand: '26.11. 17:31, erster Chibi-Stil', seite: 'index.html', bereit: halleSpiel, bilder: [
    { name: 'frueh07-erster-chibi-stil', warte: 12_000, titel: 'Der erste Chibi-Stil', ansicht: 'Halle', zeit: '–', jahreszeit: '–', text: 'Am späten Nachmittag die erste große Grafikrunde: runde Köpfe, Pastellfarben, ein heller Hallenboden mit Bande.' },
  ] },
  { ...FRUEH, commit: 'cbf768e', stand: '26.11. 17:53, Animationen', seite: 'index.html', bereit: halleSpiel, bilder: [
    { name: 'frueh08-animationen', warte: 12_000, titel: 'Die Borstentiere kommen', ansicht: 'Halle', zeit: '–', jahreszeit: '–', text: 'Mit den neuen Bewegungen (Schritte, Übersetzen, Stopps, Ausholen zum Schuss) spielen zum ersten Mal die Borstentiere in Grün gegen die Blazers.' },
  ] },
  { ...FRUEH, commit: '516cd38', stand: '26.11. 18:38, Detailgrafik', seite: 'index.html', bereit: halleSpiel, bilder: [
    { name: 'frueh09-detailgrafik', warte: 24_000, titel: 'Detailgrafik', ansicht: 'Halle', zeit: '–', jahreszeit: '–', text: 'Doppelte Auflösung, Spieler mit voller Ausrüstung und Nummern; oben kündigt die Anzeige eine verzögerte Strafe an.' },
  ] },
  // ---- today, for the background articles: the places of the real photos (hintergrund/fotos/), a summer afternoon in
  // August as on the photos, the eye near the ground (blick: UTM east, north, height)
  { ...HEUTE, stand: 'Stand 153 (30.11.)', seite: 'welt.html?sicht=fahren&ton=0', ls: wetter('partly', 'sommer', 15), bilder: [
    { name: 'artikel-a-platz', tun: (p) => blick(p, { figur: [550723.5, 5804522.5], auge: [550729.5, 5804517.5, 2.0], ziel: [550700, 5804538, 1.6], fov: 55 }), warte: 9000,
      extra: { artikel: 'platz' }, titel: 'Der Weg unter den Bäumen', ansicht: 'Viertel', zeit: 'Nachmittag', jahreszeit: 'Sommer', text: 'Wie auf dem Foto: der Weg mit den Bänken unter den großen Bäumen, hinten das Kuppel-Klettergerüst. Ein Sommernachmittag im Spiel, die Figur mitten auf dem Weg.' },
    { name: 'artikel-b-spielplatz', tun: (p) => blick(p, { figur: [550652, 5804579], auge: [550655, 5804572, 1.6], ziel: [550647, 5804582, 0.7] }), warte: 9000,
      extra: { artikel: 'lebenswege' }, titel: 'Das Holz-Nilpferd', ansicht: 'Viertel', zeit: 'Nachmittag', jahreszeit: 'Sommer', text: 'Der Sandplatz am Boni mit dem Holz-Nilpferd, dahinter die Straße mit den Altbauten; ein Sommernachmittag, nah am Boden.' },
  ] },
  { ...HEUTE, stand: 'Stand 153 (30.11.)', seite: 'welt.html?sicht=fahren&ton=0', ls: wetter('sun', 'sommer', 15), bilder: [
    { name: 'artikel-c-schale', tun: (p) => blick(p, { figur: [550688, 5804552], auge: [550692, 5804556, 2.4], ziel: [550650, 5804570, 0.8], fov: 55 }), warte: 9000,
      extra: { artikel: 'weiss' }, titel: 'Vor dem Bolzplatz', ansicht: 'Viertel', zeit: 'Nachmittag', jahreszeit: 'Sommer', text: 'Wo auf dem Foto die Stahlschale liegt, schaut man im Spiel auf den Zaun des Bolzplatzes mit Zuschauern, Wimpeln und Ballons. Die Schale selbst gibt es im Spiel noch nicht.' },
    { name: 'artikel-d-suedseite', tun: (p) => blick(p, { figur: [550783, 5804516], auge: [550793, 5804512, 1.8], ziel: [550757, 5804536, 5] }), warte: 9000,
      extra: { artikel: 'wetter' }, titel: 'Die Südostecke', ansicht: 'Viertel', zeit: 'Nachmittag', jahreszeit: 'Sommer', text: 'Die Ecke mit den großen Platanen und dem kleinen Haus mit rotem Dach, davor parkende Autos; Sommersonne wie im August.' },
  ] },
  { ...HEUTE, stand: 'Stand 153 (30.11.)', seite: 'welt.html?akt=0&ohneanflug&ton=0', bilder: [
    { name: 'artikel-e-herz', tun: async (p) => { await p.waitForTimeout(6000); await blick(p, { figur: [550673.0, 5804568.0], auge: [550678.2, 5804564.1, 1.1], ziel: [550675.46, 5804566.23, 0.3], fov: 45 }); }, warte: 3000, serie: 8,
      extra: { artikel: 'herz' }, titel: 'Das Herz unter dem Schnee', ansicht: 'Geschichte', zeit: 'Nachmittag', jahreszeit: 'Winter', text: 'Der Anfang der Geschichte: alles grau und still, nur mitten auf dem Platz pocht unter einem Schneehügel ein roter Schein, ba-dumm … ba-dumm.' },
  ] },
];

// ------------------------------------------------------------------ static server, worktrees, browser
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.geojson': 'application/geo+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.webm': 'video/webm', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json' };
function server(root, port) {
  const s = http.createServer((req, res) => {
    let f; try { f = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)); } catch { f = null; }
    if (!f || !f.startsWith(root)) return res.writeHead(403).end();
    // old worktrees have no node_modules: CesiumJS (?cesiumBase=/node_modules/cesium/Build/Cesium/) comes from the clone's
    if (!fs.existsSync(f) && f.startsWith(path.join(root, 'node_modules'))) f = path.join(fs.realpathSync(KLON), path.relative(root, f));
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
    fs.stat(f, (e, st) => {
      if (e || !st.isFile()) return res.writeHead(404).end('not found');
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(f).toLowerCase()] ?? 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'no-store' });
      fs.createReadStream(f).pipe(res);
    });
  });
  return new Promise((ok) => s.listen(port, '127.0.0.1', () => ok(s)));
}
const git = (...a) => execFileSync('git', ['-C', KLON, ...a], { encoding: 'utf8' }).trim();
const kurz = (c) => git('rev-parse', '--short=7', c ?? 'HEAD');
const datum = (c) => git('log', '-1', '--format=%cs', c ?? 'HEAD');

const laeufe = NUR_LISTE ? [] : LAEUFE.map((l) => ({ ...l, bilder: l.bilder.filter((b) => !NUR || NUR.includes(b.name)) })).filter((l) => l.bilder.length);
const gemacht = new Set(NUR_LISTE ? NUR ?? [] : []); // the pictures whose entries are written
const staende = [...new Set(laeufe.map((l) => l.commit))];
const wurzeln = new Map(), server_ = [];
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
fs.mkdirSync(path.join(ZIEL, 'screenshots'), { recursive: true }); fs.mkdirSync(path.join(ZIEL, 'daten'), { recursive: true });
const tmp = fs.mkdtempSync(path.join(KLON, '..', 'shot-wt-'));
let port = Number(process.env.PORT ?? 8172);
try {
  for (const c of staende) {
    let root = KLON;
    if (c) { root = path.join(tmp, c); git('worktree', 'add', '--detach', root, c); }
    const p = port++; server_.push(await server(fs.realpathSync(root), p));
    wurzeln.set(c, `http://127.0.0.1:${p}/`);
  }
  for (const l of laeufe) {
    const t0 = Date.now();
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, serviceWorkers: 'block', locale: 'de-DE' });
    const page = await ctx.newPage();
    const basis = wurzeln.get(l.commit);
    // everything that leaves the local server is blocked: no weather service, no map tiles, no CDN
    await page.route('**/*', (r) => (r.request().url().startsWith(basis) ? r.continue() : r.abort('blockedbyclient')));
    page.on('pageerror', (e) => console.log(`  [${l.bilder[0].name}] Fehler: ${e.message.slice(0, 160)}`));
    // localStorage once, before the page's own scripts (a reload keeps what the page wrote since)
    if (l.ls) await page.addInitScript((j) => { if (sessionStorage.getItem('__ls')) return; sessionStorage.setItem('__ls', '1'); for (const [k, v] of Object.entries(JSON.parse(j))) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); }, JSON.stringify(l.ls));
    try {
      await page.goto(basis + l.seite);
      await (l.bereit ?? weltBereit)(page);
      for (const b of l.bilder) {
        if (b.tun) await b.tun(page);
        if (b.nach) await page.waitForTimeout(Math.max(0, b.nach - (Date.now() - t0))); else await page.waitForTimeout(b.warte ?? 4000);
        // the PNG stays in the temp folder; the page gets JPGs only (1600 px at quality 74, 800 px small)
        const png = path.join(tmp, b.name + '.png'), jpg = path.join(ZIEL, 'screenshots', b.name + '.jpg');
        if (!b.serie) await page.screenshot({ path: png });
        else { // several frames, the reddest kept (the beat of the puck: its glow is strongest for a moment only)
          let best = -1;
          for (let i = 0; i < b.serie; i++) {
            const k = path.join(tmp, `${b.name}-${i}.png`); await page.screenshot({ path: k });
            const v = Number(/VAVG=([\d.]+)/.exec(execFileSync('ffmpeg', ['-v', 'error', '-i', k, '-vf', 'signalstats,metadata=print:key=lavfi.signalstats.VAVG:file=-', '-f', 'null', '-'], { encoding: 'utf8' }))?.[1] ?? 0);
            if (v > best) { best = v; fs.copyFileSync(k, png); }
            await page.waitForTimeout(230);
          }
        }
        execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '74', '--resampleWidth', '1600', png, '--out', jpg], { stdio: 'ignore' });
        execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '74', '--resampleWidth', '800', png, '--out', jpg.replace(/\.jpg$/, '-klein.jpg')], { stdio: 'ignore' });
        gemacht.add(b.name);
        console.log(`ok  ${b.name}  (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
      }
    } catch (e) { console.log(`--  ${l.bilder.map((b) => b.name).join(', ')}: ${e.message.split('\n')[0]}`); }
    await ctx.close();
  }
} finally {
  await browser.close();
  for (const s of server_) s.close();
  for (const c of staende) if (c) try { git('worktree', 'remove', '--force', path.join(tmp, c)); } catch { /* */ }
  try { git('worktree', 'prune'); } catch { /* */ }
  fs.rmSync(tmp, { recursive: true, force: true });
}

// ------------------------------------------------------------------ the list for the page
// The entries of the pictures made now are replaced (same file) or appended in the order of LAEUFE; every other entry
// of daten/screenshots.json stays as it is (pictures made earlier, from other stands, texts edited by hand).
const listeDatei = path.join(ZIEL, 'daten', 'screenshots.json');
const liste = fs.existsSync(listeDatei) ? JSON.parse(fs.readFileSync(listeDatei, 'utf8')) : [];
for (const { l, b } of LAEUFE.flatMap((l) => l.bilder.map((b) => ({ l, b })))) {
  if (!gemacht.has(b.name) || !fs.existsSync(path.join(ZIEL, 'screenshots', b.name + '.jpg'))) continue;
  const eintrag = {
    datei: `screenshots/${b.name}.jpg`, klein: `screenshots/${b.name}-klein.jpg`,
    titel: b.titel, text: b.text, stand: l.stand, commit: kurz(l.commit), datum: datum(l.commit),
    art: l.art, ansicht: b.ansicht, zeit: b.zeit, jahreszeit: b.jahreszeit, ...l.extra, ...b.extra,
  };
  const i = liste.findIndex((e) => e.datei === eintrag.datei);
  if (i >= 0) liste[i] = eintrag; else liste.push(eintrag);
}
fs.writeFileSync(listeDatei, JSON.stringify(liste, null, 1) + '\n');
console.log(`${gemacht.size} Einträge geschrieben, ${liste.length} Bilder in daten/screenshots.json`);
