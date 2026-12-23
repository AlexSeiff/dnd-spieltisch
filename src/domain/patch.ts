/**
 * Changes between two versions of a JSON value. List entries with an id are followed
 * by id instead of by position, so a change can be taken back even after others were made.
 */
type Key = string | { id: string };
export interface Patch {
  path: Key[];
  before: unknown;
  after: unknown;
  /** Position of a removed list entry. */
  index?: number;
}
type Obj = Record<string, unknown>;
type Entry = { id: string };
const isObject = (x: unknown): x is Obj =>
  typeof x === "object" && x !== null && !Array.isArray(x);
const isEntryList = (x: unknown): x is Entry[] =>
  Array.isArray(x) &&
  x.every((e) => isObject(e) && typeof e.id === "string") &&
  new Set(x.map((e) => e.id)).size === x.length;

export function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (!isObject(a) || !isObject(b)) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((k) => same(a[k], b[k]));
}

export function diff(before: unknown, after: unknown, path: Key[] = []): Patch[] {
  if (Object.is(before, after)) return [];
  if (isObject(before) && isObject(after))
    return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap(
      (key) => diff(before[key], after[key], [...path, key]),
    );
  if (isEntryList(before) && isEntryList(after)) {
    const old = new Map(before.map((e) => [e.id, e])),
      now = new Map(after.map((e) => [e.id, e]));
    const order = (list: Entry[], other: Map<string, Entry>) =>
      list.filter((e) => other.has(e.id)).map((e) => e.id);
    if (same(order(before, now), order(after, old)))
      return [
        ...before.flatMap((e, index): Patch[] =>
          now.has(e.id)
            ? diff(e, now.get(e.id), [...path, { id: e.id }])
            : [
                {
                  path: [...path, { id: e.id }],
                  before: e,
                  after: undefined,
                  index,
                },
              ],
        ),
        ...after
          .filter((e) => !old.has(e.id))
          .map((e) => ({
            path: [...path, { id: e.id }],
            before: undefined,
            after: e,
          })),
      ];
  }
  return same(before, after) ? [] : [{ path, before, after }];
}

const CONFLICT = Symbol("conflict");
function revertAt(value: unknown, patch: Patch, depth: number): unknown {
  if (depth === patch.path.length)
    return same(value, patch.after) ? patch.before : CONFLICT;
  const key = patch.path[depth];
  if (typeof key === "string") {
    if (!isObject(value)) return CONFLICT;
    const child = revertAt(value[key], patch, depth + 1);
    if (child === CONFLICT) return CONFLICT;
    const next = { ...value };
    if (child === undefined) delete next[key];
    else next[key] = child;
    return next;
  }
  if (!Array.isArray(value)) return CONFLICT;
  const at = value.findIndex((e) => isObject(e) && e.id === key.id);
  const child = revertAt(at < 0 ? undefined : value[at], patch, depth + 1);
  if (child === CONFLICT) return CONFLICT;
  const next = [...value];
  if (at < 0) next.splice(patch.index ?? next.length, 0, child);
  else if (child === undefined) next.splice(at, 1);
  else next[at] = child;
  return next;
}

/** Takes all patches back, or returns null if one of the values has changed since. */
export function revert<T>(value: T, patches: Patch[]): T | null {
  let next: unknown = value;
  for (const patch of patches) {
    next = revertAt(next, patch, 0);
    if (next === CONFLICT) return null;
  }
  return next as T;
}

/** Joins two successive changes into one, or returns null if they cannot be joined. */
export function join(first: Patch[], second: Patch[]): Patch[] | null {
  const key = (p: Patch) => JSON.stringify(p.path);
  const later = new Map(second.map((p) => [key(p), p]));
  if (
    first.length !== second.length ||
    !first.every((p) => later.has(key(p)) && p.index === undefined)
  )
    return null;
  return first.map((p) => ({ ...p, after: later.get(key(p))!.after }));
}
