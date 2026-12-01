// The guard of the photographs of objects (tests/lib/photo_guard.mjs, data/curated/photo_guard.json).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compileGuard, guardViolations } from "./lib/photo_guard.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const guardJson = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "curated", "photo_guard.json"), "utf8"));
const g = compileGuard(guardJson);
const rules = (items) => guardViolations(items, g).map((v) => v.rule);

test("a photograph found only by nearness is forbidden", () => {
  assert.deepEqual(rules([{ id: "X1", ph: "File:Some view.jpg", phn: 1 }]), ["near-only"]);
});

test("a photograph named by a source is allowed", () => {
  assert.deepEqual(rules([{ id: "X2", ph: "File:Heroes Square monument.jpg" }]), []);
  assert.deepEqual(rules([{ id: "X3", ph: "" }, { id: "X4" }]), []);
});

test("a blocklisted pair is forbidden, the same file on another object is judged by the other rules", () => {
  const b = guardJson.blocklist[0];
  assert.deepEqual(rules([{ id: b.id, ph: b.file }]), ["blocklist"]);
  assert.deepEqual(rules([{ id: b.id + "_other", ph: b.file }]), ["deny-title"]);
});

test("the title of a file that names graffiti, protests or a bus is forbidden unless a person approved the pair", () => {
  for (const t of ["File:Tbilisi street art 3.jpg", "File:Protests on Rustaveli.jpg", "File:Bus no 5.jpg", "File:Mural in Sololaki.jpg"]) {
    assert.deepEqual(rules([{ id: "Y1", ph: t }]), ["deny-title"], t);
  }
  const a = guardJson.approved[0];
  assert.deepEqual(rules([{ id: a.id, ph: a.file }]), []);
});

test("an approved pair passes even when only the nearness says so", () => {
  const a = guardJson.approved[0];
  assert.deepEqual(rules([{ id: a.id, ph: a.file, phn: 1 }]), []);
});

test("the published layers pass the guard", () => {
  for (const f of ["sculptures", "plaques"]) {
    const d = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", f + ".json"), "utf8"));
    assert.deepEqual(guardViolations(d.items, g), [], f);
  }
});

test("the guard file has the three lists and every entry names its author and date", () => {
  assert.ok(Array.isArray(guardJson.deny_title_patterns) && guardJson.deny_title_patterns.length > 5);
  for (const e of [...guardJson.approved, ...guardJson.blocklist]) {
    assert.ok(e.id && e.file && e.by && /^\d{4}-\d{2}-\d{2}$/.test(e.date), JSON.stringify(e).slice(0, 80));
  }
});
