#!/usr/bin/env node
// Prüft die Seite in einem Browser: Desktop und Handy, hell und dunkel. Startet dafür einen eigenen
// kleinen Server nur für den Lauf, sammelt Konsolenfehler, prüft auf seitliches Überlaufen und
// legt Bilder ab.
//
//   node werkzeug/pruefen.mjs --playwright <pfad/zu/node_modules/playwright> [--aus <ordner>]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HIER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (n, std) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : std; };
const AUS = path.resolve(arg('aus', path.join(HIER, '.pruefung'))); fs.mkdirSync(AUS, { recursive: true });
const { chromium } = await import(pathToFileURL(path.join(arg('playwright'), 'index.mjs')).href);
const TYP = { '.html': 'text/html', '.json': 'application/json', '.md': 'text/markdown', '.png': 'image/png', '.jpg': 'image/jpeg', '.js': 'text/javascript', '.mjs': 'text/javascript' };

const server = http.createServer((q, a) => {
  const p = path.join(HIER, decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
  if (!p.startsWith(HIER) || !fs.existsSync(p)) { a.writeHead(404); return a.end(); }
  a.writeHead(200, { 'content-type': TYP[path.extname(p)] ?? 'application/octet-stream' }); fs.createReadStream(p).pipe(a);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const port = server.address().port;
const browser = await chromium.launch();
const bericht = [];
for (const [name, opts] of [['desktop-hell', { viewport: { width: 1440, height: 900 }, colorScheme: 'light' }], ['desktop-dunkel', { viewport: { width: 1440, height: 900 }, colorScheme: 'dark' }], ['handy', { viewport: { width: 390, height: 844 }, colorScheme: 'light', isMobile: true, hasTouch: true }]]) {
  const ctx = await browser.newContext({ ...opts, reducedMotion: 'reduce' });
  const seite = await ctx.newPage(); const fehler = [];
  seite.on('console', (m) => { if (m.type() === 'error') fehler.push(m.text()); });
  seite.on('pageerror', (e) => fehler.push(String(e)));
  await seite.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'networkidle' });
  await seite.waitForFunction(() => /Stand der Daten/.test(document.getElementById('stand')?.textContent ?? ''), null, { timeout: 15000 }).catch(() => fehler.push('Daten nicht geladen'));
  const ueberlaeufe = {};
  const zahlen = await seite.evaluate(() => ({ kacheln: document.querySelectorAll('.kachel-ue').length, artikel: document.querySelectorAll('.artkarte').length, dias: document.querySelectorAll('.dia').length,
    regale: document.querySelectorAll('.regal').length, entscheidungen: document.querySelectorAll('.entkarte').length, phasen: document.querySelectorAll('.phase').length,
    ueberlauf: document.documentElement.scrollWidth - innerWidth }));
  // start page, then every chapter by its address; record the page height to see how much scrolling is left
  const hoehe = {};
  for (const id of ['start', 'anfang', 'hintergrund', 'bilderbogen', 'chronik', 'galerie', 'plan', 'technik', 'werkstatt']) {
    await seite.evaluate((i) => { location.hash = i; }, id); await seite.waitForTimeout(350);
    if (await seite.evaluate((i) => i !== 'start' && document.getElementById(i)?.hidden, id)) continue;
    hoehe[id] = await seite.evaluate(() => Math.round(document.documentElement.scrollHeight / innerHeight * 10) / 10);
    ueberlaeufe[id] = await seite.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    await seite.screenshot({ path: path.join(AUS, `${name}-${id}.jpg`), quality: 70 });
  }
  await seite.evaluate(() => { location.hash = 'hintergrund'; }); await seite.waitForTimeout(300);
  await seite.evaluate(() => document.querySelector('.artkarte')?.click()); await seite.waitForTimeout(300);
  await seite.screenshot({ path: path.join(AUS, `${name}-dialog.jpg`), quality: 70 });
  bericht.push({ name, ...zahlen, bildschirme: hoehe, ueberlaeufe, fehler });
  await ctx.close();
}
await browser.close(); server.close();
console.log(JSON.stringify(bericht, null, 1));
