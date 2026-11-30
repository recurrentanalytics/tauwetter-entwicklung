#!/usr/bin/env node
// Kurze Vergleichsvideos des Browserspiels „Tauwetter" für die Entwicklungsseite.
//
// Aufruf:
//   node werkzeug/videos.mjs <klon-des-spiel-repos> [--nur name1,name2] [--ziel <ordner>]
// Beispiel:
//   git clone https://github.com/recurrentanalytics/Hockey.git /tmp/spiel && (cd /tmp/spiel && npm ci)
//   node werkzeug/videos.mjs /tmp/spiel
//   node werkzeug/videos.mjs /tmp/spiel --nur wetter-sonne,wetter-regen
//
// Was es tut (Server, gesperrtes Netz, Wetter und Menüs wie werkzeug/screenshots.mjs):
//   - für jeden Stand (commit: null = der ausgecheckte Stand des Klons) einen Worktree im Klon (`git worktree add
//     --detach`) und einen kleinen statischen Server auf 127.0.0.1 (Ports ab 8172, PORT=… ändert das),
//   - je Video ein frisches Chromium-Profil (Playwright, Grafik über Metal; SWIFTSHADER=1 für Software) mit 960×540
//     und recordVideo; alles, was den
//     lokalen Server verlassen würde, wird blockiert (kein Wetterdienst, keine Kacheln, keine Namen),
//   - Wetter über localStorage „boniWeather" = { mode: 'pick', look, season, hour }, Spiel über die Menüs
//     (Halle: Enter bis RinkScene; Welt: #spielstart und Enter),
//   - mitten im laufenden Spiel merkt es sich den Zeitpunkt, spielt eine feste Tastenfolge (für alle Stände gleich)
//     und schneidet danach genau dieses Stück aus der Aufnahme (Vorlauf und Menüs fallen weg),
//   - ffmpeg (libx264, -movflags +faststart, ohne Ton, höchstens 3 MB: sonst stärker komprimiert) nach
//     <ziel>/videos/<name>.mp4, dazu ein Standbild <name>.jpg (960 px) aus der Mitte des Stücks,
//   - <ziel>/daten/videos.json neu schreiben (Gruppen mit den vorhandenen Videos).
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
const pwDir = [process.env.PLAYWRIGHT_DIR, KLON].find((d) => d && fs.existsSync(path.join(d, 'node_modules/playwright')));
if (!pwDir) throw new Error('Playwright nicht gefunden: im Klon `npm ci` ausführen oder PLAYWRIGHT_DIR setzen');
const { chromium } = createRequire(path.join(pwDir, 'node_modules/'))('playwright');
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const NUR = opt('--nur')?.split(',') ?? null;
const ZIEL = path.resolve(opt('--ziel') ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const W = 960, H = 540, MAX_BYTES = 3 * 1024 * 1024;

// ------------------------------------------------------------------ helpers (as in screenshots.mjs)
const wetter = (look, season, hour) => ({ boniWeather: { mode: 'pick', look, season, hour } });
const weltBereit = (p) => p.waitForFunction(() => window.welt3 && !document.body.classList.contains('laedt'), null, { timeout: 240_000 });
const szene = (p) => p.evaluate(() => window.app?.top?.constructor?.name ?? null);
const fahre = async (p, plan) => { for (const [tasten, ms] of plan) { for (const t of tasten) await p.keyboard.down(t); await p.waitForTimeout(ms); for (const t of tasten) await p.keyboard.up(t); } };
const rad = async (p, dy, n = 1) => { await p.mouse.move(W / 2, H / 2); for (let i = 0; i < n; i++) { await p.mouse.wheel(0, dy); await p.waitForTimeout(150); } };
async function weiterBis(p, taste, ziel) {
  for (let i = 0; i < 10; i++) {
    if (await szene(p) === ziel) return;
    await p.keyboard.press(taste);
    for (let w = 0; w < 8000; w += 200) { if (await szene(p) === ziel) return; await p.waitForTimeout(200); }
  }
  throw new Error('Szene ' + ziel + ' nicht erreicht');
}
/** Hall (index.html): title → menus → the match against the computer („GEGEN KI", then „LOS GEHTS"). */
async function halleSpiel(p) {
  await p.waitForFunction(() => window.app?.top, null, { timeout: 60_000 });
  for (let i = 0; i < 40; i++) {
    const s = await szene(p);
    if (s === 'RinkScene') return;
    await p.evaluate(() => {
      const m = window.app.top.menu; if (!m?.items) return;
      const k = m.items.findIndex((x) => ['LOS GEHTS', 'GEGEN KI', 'PLAY VS AI', 'START'].includes(x.label));
      m.index = k >= 0 ? k : 0;
    });
    await p.keyboard.press('Enter');
    for (let w = 0; w < 6000 && await szene(p) === s; w += 200) await p.waitForTimeout(200);
  }
  throw new Error('kein Spiel erreicht');
}
/** In the world: the frame hidden, „Spiel starten", Enter into the match. */
const ohneRahmen = (p) => p.addStyleTag({ content: '#obenLinks,#obenRechts,#hinweis,#meldung,#fahrpad,#spielstart,#untertitel{display:none!important}' });
async function weltSpiel(p) {
  await p.evaluate(() => document.getElementById('spielstart').click());
  await p.waitForFunction(() => window.app?.top?.constructor?.name === 'MainMenuScene', null, { timeout: 60_000 });
  await p.waitForTimeout(1500);
  await weiterBis(p, 'Enter', 'RinkScene');
  await ohneRahmen(p);
}
/** The same sequence for every stand: zigzags and sharp turns of the controlled skater (arrow keys). In the hall
 * one sees the skater drift outwards (soap) or bite into the turn (grip); the computer players skate meanwhile. */
const ZICKZACK = [
  [['ArrowRight'], 1100], [['ArrowUp', 'ArrowRight'], 500], [['ArrowLeft'], 1100], [['ArrowDown', 'ArrowLeft'], 500],
  [['ArrowRight'], 1000], [['ArrowUp'], 600], [['ArrowLeft'], 1000], [['ArrowDown', 'ArrowRight'], 700],
  [['ArrowLeft', 'ArrowUp'], 700], [['ArrowRight'], 900],
];

// ------------------------------------------------------------------ the videos
// vorlauf: ms in the running match before the clip; dauer: length of the clip; tun: what happens during the clip.
const HEUTE = { commit: null, stand: 'Stand 158 (30.11.)' };
const VIDEOS = [
  { name: 'seife-1733f5b', gruppe: 'seife-grip', commit: '1733f5b', stand: '26.11., Abend', seite: 'index.html', bereit: halleSpiel,
    vorlauf: 5000, dauer: 9000, tun: (p) => fahre(p, ZICKZACK), titel: 'Wie auf Seife' },
  { name: 'grip-3e2608f', gruppe: 'seife-grip', commit: '3e2608f', stand: '27.11., Nacht', seite: 'index.html', bereit: halleSpiel,
    vorlauf: 5000, dauer: 9000, tun: (p) => fahre(p, ZICKZACK), titel: 'Mit seitlicher Haftung' },
  { name: 'wetter-sonne', gruppe: 'wetter', ...HEUTE, seite: 'welt.html?sicht=fahren&ohneanflug&ton=0', ls: wetter('sun', 'sommer', 15), start: weltSpiel,
    vorlauf: 6000, dauer: 9000, tun: (p) => fahre(p, ZICKZACK), titel: 'Sonne, Sommer, 15 Uhr' },
  { name: 'wetter-regen', gruppe: 'wetter', ...HEUTE, seite: 'welt.html?sicht=fahren&ohneanflug&ton=0', ls: wetter('rain', 'herbst', 15), start: weltSpiel,
    vorlauf: 6000, dauer: 9000, tun: (p) => fahre(p, ZICKZACK), titel: 'Regen im Herbst' },
  { name: 'wetter-schnee', gruppe: 'wetter', ...HEUTE, seite: 'welt.html?sicht=fahren&ohneanflug&ton=0', ls: wetter('snow', 'winter', 15), start: weltSpiel,
    vorlauf: 6000, dauer: 9000, tun: (p) => fahre(p, ZICKZACK), titel: 'Schnee im Winter' },
  { name: 'wetter-laub', gruppe: 'wetter', ...HEUTE, seite: 'welt.html?sicht=fahren&ohneanflug&ton=0', ls: wetter('clouds', 'herbst', 15), start: weltSpiel,
    vorlauf: 6000, dauer: 9000, tun: (p) => fahre(p, ZICKZACK), titel: 'Laub unter Wolken, Herbst' },
  { name: 'anflug', gruppe: 'anflug', ...HEUTE, seite: 'welt.html?anflug=1&video=0&ton=0', ls: wetter('snow', 'winter', 14), bereit: () => {},
    nach: 26_000, dauer: 10_000, titel: 'Anflug über die graue Stadt' },
];
const GRUPPEN = {
  'seife-grip': { titel: 'Seife gegen Grip', text: 'Dasselbe Spiel in der Halle an zwei Ständen, dieselbe Tastenfolge: am 26.11. rutschen die Figuren in jeder Kurve nach außen wie auf Seife, seit dem 27.11. greift eine seitliche Haftung und die Kurven beißen.' },
  wetter: { titel: 'Wetter-Duell auf dem Boni', text: 'Viermal dasselbe Spiel auf dem Boni-Platz, nur das Wetter ist anders eingestellt: Sommersonne, Herbstregen, Winterschnee und Herbstlaub unter Wolken.' },
  anflug: { titel: 'Anflug', text: 'Der Anflug aus dem All über die graue, verschneite Stadt bis zum Viertel um den Boni.' },
};

// ------------------------------------------------------------------ static server, worktrees, browser
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.geojson': 'application/geo+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.webm': 'video/webm', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json' };
function server(root, port) {
  const s = http.createServer((req, res) => {
    let f; try { f = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)); } catch { f = null; }
    if (!f || !f.startsWith(root)) return res.writeHead(403).end();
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
const ffmpeg = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a], { stdio: ['ignore', 'ignore', 'inherit'] });

const videos = VIDEOS.filter((v) => !NUR || NUR.includes(v.name));
const staende = [...new Set(videos.map((v) => v.commit))];
const wurzeln = new Map(), server_ = [];
fs.mkdirSync(path.join(ZIEL, 'videos'), { recursive: true }); fs.mkdirSync(path.join(ZIEL, 'daten'), { recursive: true });
const tmp = fs.mkdtempSync(path.join(KLON, '..', 'video-wt-'));
// the Mac's graphics card (ANGLE on Metal), else the 3D world draws only 2–3 pictures a second and the match runs in slow
// motion; SWIFTSHADER=1 draws in software like screenshots.mjs
const GRAFIK = process.env.SWIFTSHADER ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=metal', '--enable-gpu'];
const browser = await chromium.launch({ args: [...GRAFIK, '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
let port = Number(process.env.PORT ?? 8172);
try {
  for (const c of staende) {
    let root = KLON;
    if (c) { root = path.join(tmp, c); git('worktree', 'add', '--detach', root, c); }
    const p = port++; server_.push(await server(fs.realpathSync(root), p));
    wurzeln.set(c, `http://127.0.0.1:${p}/`);
  }
  for (const v of videos) {
    const roh = path.join(tmp, 'roh-' + v.name); fs.mkdirSync(roh);
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, serviceWorkers: 'block', locale: 'de-DE', recordVideo: { dir: roh, size: { width: W, height: H } } });
    const page = await ctx.newPage();
    const t0 = Date.now(); // the recording starts with the page
    const basis = wurzeln.get(v.commit);
    await page.route('**/*', (r) => (r.request().url().startsWith(basis) ? r.continue() : r.abort('blockedbyclient')));
    page.on('pageerror', (e) => console.log(`  [${v.name}] Fehler: ${e.message.slice(0, 160)}`));
    // no fullscreen (the hall asks for it on the first key): it would change the size of the recorded frames
    await page.addInitScript(() => { Element.prototype.requestFullscreen = () => Promise.reject(new Error('kein Vollbild')); Element.prototype.webkitRequestFullscreen = () => {}; });
    // the same dice for every stand: Math.random from a fixed seed
    await page.addInitScript(() => { let a = 20261126; Math.random = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; });
    if (v.ls) await page.addInitScript((j) => { if (sessionStorage.getItem('__ls')) return; sessionStorage.setItem('__ls', '1'); for (const [k, x] of Object.entries(JSON.parse(j))) localStorage.setItem(k, typeof x === 'string' ? x : JSON.stringify(x)); }, JSON.stringify(v.ls));
    let ab = null;
    try {
      await page.goto(basis + v.seite);
      await (v.bereit ?? weltBereit)(page);
      if (v.start) await v.start(page);
      if (v.nach) await page.waitForTimeout(Math.max(0, v.nach - (Date.now() - t0))); else await page.waitForTimeout(v.vorlauf ?? 4000);
      ab = (Date.now() - t0) / 1000;
      const ende = Date.now() + v.dauer;
      if (v.tun) await v.tun(page);
      await page.waitForTimeout(Math.max(0, ende - Date.now()) + 300);
    } catch (e) { console.log(`--  ${v.name}: ${e.message.split('\n')[0]}`); }
    const video = page.video();
    await ctx.close();
    const webm = await video.path();
    if (ab == null) continue;
    // cut, encode (smaller until it fits), poster from the middle of the clip
    const mp4 = path.join(ZIEL, 'videos', v.name + '.mp4'), jpg = path.join(ZIEL, 'videos', v.name + '.jpg');
    for (const crf of [26, 29, 32, 35]) {
      ffmpeg('-i', webm, '-ss', ab.toFixed(2), '-t', (v.dauer / 1000).toFixed(2), '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-r', '25', '-movflags', '+faststart', mp4);
      if (fs.statSync(mp4).size <= MAX_BYTES) break;
    }
    ffmpeg('-ss', (v.dauer / 2000).toFixed(2), '-i', mp4, '-frames:v', '1', '-vf', `scale=${W}:-2`, '-q:v', '4', jpg);
    console.log(`ok  ${v.name}  ab ${ab.toFixed(1)} s, ${(fs.statSync(mp4).size / 1024).toFixed(0)} KB`);
  }
} finally {
  await browser.close();
  for (const s of server_) s.close();
  for (const c of staende) if (c) try { git('worktree', 'remove', '--force', path.join(tmp, c)); } catch { /* */ }
  try { git('worktree', 'prune'); } catch { /* */ }
  fs.rmSync(tmp, { recursive: true, force: true });
}

// ------------------------------------------------------------------ the list for the page (all videos that exist)
const gruppen = [];
for (const v of VIDEOS) {
  if (!fs.existsSync(path.join(ZIEL, 'videos', v.name + '.mp4'))) continue;
  let g = gruppen.find((x) => x.id === v.gruppe);
  if (!g) gruppen.push(g = { id: v.gruppe, ...GRUPPEN[v.gruppe], videos: [] });
  const c = kurz(v.commit);
  g.videos.push({ datei: `videos/${v.name}.mp4`, poster: `videos/${v.name}.jpg`, titel: v.titel,
    stand: v.stand ?? `aktueller Stand (${git('log', '-1', '--format=%cs', c)})`, commit: c });
}
fs.writeFileSync(path.join(ZIEL, 'daten', 'videos.json'), JSON.stringify({ gruppen }, null, 1) + '\n');
console.log(`${gruppen.reduce((n, g) => n + g.videos.length, 0)} Videos in daten/videos.json`);
