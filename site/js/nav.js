// Pure helpers of the navigation (opening an object by a link or from the search). No page, no map: they are tested alone in tests/nav.test.mjs
// and used by app.js, so the rules of the year, the id of an event and the kept row of the search live in one place.

// The year to open an object in. `cur` is the year now, y0 the first year of the object (or null), y1 the first year WITHOUT it (or null).
// A valid year is kept; before the start the start is taken; from the end on the last year it stood (y1 - 1), but never before the start.
export function fitYear(cur, y0, y1) {
  const has0 = y0 != null && Number.isFinite(y0), has1 = y1 != null && Number.isFinite(y1);
  let y = has0 ? Math.max(cur, y0) : cur;
  if (has1 && y >= y1) y = Math.max(y1 - 1, has0 ? y0 : -Infinity);
  return y;
}

// The year to open an institution in (science, education, museum): not earlier than its start; an object without a date is on the map only at the end of the scale.
export const fromYear = (cur, c, MAX) => (c.undated ? MAX : Math.max(cur, c.from));

// Legacy keys preserve links from the releases before events had stored IDs.
export function evKey(ev) {
  return ev.id || legacyEventKey(ev);
}

function legacyEventKey(ev) {
  let h = 0x811c9dc5;
  const s = String(ev.en || ev.ru || "");
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return ev.year + "-" + h.toString(36);
}

// The event of an id; a plain number is an old link (position in the file). The map of ids is kept per array and rebuilt when its length changes.
const evCache = new WeakMap();
export function eventById(events, id) {
  if (/^\d+$/.test(id)) {
    return events.some((event) => event.legacyIndex != null)
      ? events.find((event) => event.legacyIndex === +id)
      : events[+id];
  }
  let m = evCache.get(events);
  if (!m || m.size !== events.length) { m = new Map(events.map((e) => [evKey(e), e])); evCache.set(events, m); }
  return m.get(id);
}

export function objectRef(ref) {
  return /^\d+$/.test(ref) ? `o:${ref}` : ref;
}

export function rowKey(row) {
  const { kind } = row;
  if (kind === "msx") return objectRef(row.doc.id);
  if (kind === "y") return `year:${row.year}`;
  if (kind === "u") return `u:${row.u.id}`;
  if (kind === "e") return `e:${evKey(row.ev)}`;
  if (kind === "o" || kind === "m") return `${kind === "o" ? "o" : "ms"}:${row.f.properties.id}`;
  if (kind === "ls") return `ls:${row.f.properties._lid ?? row.f.id}`;
  if (kind === "r") return `rl:${row.r.id}`;
  if (kind === "t") return `st:${row.st.geom || row.st.now.en}`;
  const prefix = { s: "sc", d: "ed", mu: "mu", p: "pl", mt: "mt", q: "pq", k: row.key2 === "mod" ? "md" : "mn" }[kind];
  return prefix ? `${prefix}:${row.c.id}` : null;
}

// The place of the row the person had moved to after the list was drawn again for the same query; -1 when it is gone (then the first row is selected).
export const keepIndex = (prevKey, keys) => (prevKey == null ? -1 : keys.indexOf(prevKey));
