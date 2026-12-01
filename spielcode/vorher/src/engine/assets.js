// Art assets from assets/manifest.json (see docs/art/README.md).
// They load in the background: until an asset has arrived, and wherever none exists,
// the game keeps drawing its built-in code-drawn sprite.
//
// Only assets the project owner has approved (`approved` in the manifest) are used.
// Open the game with ?preview=art to see the ones still waiting for approval as well.

const loaded = new Map();

/** A loaded asset ({ ...manifest entry, img }) or null. */
export function asset(id) {
  return loaded.get(id) ?? null;
}

let manifestDa = null;
/** The manifest, asked for at the server once per page (it carries measures the code relies on: hands, colours). */
const holeManifest = (base) => (manifestDa ??= fetch(`${base}manifest.json`, { cache: 'no-cache' }).then((res) => (res.ok ? res.json() : null)).catch(() => null));
const darf = (entry) => entry.approved || new URLSearchParams(globalThis.location?.search ?? '').get('preview') === 'art';
const ladeBild = (entry, base) => (loaded.has(entry.id) ? Promise.resolve() : new Promise((done) => {
  const img = new Image();
  // unpacked in the background before it counts as there: else the first frame that draws it unpacks it, on a phone
  // a frame of 100 ms and more (measured at the first face-off in the Three.js probe)
  img.onload = () => { (img.decode ? img.decode().catch(() => {}) : Promise.resolve()).then(() => { loaded.set(entry.id, { ...entry, img }); done(); }); };
  img.onerror = done; // a missing file just leaves the built-in sprite in place
  img.src = base + entry.file;
}));

/**
 * Load these assets now and say when they are there (or cannot be had): the match waits for its figures with
 * this, so the code-drawn ones never flash up first.
 */
export async function loadFirst(ids, base = 'assets/') {
  const manifest = await holeManifest(base);
  await Promise.all((manifest?.assets ?? []).filter((entry) => ids.includes(entry.id) && darf(entry)).map((entry) => ladeBild(entry, base)));
}

export async function loadAssets(base = 'assets/') {
  const manifest = await holeManifest(base);
  if (!manifest) return; // no asset library: built-in sprites only
  await Promise.all(manifest.assets.filter(darf).map((entry) => ladeBild(entry, base)));
}
