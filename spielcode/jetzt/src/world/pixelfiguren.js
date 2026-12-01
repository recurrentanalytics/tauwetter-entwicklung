// Skaters and goalies from the art library (assets/characters/hockey/, built by tools/assets/hockeyfiguren.mjs):
// the same drawn kid for every team, dressed by swapping colours. One strip holds one frame per pose; the manifest
// entry says which frame stands for which pose, which colours belong to which part of the kit, and where the hand
// and the head are in every frame.
//
// The match keeps its code-drawn figures (figures.js) until the strip has loaded, and for good if it is missing
// (the owner approved both strips on 2026-11-29).
import { asset } from '../engine/assets.js';

/** Layer pixels per sprite pixel: one sprite pixel is one pixel of the rink art (config.js → RES). */
export const MASS = 2;

export const FELD = 'character.hockey.feld';
export const TORWART = 'character.hockey.torwart';

const HAUT = ['#f6c9a4', '#e0a77f', '#a86f4c'];
const FELL = '#8a5a34', BORSTEN = '#5e3b20', SCHNAUZE = '#e8b48f', HAUER = '#fff3dc', GRAU = '#c8c2b8', BRILLE = '#3c3550', GLAS = '#dcecf8';

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

function hsl(h) {
  const [r, g, b] = rgb(h).map((v) => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
  if (!d) return [0, 0, l];
  const t = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(t * 60 + 360) % 360, d / (1 - Math.abs(2 * l - 1)), l];
}
function ausHsl([h, s, l]) {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

/** What every part of the kit wears for a team and a player's look: part → '#rrggbb'. */
export function zielfarben(team, look = {}) {
  const tier = look.kind === 'boar';
  return {
    trikot: team.main, helm: team.helmet, streifen: team.stripe ?? team.trim, saum: team.trim, hose: team.pants,
    handschuh: team.shade,
    haut: tier ? FELL : HAUT[(look.skin ?? 0) % HAUT.length],
    haar: tier ? BORSTEN : look.kind === 'bald' ? GRAU : look.hair ?? '#5a3b2e',
  };
}

/**
 * The colour swap for a team: colour of the strip → colour on the court. A part's first colour (its main shade)
 * becomes the team's colour; the part's other shades keep their distance to it in lightness and saturation, so the
 * shading stays as drawn (a highlight is at most 1.6 times as light as the base).
 */
export function kleidung(teile, team, look = {}) {
  const ziel = zielfarben(team, look), karte = new Map();
  for (const [teil, farben] of Object.entries(teile ?? {})) {
    if (!ziel[teil] || !farben.length) continue;
    const z = hsl(ziel[teil]), haupt = hsl(farben[0]);
    for (const f of farben) {
      const q = hsl(f);
      const l = Math.min(0.96, Math.max(0.05, z[2] * Math.min(1.6, Math.max(0.4, q[2] / Math.max(0.05, haupt[2])))));
      const s = Math.min(1, z[1] * Math.min(1.4, q[1] / Math.max(0.05, haupt[1])));
      karte.set(f, hex(ausHsl([z[0], s, l])));
    }
  }
  return karte;
}

/** A strip's pixels (RGBA) in a team's colours; pixels of no part stay as drawn. */
export function einfaerben(daten, karte) {
  const aus = new Uint8ClampedArray(daten), merke = new Map();
  for (let i = 0; i < aus.length; i += 4) {
    if (!aus[i + 3]) continue;
    const k = (aus[i] << 16) | (aus[i + 1] << 8) | aus[i + 2];
    let zu = merke.get(k);
    if (zu === undefined) { const h = karte.get(hex([aus[i], aus[i + 1], aus[i + 2]])); zu = h ? rgb(h) : null; merke.set(k, zu); }
    if (zu) { aus[i] = zu[0]; aus[i + 1] = zu[1]; aus[i + 2] = zu[2]; }
  }
  return aus;
}

/** Is the frame seen from the side (one eye, near the front of the face)? */
const seitlich = (b) => !!b.augen?.length && b.augen.every((a) => a[0] === b.augen[0][0]) && b.gesicht && b.augen[0][0] >= b.gesicht[2] - 3;

/**
 * What a look adds to the drawn kid, frame by frame, as pixels to set: [x, y, '#rrggbb'] in strip pixels.
 * Bonny the boar gets a snout, a tusk and an ear above the helmet; a Borsti wears glasses.
 * `deckt(x, y)` says whether the strip has a pixel there.
 */
export function zutaten(eintrag, look, deckt, umriss = '#270c03') {
  const aus = [], Z = eintrag.frame.w;
  if (look.kind !== 'boar' && look.kind !== 'bald') return aus;
  eintrag.bilder.forEach((b, f) => {
    const x0 = f * Z, set = (x, y, farbe) => { if (x >= 0 && x < Z && y >= 0 && y < eintrag.frame.h) aus.push([x0 + x, y, farbe]); };
    const tier = look.kind === 'boar';
    // an ear on the back of the helmet: an outlined point with fur in it
    if (tier && !eintrag.liegt?.includes(f) && b.kopf) {
      const ex = b.kopf[0] + 3;
      let ey = 0; while (ey < eintrag.frame.h && !deckt(x0 + ex, ey)) ey++;
      if (ey >= 4 && ey < eintrag.frame.h) {
        set(ex, ey - 3, umriss);
        set(ex - 1, ey - 2, umriss); set(ex, ey - 2, FELL); set(ex + 1, ey - 2, umriss);
        set(ex - 1, ey - 1, umriss); set(ex, ey - 1, FELL); set(ex + 1, ey - 1, SCHNAUZE); set(ex + 2, ey - 1, umriss);
      }
    }
    if (!b.augen?.length || !b.gesicht) return;
    if (!seitlich(b)) {
      // seen from the front (cheering): the snout sits between the eyes
      if (!tier) return;
      const mx = Math.round((b.gesicht[0] + b.gesicht[2]) / 2), y = b.gesicht[1] + 2;
      for (let dx = -1; dx <= 1; dx++) { set(mx + dx, y, SCHNAUZE); set(mx + dx, y + 1, dx ? BORSTEN : SCHNAUZE); }
      return;
    }
    const ax = b.augen[0][0], ay0 = Math.min(...b.augen.map((a) => a[1])), ay1 = Math.max(...b.augen.map((a) => a[1]));
    if (!tier) {
      // round glasses: a light lens on both sides of the eye, the temple running back to the ear
      for (const y of [ay0, ay1]) { set(ax + 1, y, GLAS); set(ax - 1, y, GLAS); }
      set(ax - 2, ay0, BRILLE); set(ax - 3, ay0, BRILLE);
      return;
    }
    // a snout that sticks out in front of the face, with its own outline, and a tusk under it
    const vorn = b.gesicht[2], y = ay1 + 1;
    set(vorn, y, SCHNAUZE); set(vorn + 1, y, SCHNAUZE); set(vorn, y + 1, SCHNAUZE); set(vorn + 1, y + 1, BORSTEN);
    set(vorn + 2, y, umriss); set(vorn + 2, y + 1, umriss); set(vorn + 1, y - 1, umriss); set(vorn + 1, y + 2, umriss);
    if (y + 2 <= b.gesicht[3]) set(vorn - 1, y + 2, HAUER);
  });
  return aus;
}

/** Layer-pixel geometry of one frame: anchor, hand, head, as the match's draw code wants them. */
export function bildmasse(eintrag, f) {
  const b = eintrag.bilder[f], A = eintrag.anchor, K = MASS, Z = eintrag.frame.w;
  const p = (x, y) => ({ x: (x + 0.5 - A.x) * K, y: (y + 0.5 - A.y) * K });
  const aus = { w: Z * K, h: eintrag.frame.h * K, ax: A.x * K, ay: A.y * K, headTop: (b.oben - A.y) * K, top: null, num: null, pixel: true, liegt: !!eintrag.liegt?.includes(f) };
  aus.hand = b.hand ? p(b.hand[0], b.hand[1]) : { x: 6 * K, y: -11 * K };
  if (b.kopf) aus.kopf = p((b.kopf[0] + b.kopf[1]) / 2, (b.oben + b.kopf[2]) / 2);
  if (b.kelle) aus.kelle = { x: b.kelle[0] + 0.5 - A.x, y: b.kelle[1] - A.y };   // the blocker hand, in sprite pixels from the anchor
  return aus;
}

/** The goalie's stick, in sprite pixels: length from the hand to the heel, the butt end above the hand, the blade. */
export const KELLE = { laenge: 17, ende: 3, blatt: 6, schraeg: [0.5, 0.866], breit: 0.6, hand: { x: -7.5, y: -13 } };

/**
 * Where the goalie's stick runs for a frame, in sprite pixels from the anchor, facing right: one straight line from
 * the butt end through the blocker hand to the heel, then the blade forward. With the hand near the ground the heel
 * stands on it (y 0); with the blocker up for a save the stick comes up with it. The lower part (KELLE.breit of the
 * way to the heel) is the wide paddle.
 */
export function kelle(hand) {
  const tief = -hand.y, L = KELLE.laenge, amBoden = tief <= L;
  const ferse = amBoden ? { x: hand.x + Math.sqrt(Math.max(0, L * L - tief * tief)), y: 0 } : { x: hand.x + KELLE.schraeg[0] * L, y: hand.y + KELLE.schraeg[1] * L };
  const l = Math.hypot(ferse.x - hand.x, ferse.y - hand.y) || 1, ux = (ferse.x - hand.x) / l, uy = (ferse.y - hand.y) / l;
  return { amBoden, ende: { x: hand.x - ux * KELLE.ende, y: hand.y - uy * KELLE.ende }, hand, ferse,
    paddel: { x: hand.x + ux * l * (1 - KELLE.breit), y: hand.y + uy * l * (1 - KELLE.breit) }, spitze: { x: ferse.x + KELLE.blatt, y: ferse.y } };
}

/** Which frame of the strip shows a pose (stride3 → the fourth of the stride frames). */
export function bildFuer(posen, pose) {
  if (pose in posen) return [].concat(posen[pose])[0];
  const m = /^([a-z]+)(\d+)$/i.exec(pose), reihe = m && posen[m[1]];
  if (Array.isArray(reihe)) return reihe[Number(m[2]) % reihe.length];
  return [].concat(posen.glide ?? posen.stance ?? 0)[0];
}

// ------------------------------------------------------------------ in the browser

const leinwand = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

/** The strip dressed for a team and look: a canvas in sprite pixels, plus the colours used. */
function streifen(a, team, look) {
  const c = leinwand(a.img.width, a.img.height), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(a.img, 0, 0);
  const roh = g.getImageData(0, 0, c.width, c.height), karte = kleidung(a.teile, team, look);
  const d = einfaerben(roh.data, karte);
  const deckt = (x, y) => roh.data[(y * c.width + x) * 4 + 3] > 0;
  for (const [x, y, farbe] of zutaten(a, look, deckt)) { const [r, gr, b] = rgb(farbe), i = (y * c.width + x) * 4; d[i] = r; d[i + 1] = gr; d[i + 2] = b; d[i + 3] = 255; }
  g.putImageData(new ImageData(d, c.width, c.height), 0, 0);
  const lid = karte.get(a.teile.haut?.[1] ?? '') ?? karte.get(a.teile.haut?.[0] ?? '') ?? '#d89a78';
  return { c, lid };
}

/** One frame, enlarged with hard pixels, facing right and left. */
function schneide(a, quelle, f, blinzelt, lid) {
  const Z = a.frame.w, H = a.frame.h, K = MASS;
  const klein = leinwand(Z, H), k = klein.getContext('2d');
  k.drawImage(quelle, f * Z, 0, Z, H, 0, 0, Z, H);
  if (blinzelt) { k.fillStyle = lid; for (const [x, y] of a.bilder[f].augen ?? []) k.fillRect(x, y, 1, 1); }
  const gross = (spiegeln) => {
    const c = leinwand(Z * K, H * K), g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    if (spiegeln) { g.translate(c.width, 0); g.scale(-1, 1); }
    g.drawImage(klein, 0, 0, Z * K, H * K);
    return c;
  };
  return { right: gross(false), left: gross(true) };
}

const felder = new Map(), tore = new Map();

/** A skater's frames from the art library, or null while the strip is not there (the code-drawn figure plays). */
export function pixelFeld(team, look = {}) {
  const a = asset(FELD);
  if (!a?.posen || !a.teile) return null;
  const key = `${team.key}|${look.kind ?? 'human'}|${look.hair ?? ''}|${look.skin ?? 0}`;
  let s = felder.get(key);
  if (s) return s;
  const { c, lid } = streifen(a, team, look), bilder = new Map();
  s = {
    frame(pose, mood = 'normal') {
      const f = bildFuer(a.posen, pose), blinzelt = mood === 'blink', k = f * 2 + (blinzelt ? 1 : 0);
      let b = bilder.get(k);
      if (!b) { b = { ...schneide(a, c, f, blinzelt, lid), ...bildmasse(a, f) }; bilder.set(k, b); }
      return b;
    },
  };
  felder.set(key, s);
  return s;
}

/** A goalie's frames from the art library (pose → { right, left, w, ax, ay }), or null. */
export function pixelTorwart(team) {
  const a = asset(TORWART);
  if (!a?.posen || !a.teile) return null;
  let s = tore.get(team.key);
  if (s) return s;
  const { c, lid } = streifen(a, team, {});
  s = {};
  // (a manifest from before the stick was measured has no blocker hand: the goalie holds the stick where the stance has it)
  for (const pose of Object.keys(a.posen)) { const f = bildFuer(a.posen, pose), m = bildmasse(a, f); s[pose] = { ...schneide(a, c, f, false, lid), ...m, kelle: m.kelle ?? KELLE.hand }; }
  tore.set(team.key, s);
  return s;
}
