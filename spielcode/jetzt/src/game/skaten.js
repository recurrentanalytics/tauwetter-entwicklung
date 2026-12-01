// Das Skaten (docs/hockey/PLAN.md, Stufe B): wie eine Skaterin auf Rollen fährt, rein und ohne Bild. Der Skater
// des Spiels (src/world/skater.js) und, ab Stufe C, die Figur in der Welt rufen es mit ihren Werten (src/config.js).
//
// Langsam stößt man sich in jede Richtung ab. Schnell fährt man auf den Kanten: Die Fahrtrichtung dreht nur so
// schnell, wie die Kurve es bei diesem Tempo zulässt (langsam eng, schnell weit), und eine Kurve kostet wenig
// Tempo. Gehaltene Kurven geben mit jedem Übersetzschritt etwas Schub. Stick gegen die Fahrt (über 120°) oder die
// Bremstaste: Hockey-Stopp, kräftig, und danach ein schneller Antritt. Ohne Stick rollt man aus.

/** Wrap an angle into (−π, π]. */
const winkel = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const klemme = (x, a, b) => Math.max(a, Math.min(b, x));

/** Above this share of a full reversal the stick means „stop“ rather than „turn“ (cos 120°). */
export const STOPP_AB = -0.5;

/**
 * One step. `s`: { vel: {x, y}, stoppT?, antrittT? } (changed in place). `e`: { move: {x, y} (length ≤ 1), bremse,
 * max (m/s, already with sprint, fatigue, puck, surface) }. `W`: the place's values (SKATE). `B`: the surface (SURF).
 * Returns { stoppt (a hockey stop is on), quer (how hard it turns, 0 … 1), schub (a crossover push this step) }.
 */
export function skate(s, e, dt, W, B) {
  const m = e.move ?? { x: 0, y: 0 }, mlen = Math.hypot(m.x, m.y);
  let sp = Math.hypot(s.vel.x, s.vel.y);
  s.antrittT = Math.max(0, (s.antrittT ?? 0) - dt);
  const r = { stoppt: false, quer: 0, schub: false };
  const ux = sp > 1e-6 ? s.vel.x / sp : 0, uy = sp > 1e-6 ? s.vel.y / sp : 0;
  const gegen = mlen > 0.05 && sp > 1e-6 ? (m.x * ux + m.y * uy) / mlen : 1; // cos of the angle between stick and way

  // ---- the hockey stop: hard, straight along the way it goes, until nearly still
  if (sp > W.stoppBis && (e.bremse || (mlen > 0.5 && gegen < STOPP_AB))) {
    const neu = Math.max(0, sp - W.stopp * B.brake * Math.min(1, B.grip) ** 0.5 * dt); // (edges bite less on snow, ice, wet)
    s.vel.x = ux * neu; s.vel.y = uy * neu;
    s.stoppT = 0.15; s.antrittT = 0.35;
    r.stoppt = true;
    return r;
  }
  if (e.bremse && mlen <= 0.05) { s.vel.x *= Math.exp(-W.stopp * 0.5 * dt); s.vel.y *= Math.exp(-W.stopp * 0.5 * dt); return r; } // (slow and braking: it stands)

  if (mlen > 0.05) {
    const wx = m.x / mlen, wy = m.y / mlen;
    const antritt = W.accel * B.accel * (s.antrittT > 0 ? 1.3 : 1);
    // pushing off: at low speed into any direction, as before (the free part)
    const fx = s.vel.x + m.x * antritt * dt, fy = s.vel.y + m.y * antritt * dt;
    const along = fx * wx + fy * wy, g = Math.exp(-W.grip * B.grip * dt);
    const freiX = along * wx + (fx - along * wx) * g, freiY = along * wy + (fy - along * wy) * g;
    // on the edges: the way turns towards the stick at most as fast as this speed allows, the speed stays (a little
    // less in a hard turn), and the push goes along the way, as much as the stick points along it
    const anteil = klemme((sp - W.kanteAb) / W.kanteBreite, 0, 1);
    if (anteil > 0) {
      const weg = Math.atan2(uy, ux), soll = Math.atan2(wy, wx), d = winkel(soll - weg);
      const rate = W.kurveLangsam + (W.kurveSchnell - W.kurveLangsam) * klemme(sp / W.maxSpeed, 0, 1);
      const dreh = klemme(d, -rate * B.grip ** 0.5 * dt, rate * B.grip ** 0.5 * dt);
      const neuWeg = weg + dreh, quer = Math.abs(d) / Math.PI;
      let v = sp * (1 - W.kurvenVerlust * Math.abs(dreh));
      v += antritt * mlen * Math.max(0, Math.cos(d)) * dt;
      // crossovers: a held turn (the stick well off the way) pushes along it, up to top speed
      if (Math.abs(d) > 0.25 && Math.abs(d) < 2.1 && v < e.max) { v += W.uebersetzen * B.accel * mlen * dt; r.schub = true; }
      const kx = Math.cos(neuWeg) * v, ky = Math.sin(neuWeg) * v;
      s.vel.x = freiX + (kx - freiX) * anteil;
      s.vel.y = freiY + (ky - freiY) * anteil;
      r.quer = quer;
    } else { s.vel.x = freiX; s.vel.y = freiY; }
  }
  // rolling: a little with the stick, more without
  const drag = mlen > 0.05 ? W.glideDrag * B.glide : W.brakeDrag * B.brake, k = Math.exp(-drag * dt);
  s.vel.x *= k; s.vel.y *= k;
  sp = Math.hypot(s.vel.x, s.vel.y);
  if (sp > e.max) { const ziel = Math.max(e.max, sp - 12 * dt); s.vel.x *= ziel / sp; s.vel.y *= ziel / sp; }
  return r;
}
