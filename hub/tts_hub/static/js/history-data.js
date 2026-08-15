// Page merging for the History list. Kept free of DOM and framework imports
// so the ordering rules can be tested directly.

/** Append the next page, ignoring rows already on screen. */
export function appendPage(loaded, items) {
  const seen = new Set(loaded.map(r => r.id));
  return [...loaded, ...items.filter(r => !seen.has(r.id))];
}

/**
 * Fold a freshly fetched first page into the list without discarding the
 * pages the user already loaded: new generations arrive on top, rows still
 * present are refreshed in place, and everything below is left alone.
 */
export function mergeNewest(loaded, items) {
  const fresh = new Set(items.map(r => r.id));
  return [...items, ...loaded.filter(r => !fresh.has(r.id))];
}

/** How many rows exist on the server that are not on screen yet. */
export const remaining = (total, loadedCount) => Math.max(0, total - loadedCount);
