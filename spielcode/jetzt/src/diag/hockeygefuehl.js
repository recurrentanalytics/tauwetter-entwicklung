// Das Hockeygefühl in Zahlen (docs/hockey/PLAN.md, Stufe A): wie ein Skater antritt, ausrollt, bremst und Kurven fährt.
// Gemessen wird am echten Skater (src/world/skater.js) mit seinem echten update(), ohne Bild, ohne Gegner, in der Mitte
// der Fläche. Läuft unter Node (tests/hockey-gefuehl.test.mjs, tools/test/gefuehl.mjs) und im Labor (test.html?hockeylabor).

import { setzeSeed, hatSeed } from '../engine/rng.js';

const DT = 1 / 60;

/** A fresh skater at rest in the middle of the rink, facing right (+x). */
function neu(Skater, x = 0, y = 0) {
  const s = new Skater({ team: 'blazers', x, y, facing: 1 });
  s.stamina = 1; s.fatigue = 0;
  return s;
}

/** Run `s` for up to `sekunden` with the input `eingabe(s, t)`; stop early when `bis(s, t)` holds. Returns the time. */
function fahre(s, sekunden, eingabe, bis = () => false) {
  let t = 0;
  for (; t < sekunden; t += DT) {
    s.update(DT, eingabe(s, t));
    if (bis(s, t)) break;
  }
  return t;
}

/** Bring a skater to `tempo` m/s along +x (capped by `limit`, so it holds that speed). */
function aufTempo(Skater, SKATE, tempo, start) {
  const s = neu(Skater, start, 0), limit = Math.min(1, tempo / SKATE.maxSpeed);
  fahre(s, 3, () => ({ move: { x: 1, y: 0 }, limit }), (k) => Math.abs(k.speed - tempo) < 0.02);
  return s;
}

/**
 * The measurements. `Skater`, `SKATE` and `RINK` from the running game (so the browser lab measures what it plays).
 * Returns { antritt_s, ausrollen_m, stopp_m, wende: { [tempo]: { radius_m, tempoverlust } }, hoechst: SKATE.maxSpeed }.
 */
export function miss({ Skater, SKATE, RINK }) {
  // a fixed sequence while measuring (a slippery court can make a skater fall by chance): the same numbers every time
  const eigenerSeed = !hatSeed(); if (eigenerSeed) setzeSeed(1);
  try { return messe({ Skater, SKATE, RINK }); } finally { if (eigenerSeed) setzeSeed(null); }
}

function messe({ Skater, SKATE, RINK }) {
  const r = { hoechst: SKATE.maxSpeed }, x = -Math.min(20, RINK.length * 0.3); // (start well inside the boards: the Boni court is 25 m long)
  // 0 → 90 % of top speed, stick straight ahead
  { const s = neu(Skater, x, 0); r.antritt_s = runde(fahre(s, 3, () => ({ move: { x: 1, y: 0 } }), (k) => k.speed >= 0.9 * SKATE.maxSpeed)); }
  // from top speed, stick let go: how far it rolls until nearly still
  { const s = aufTempo(Skater, SKATE, SKATE.maxSpeed, x), x0 = s.pos.x; fahre(s, 6, () => ({}), (k) => k.speed < 0.3); r.ausrollen_m = runde(s.pos.x - x0); }
  // from top speed, stick hard back (the hockey stop, as far as the model has one): how far until nearly still
  { const s = aufTempo(Skater, SKATE, SKATE.maxSpeed, x), x0 = s.pos.x; fahre(s, 6, () => ({ move: { x: -1, y: 0 }, bremse: true }), (k) => k.speed < 0.3 || k.vel.x < 0); r.stopp_m = runde(s.pos.x - x0); }
  // a turn at a given speed: stick held at right angles to the way it goes, for a quarter of a second; the radius from
  // how much the way turned over the distance skated (1 / curvature), and how much speed the turn cost
  r.wende = {};
  for (const tempo of [3, 5, 7].filter((v) => v < SKATE.maxSpeed * 1.01)) {
    const s = aufTempo(Skater, SKATE, tempo, x), limit = Math.min(1, tempo / SKATE.maxSpeed);
    const w0 = Math.atan2(s.vel.y, s.vel.x), v0 = s.speed;
    let weg = 0;
    fahre(s, 0.25, (k) => { const w = Math.atan2(k.vel.y, k.vel.x); weg += k.speed * DT; return { move: { x: Math.cos(w + Math.PI / 2), y: Math.sin(w + Math.PI / 2) }, limit }; });
    const dw = Math.abs(Math.atan2(Math.sin(Math.atan2(s.vel.y, s.vel.x) - w0), Math.cos(Math.atan2(s.vel.y, s.vel.x) - w0)));
    r.wende[tempo] = { radius_m: runde(dw > 1e-4 ? weg / dw : Infinity), tempoverlust: runde(1 - s.speed / v0) };
  }
  return r;
}

const runde = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : x);
