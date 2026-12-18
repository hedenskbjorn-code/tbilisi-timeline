// The pure helpers of the navigation (site/js/nav.js): the year to open an object in, the stable id of an event, the kept row of the search.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fitYear, fromYear, evKey, eventById, rowKey, keepIndex } from "../site/js/nav.js";

test("fitYear: a valid year is kept, before the start the start, from the end on the last year it stood", () => {
  assert.equal(fitYear(1950, 1936, 1989), 1950);          // inside [y0, y1)
  assert.equal(fitYear(1900, 1936, 1989), 1936);          // before the start
  assert.equal(fitYear(2026, 1936, 1989), 1988);          // after the removal: the last year with it (Kirov KAW_168 from 2026)
  assert.equal(fitYear(1989, 1936, 1989), 1988);          // the removal year itself is already without it
  assert.equal(fitYear(2026, 1936, null), 2026);          // never removed
  assert.equal(fitYear(1950, null, 1989), 1950);
  assert.equal(fitYear(2026, null, 1989), 1988);
  assert.equal(fitYear(1950, null, null), 1950);
  assert.equal(fitYear(2026, 1990, 1990), 1990, "an end not after the start (data defect): the start, never before it");
});

test("fromYear: an object without a date is opened at the end of the scale, a dated one not before its start", () => {
  assert.equal(fromYear(1950, { undated: true, from: 1887 }, 2026), 2026);
  assert.equal(fromYear(1950, { from: 1887 }, 2026), 1950);
  assert.equal(fromYear(1800, { from: 1887 }, 2026), 1887);
});

test("evKey: stable, tells two events of one year apart, equal to the ids of the search index (made by Python)", () => {
  const events = JSON.parse(fs.readFileSync(new URL("../site/data/history_events.json", import.meta.url), "utf8")).events;
  const idx = JSON.parse(fs.readFileSync(new URL("../site/data/search_index.json", import.meta.url), "utf8")).filter((d) => d.id.startsWith("e:"));
  assert.deepEqual(events.map((e) => "e:" + evKey(e)), idx.map((d) => d.id));
  assert.equal(new Set(events.map(evKey)).size, events.length, "unique");
  assert.notEqual(evKey({ year: 1900, en: "A" }), evKey({ year: 1900, en: "B" }));
  assert.equal(evKey({ year: 1900, en: "A" }), evKey({ year: 1900, en: "A" }));
});

test("eventById: by the stable id after a reorder, by a plain number as the old link, unknown gives undefined", () => {
  const a = { year: 1900, en: "First" }, b = { year: 1900, en: "Second" }, c = { year: 1901, en: "Third" };
  const list = [a, b, c];
  assert.equal(eventById(list, evKey(b)), b);
  assert.equal(eventById([...list].reverse(), evKey(b)), b, "reordered");
  assert.equal(eventById(list, "1"), b, "an old numeric link");
  assert.equal(eventById(list, "1900-nope"), undefined);
  const more = [...list, { year: 1902, en: "Fourth" }];                       // the same array object may grow: the map is rebuilt
  list.push(more[3]);
  assert.equal(eventById(list, evKey(more[3])), more[3]);
});

test("rowKey and keepIndex: one object has the same key across indexes and distinct objects keep distinct keys", () => {
  const building = (id) => ({ kind: "o", f: { properties: { id, name: "House" } } });
  assert.equal(rowKey(building(42)), rowKey({ kind: "msx", doc: { id: "o:42" } }));
  assert.notEqual(rowKey(building(42)), rowKey(building(43)));
  const keys = ["A", "B", "C"];
  assert.equal(keepIndex("C", keys), 2);
  assert.equal(keepIndex("Z", keys), -1);
  assert.equal(keepIndex(null, keys), -1);
});

test("published event IDs and legacy numeric aliases survive editing and reordering", () => {
  const first = { year: 1900, en: "Edited translation", id: "1900-original", legacyIndex: 0 };
  const second = { year: 1900, en: "Second", id: "1900-second", legacyIndex: 1 };
  assert.equal(evKey(first), "1900-original");
  assert.equal(eventById([second, first], "0"), first);
  assert.equal(eventById([second, first], "1900-original"), first);
});
