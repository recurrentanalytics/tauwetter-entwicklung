// Der Zufall des Spielablaufs (Würfe, Abpraller, Fouls, KI-Entscheidungen). Ohne Seed ist er Math.random, mit Seed
// (setzeSeed) eine feste Folge (mulberry32): dieselbe Partie, derselbe Verlauf, für Tests, Messungen und das Labor.
// Optik (Partikel, Blinzeln, Töne) bleibt beim freien Math.random.

let zustand = null;

/** A number in [0, 1): the seeded sequence if a seed is set, else Math.random. */
export function zufall() {
  if (zustand === null) return Math.random();
  zustand = (zustand + 0x6D2B79F5) | 0;
  let t = Math.imul(zustand ^ (zustand >>> 15), 1 | zustand);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Fix the sequence (an integer), or go back to Math.random (null). */
export function setzeSeed(n) { zustand = n === null || n === undefined ? null : n | 0; }

/** Whether a seed is set. */
export const hatSeed = () => zustand !== null;
