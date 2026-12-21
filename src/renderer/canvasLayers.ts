// Cached 2D canvases can lose their pixels while retaining their size, key
// and JS identity. Discard only derived artwork, never the source images,
// game state, camera or animation clocks. Each layer repaints on first use.
const resets: Array<() => void> = [];
let generation = 0;

/** Register once at module scope. Never retain a particular shift or canvas. */
export function onLayerReset(reset: () => void) {
  resets.push(reset);
}

export function invalidateCanvasLayers() {
  generation++;
  for (const reset of resets) reset();
}

export function createLayerCanvas() {
  const canvas = document.createElement('canvas');
  const created = generation;
  const discard = () => {
    // A single graphics reset can notify every old layer, even after
    // replacements have been built. Only the first notification counts.
    if (created === generation) invalidateCanvasLayers();
  };
  canvas.addEventListener?.('contextlost', discard);
  canvas.addEventListener?.('contextrestored', discard);
  return canvas;
}
