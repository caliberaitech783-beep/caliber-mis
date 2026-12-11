// Which scan entry is being opened. Opening one is a whole read that can take up
// to a minute while the server is busy, so the screen marks the pressed box at
// once, takes no second read for it, and gives up the read of an entry the user
// has moved away from (11 Dec 2026, Sasti OC: the boxes seemed not to click).

/** Starts opening an entry (or none): the read of another entry is given up. */
export function beginEntryOpen(ref, id) {
  const prior = ref.current;
  if (prior && prior.id !== id) prior.controller.abort();
  ref.current = id ? {id, controller: prior?.id === id ? prior.controller : new AbortController()} : null;
  return ref.current;
}

/** True when this open is still the latest one, so the "Opening…" mark may go. */
export function endEntryOpen(ref, open) {
  if (ref.current !== open) return false;
  ref.current = null;
  return true;
}

/** The entry the screen is on: the one being opened, else the one on screen. */
export const openingOrOpenEntry = (ref, openId) => ref.current?.id || openId;
