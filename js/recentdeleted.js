// "Recently deleted": a project (or design) that is deleted, or overwritten by restoring an older version, keeps its
// previous copy here for 30 days, so it can be put back. Kept in localStorage (key pvm.deleted.v1) as
// [{ id, kind: 'video'|'photo', name, at, why: 'deleted'|'overwritten', data, entry? }], newest first. The data is
// the project itself, never the media. Pure helpers plus a small load/save (no DOM).

export const KEEP_DAYS = 30;
export const MAX_COPIES = 60; // shortcut: the newest 60 copies; a person who deletes more than that in 30 days loses the oldest
const KEY = 'pvm.deleted.v1';

/** Copies younger than KEEP_DAYS, newest first, at most MAX_COPIES. */
export function prune(list, now = Date.now()) {
  const oldest = now - KEEP_DAYS * 86400000;
  return (Array.isArray(list) ? list : [])
    .filter((x) => x && x.id && x.data && x.at >= oldest)
    .sort((a, b) => b.at - a.at)
    .slice(0, MAX_COPIES);
}

/** The list with one more copy in front (a second copy of the same project replaces the older one only when identical). */
export function add(list, item, now = Date.now()) {
  const copy = { ...item, at: item.at || now };
  const same = (x) => x.kind === copy.kind && x.id === copy.id && JSON.stringify(x.data) === JSON.stringify(copy.data);
  return prune([copy, ...list.filter((x) => !same(x))], now);
}

/** The key that names one copy in the list. */
export const keyOf = (x) => `${x.kind}:${x.id}:${x.at}`;

export function load(storage = globalThis.localStorage, now = Date.now()) {
  try {
    return prune(JSON.parse(storage.getItem(KEY)), now);
  } catch {
    return [];
  }
}
/** Save; false when the browser has no room (the oldest copies are dropped once and it tries again). */
export function save(list, storage = globalThis.localStorage) {
  for (const l of [list, list.slice(0, Math.max(1, Math.floor(list.length / 2)))]) {
    try {
      storage.setItem(KEY, JSON.stringify(l));
      return true;
    } catch {
      /* try fewer */
    }
  }
  return false;
}

/** Remember a copy now. Resolves true when it was kept. */
export function remember(item, storage = globalThis.localStorage, now = Date.now()) {
  return save(add(load(storage, now), item, now), storage);
}
export function forget(key, storage = globalThis.localStorage) {
  return save(load(storage).filter((x) => keyOf(x) !== key), storage);
}
