// Fixes of the audit of 2026-12-18: a link / a search hit of a monument with an end year opens in a year when it stood (BUG-01); a failed lazy file is not remembered as "empty" (BUG-04);
// the start does not stop when plans.json or monuments.json fail (BUG-07).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer, launch, openPage, waitReady, DATA } from "./helpers.mjs";

let server, browser;
test.before(async () => { server = await startServer(); browser = await launch(); });
test.after(async () => { await browser.close(); server.srv.close(); });
const MON = JSON.parse(fs.readFileSync(path.join(DATA, "sculptures.json"), "utf8")).items;

test("BUG-01: a link to a monument that is gone by the current year opens in the last year it stood", async () => {
  const c = MON.find((x) => x.id === "KAW_168");
  assert.ok(c && c.y1 > c.y, "the data: Kirov has start and end");
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en&o=${encodeURIComponent("mn:" + c.id)}#2026`);
  await waitReady(page);
  await page.waitForFunction(() => document.querySelector(".maplibregl-popup .pop h3"), null, { timeout: 20000 });
  const y = await page.evaluate(() => window.TT_E2E.year);
  assert.equal(y, c.y1 - 1, "the year is the last one with the monument");
  await page.ctx.close();
});

test("BUG-01: a link to a monument that stands in the current year keeps the year", async () => {
  const c = MON.find((x) => x.y != null && x.y < 1950 && x.y1 == null && x.n.en);
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en&o=${encodeURIComponent("mn:" + c.id)}#2000`);
  await waitReady(page);
  await page.waitForFunction(() => document.querySelector(".maplibregl-popup .pop h3"), null, { timeout: 20000 });
  assert.equal(await page.evaluate(() => window.TT_E2E.year), 2000);
  await page.ctx.close();
});

test("BUG-04: a failed notes file of the streets is not remembered: the next card of the same page asks again and shows the note", async () => {
  const notes = JSON.parse(fs.readFileSync(path.join(DATA, "street_notes.json"), "utf8")).notes;
  const names = JSON.parse(fs.readFileSync(path.join(DATA, "street_names.json"), "utf8")).streets;
  const st = names.find((s) => notes[s.geom || s.now.en] && s.now.en && s.now.en.length > 12);
  const key = st.geom || st.now.en, nt = notes[key], txt = (nt.en || nt.ru || "").slice(0, 25);
  assert.ok(txt.length > 10);
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en&o=${encodeURIComponent("st:" + key)}#2026`);
  let n = 0;
  await page.route("**/data/street_notes.json*", (r) => { n++; return n <= 2 ? r.abort("failed") : r.continue(); });
  await waitReady(page);
  await page.waitForFunction(() => document.querySelector("#imTitle"), null, { timeout: 20000 });
  await page.waitForTimeout(1500);
  assert.ok(n >= 2, "the first card tried twice and failed");
  assert.ok(!(await page.locator("#imBody").innerText()).includes(txt), "no note while the file failed");
  await page.click("#imClose");
  await page.click("#btnSearch");
  await page.fill("#searchQ", st.now.en);
  await page.waitForSelector("#searchRes li", { timeout: 10000 });
  await page.locator("#searchRes li").filter({ hasText: "🛣" }).first().click();
  await page.waitForFunction((t) => document.querySelector("#imBody").innerText.includes(t), txt, { timeout: 15000 });
  await page.ctx.close();
});

test("BUG-07: the map comes up when plans.json fails", async () => {
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en#2026`);
  await page.route("**/data/plans.json*", (r) => r.abort("failed"));       // the file is requested at the start: reload with the route in place
  await page.reload();
  await waitReady(page);
  await page.waitForFunction(() => window.TT_E2E.map.getSource("transport"), null, { timeout: 20000 });      // added far after the plans: the start went on
  assert.equal(await page.evaluate(() => typeof window.TT_E2E.year), "number");
  await page.ctx.close();
});

test("a register link opens automatically after monuments.json recovers", async () => {
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en&o=3564#2026`);
  let allow = false, aborted = 0;
  await page.route("**/data/monuments.json*", (route) => {
    if (allow) return route.continue();
    aborted++;
    return route.abort("failed");
  });
  await page.reload();
  await waitReady(page);
  assert.ok(aborted > 0);
  await page.locator(".maplibregl-popup .pop h3").waitFor({ state: "detached" });
  allow = true;
  await page.waitForSelector('.maplibregl-popup [data-obj="3564"]', { timeout: 20000 });
  assert.equal(new URL(page.url()).searchParams.get("o"), "3564");
  await page.ctx.close();
});

test("BUG-06: a late file re-renders the search list but the row the person has moved to stays selected", async () => {
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en#2026`);
  await page.route("**/data/places.json*", async (r) => { await new Promise((res) => setTimeout(res, 2500)); await r.continue(); });
  await waitReady(page);
  await page.click("#btnSearch");
  await page.fill("#searchQ", "Rustaveli");
  await page.waitForFunction(() => document.querySelectorAll("#searchRes li[data-i]").length >= 4, null, { timeout: 15000 });
  await page.keyboard.press("ArrowDown"); await page.keyboard.press("ArrowDown");
  const pick = () => page.evaluate(() => {
    const link = document.querySelector("#searchRes li.sel a");
    return link && new URL(link.href).searchParams.get("o");
  });
  const was = await pick();
  assert.ok(was, "a row is selected");
  assert.notEqual(await page.evaluate(() => document.querySelector("#searchRes li.sel").dataset.i), "0");
  await page.waitForTimeout(4000);                                      // places.json has arrived and the list was drawn again
  assert.equal(await pick(), was, "the same row is selected");
  await page.ctx.close();
});

test("BUG-03: the link of an event of the search (?o=e:<n>) opens the card of the event in its year", async () => {
  const ev = JSON.parse(fs.readFileSync(path.join(DATA, "history_events.json"), "utf8")).events[1];
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en&o=e:1#2026`);
  await waitReady(page);
  await page.waitForFunction(() => { const m = document.querySelector("#infoModal"); return m && !m.hidden; }, null, { timeout: 20000 });
  assert.equal(await page.evaluate(() => window.TT_E2E.year), Math.round(ev.year));
  await page.ctx.close();
});

test("views: the Mtskheta photographs stand in the chronology, their tiles open, and the caption is their own (not the one of the previous photo)", async () => {
  const views = JSON.parse(fs.readFileSync(path.join(DATA, "views.json"), "utf8"));
  const ys = views.map((v) => v.year);
  assert.deepEqual(ys, [...ys].sort((a, b) => a - b), "views.json is in the order of the years");
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en#1905`);
  await waitReady(page);
  await page.click("#btnViews");
  await page.check("#viewsAll");
  await page.waitForFunction((n) => document.querySelectorAll("#vgrid button").length === n, views.length, { timeout: 20000 });
  // start from a photograph of the author (own caption), then step to a Mtskheta one: the caption must change completely
  const own = views.findIndex((v) => /автора проекта|author of the project|Author's own/i.test(JSON.stringify(v.note || "")));
  const mt = views.map((v, i) => [v, i]).filter(([v]) => /^mtskheta_/.test(v.id));
  assert.equal(mt.length, 6);
  for (const [v, i] of [...(own >= 0 ? [[views[own], own]] : []), ...mt]) {
    await page.locator("#vgrid button").nth(i).click();
    await page.waitForFunction(() => !document.getElementById("viewModal").hidden);
    const cap = await page.evaluate(() => ({ t: document.getElementById("vmTitle").textContent, a: document.getElementById("vmAuthor").textContent, n: document.getElementById("vmNote").textContent, s: document.getElementById("vmSrc").textContent }));
    assert.equal(cap.t, v.title.en, v.id);
    assert.equal(cap.n, v.note ? v.note.en : "", v.id + ": the note is its own");
    assert.ok(cap.s.includes((v.license && v.license.en) || "") , v.id + ": the licence is its own: " + cap.s);
    if (/^mtskheta_/.test(v.id)) assert.ok(!/author|copyright/i.test(cap.n + cap.s.replace(/public domain/i, "")), v.id + ": no author-owned text");
    await page.click("#vmClose");
  }
  await page.ctx.close();
});

test("BUG-02: the link of an event row of the search carries the event (not only the year), so it opens the same card as a click", async () => {
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en#2026`);
  await waitReady(page);
  await page.click("#btnSearch");
  await page.fill("#searchQ", "Rustaveli");
  await page.waitForFunction(() => document.querySelectorAll("#searchRes li[data-i]").length >= 3, null, { timeout: 15000 });
  const hrefs = await page.evaluate(() => [...document.querySelectorAll("#searchRes li[data-i] a")].map((a) => ({ h: a.getAttribute("href"), t: a.textContent })));
  const ev = hrefs.find((x) => /^\S+\s+After 26 May imperial signs/.test(x.t));
  assert.ok(ev, "the event row is in the list");
  assert.match(ev.h, /^\?o=e%3A\d{1,4}-[0-9a-z]+&lang=en#\d{3,4}$/, "the link has the stable id of the event: " + ev.h);
  await page.ctx.close();
});

test("views: a photograph without licence and note still opens, with an empty caption (it was the reason the Mtskheta tiles did nothing)", async () => {
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en#1905`);
  await page.route("**/data/views.json*", async (r) => {
    const vs = JSON.parse(fs.readFileSync(path.join(DATA, "views.json"), "utf8"));
    for (const v of vs) if (/^mtskheta_/.test(v.id)) { v.license = null; v.note = null; }
    await r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(vs) });
  });
  await page.reload();
  await waitReady(page);
  await page.click("#btnViews");
  await page.check("#viewsAll");
  await page.waitForFunction(() => document.querySelectorAll("#vgrid button").length > 100, null, { timeout: 20000 });
  await page.locator("#vgrid button").nth(30).click();      // the first one opened is a normal one, then the one without licence
  await page.waitForFunction(() => !document.getElementById("viewModal").hidden);
  await page.click("#vmClose");
  const idx = await page.evaluate(() => [...document.querySelectorAll("#vgrid button")].findIndex((b) => /Mtskheta/.test(b.textContent)));
  assert.ok(idx >= 0);
  await page.locator("#vgrid button").nth(idx).click();
  await page.waitForFunction(() => !document.getElementById("viewModal").hidden, null, { timeout: 5000 });
  assert.equal(await page.evaluate(() => document.getElementById("vmNote").textContent), "");
  assert.ok(!/copyright|author/i.test(await page.evaluate(() => document.getElementById("vmSrc").textContent)));
  await page.ctx.close();
});

test("views: the Mtskheta photographs are offered only around their years (not in every year)", async () => {
  const count = async (yr) => {
    const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en#${yr}`);
    await waitReady(page);
    await page.click("#btnViews");
    await page.waitForFunction(() => !document.getElementById("views").hidden);
    await page.waitForTimeout(400);
    const n = await page.evaluate(() => [...document.querySelectorAll("#vgrid button")].filter((b) => /Mtskheta/.test(b.textContent)).length);
    await page.ctx.close();
    return n;
  };
  assert.ok(await count(1880) >= 3, "1880: the 1870s photographs are there");
  assert.ok(await count(1900) >= 2, "1900: the photographs of 1895-1900 are there");
  assert.equal(await count(1960), 0, "1960: none");
  assert.equal(await count(2025), 0, "2025: none");
});

// ---- the second part of the audit work (BUG-02, 03, 05, 07 to the end) ----
const SCI = JSON.parse(fs.readFileSync(path.join(DATA, "science.json"), "utf8"));
const SCI_ITEMS = Array.isArray(SCI) ? SCI : SCI.items;
const EVS = JSON.parse(fs.readFileSync(path.join(DATA, "history_events.json"), "utf8")).events;
const evKey = (ev) => ev.id;

test("BUG-03: the ids of the events in search_index.json are the stable keys (year + hash), unique, and equal to the ones of the page", () => {
  const idx = JSON.parse(fs.readFileSync(path.join(DATA, "search_index.json"), "utf8")).filter((d) => d.id.startsWith("e:"));
  assert.equal(idx.length, EVS.length);
  assert.deepEqual(idx.map((d) => d.id), EVS.map((e) => "e:" + evKey(e)), "Python and JavaScript make the same id for every event");
  assert.equal(new Set(idx.map((d) => d.id)).size, idx.length);
});

test("BUG-03: two events of one year open their own cards by link, and a reordered file does not move the target", async () => {
  const byYear = new Map();
  for (const e of EVS) byYear.set(e.year, [...(byYear.get(e.year) || []), e]);
  const pair = [...byYear.values()].find((l) => l.length >= 2 && l[0].en !== l[1].en);
  assert.ok(pair, "the data have two events in one year");
  for (const reversed of [false, true]) {
    for (const ev of pair.slice(0, 2)) {
      const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en#2026`);
      if (reversed) await page.route("**/data/history_events.json*", async (r) => { const d = JSON.parse(fs.readFileSync(path.join(DATA, "history_events.json"), "utf8")); d.events.reverse(); await r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(d) }); });
      await page.goto(`${server.url}/?e2e=1&base=off&nostats=1&lang=en&o=${encodeURIComponent("e:" + evKey(ev))}#2026`);
      await waitReady(page);
      await page.waitForFunction(() => { const m = document.querySelector("#infoModal"); return m && !m.hidden; }, null, { timeout: 20000 });
      const txt = await page.locator("#imBody").innerText();
      assert.ok(txt.includes(ev.en.slice(0, 40)), (reversed ? "reordered: " : "") + "the card is the event of the link");
      await page.ctx.close();
    }
  }
});

test("BUG-02: a link to a metro station switches the metro layer on, as the search does; both give the same year", async () => {
  const open = async (viaSearch) => {
    const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en#1950`);
    await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () => { const c = document.getElementById("showTrMetro"); if (c) c.checked = false; }));
    if (viaSearch) await page.reload(); else await page.goto(`${server.url}/?e2e=1&base=off&nostats=1&lang=en&o=${encodeURIComponent("ms:metrost_Samgori")}#1950`);       // the same address would only be a hash change: reload so the init script and the routes work
    await waitReady(page);
    if (viaSearch) { await page.click("#btnSearch"); await page.fill("#searchQ", "Samgori"); await page.locator("#searchRes li").filter({ hasText: "Ⓜ" }).first().click(); }
    await page.waitForFunction(() => document.querySelector(".maplibregl-popup"), null, { timeout: 20000 });
    const r = { on: await page.isChecked("#showTrMetro"), year: await page.evaluate(() => window.TT_E2E.year) };
    await page.ctx.close();
    return r;
  };
  const a = await open(false), b = await open(true);
  assert.equal(a.on, true, "the link switched the metro layer on");
  assert.equal(b.on, true, "the search switched the metro layer on");
  assert.equal(a.year, b.year, "the same year by the link and by the search");
});

test("BUG-02: an institution without a date is opened in the same year by the link and by the search (the layer shows it only at the end of the scale)", async () => {
  const c = SCI_ITEMS.find((x) => x.name && x.name.en && x.name.en.length > 12 && SCI_ITEMS.filter((y) => y.name.en === x.name.en).length === 1);
  const mod = async (r) => { const d = JSON.parse(fs.readFileSync(path.join(DATA, "science.json"), "utf8")); const it = Array.isArray(d) ? d : d.items; it.find((x) => x.id === c.id).undated = true; await r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(d) }); };
  const open = async (viaSearch) => {
    const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en#1950`);
    await page.route("**/data/science.json*", mod);
    if (viaSearch) await page.reload(); else await page.goto(`${server.url}/?e2e=1&base=off&nostats=1&lang=en&o=${encodeURIComponent("sc:" + c.id)}#1950`);
    await waitReady(page);
    if (viaSearch) { await page.click("#btnSearch"); await page.fill("#searchQ", c.name.en); await page.locator("#searchRes li").filter({ hasText: /\u{1F52C}|\u{1F3AD}/u }).first().click(); }
    await page.waitForFunction(() => document.querySelector(".maplibregl-popup"), null, { timeout: 20000 });
    const y = await page.evaluate(() => window.TT_E2E.year);
    await page.ctx.close();
    return y;
  };
  const a = await open(false), b = await open(true);
  assert.equal(a, b, "the same year");
  assert.ok(a > 2000, "the end of the scale, not the founding year: " + a);
});

test("BUG-05: a street asked for earlier does not open over a newer one, and does not open after the window was closed", async () => {
  const notes = JSON.parse(fs.readFileSync(path.join(DATA, "street_notes.json"), "utf8")).notes;
  const names = JSON.parse(fs.readFileSync(path.join(DATA, "street_names.json"), "utf8")).streets.filter((s) => s.now.en && s.now.en.length > 12 && notes[s.geom || s.now.en]);
  const A = names[0], B = names.find((s) => s.now.en !== A.now.en && !A.now.en.includes(s.now.en) && !s.now.en.includes(A.now.en));
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en#2026`);
  await page.route("**/data/street_notes.json*", async (r) => { await new Promise((res) => setTimeout(res, 2500)); await r.continue(); });
  await waitReady(page);
  const pick = async (st) => { await page.click("#btnSearch"); await page.fill("#searchQ", st.now.en); await page.locator("#searchRes li").filter({ hasText: "🛣" }).first().click(); };
  await pick(A); await pick(B);
  await page.waitForFunction((t) => document.querySelector("#imTitle") && document.querySelector("#imTitle").textContent.length > 0 && !document.getElementById("infoModal").hidden, null, { timeout: 15000 });
  await page.waitForTimeout(4000);
  assert.ok((await page.locator("#imBody").innerText()).includes(B.now.en.slice(0, 20)), "the card is B");
  assert.equal(await page.evaluate(() => new URL(location.href).searchParams.get("o")), "st:" + (B.geom || B.now.en), "the address is B");
  await page.ctx.close();
  // closing while the files load: nothing opens afterwards
  const p2 = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en#2026`);
  await p2.route("**/data/street_notes.json*", async (r) => { await new Promise((res) => setTimeout(res, 2500)); await r.continue(); });
  await waitReady(p2);
  await p2.click("#btnSearch"); await p2.fill("#searchQ", A.now.en); await p2.locator("#searchRes li").filter({ hasText: "🛣" }).first().click();
  await p2.evaluate(() => { document.getElementById("infoModal").hidden = true; });          // as closeInfo leaves it
  await p2.evaluate(() => document.getElementById("imClose").click());
  await p2.waitForTimeout(4000);
  assert.equal(await p2.evaluate(() => document.getElementById("infoModal").hidden), true, "the closed window stays closed");
  await p2.ctx.close();
});

test("a slow street card cannot replace a newer map popup", { timeout: 30000 }, async () => {
  const { streets } = JSON.parse(fs.readFileSync(path.join(DATA, "street_names.json"), "utf8"));
  const street = streets.find((item) => item.now.en?.length > 12);
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en#2026`);
  let release, notesRequested;
  const waitForRelease = new Promise((resolve) => { release = resolve; });
  const requested = new Promise((resolve) => { notesRequested = resolve; });
  await page.route("**/data/street_notes.json*", async (route) => {
    notesRequested();
    await waitForRelease;
    await route.continue();
  });
  try {
    await waitReady(page);
    await page.click("#btnSearch");
    await page.fill("#searchQ", street.now.en);
    await page.locator('#searchRes a[href*="o=st%3A"]').first().click({ timeout: 6000 });
    await Promise.race([requested, page.waitForTimeout(6000).then(() => { throw new Error("Street notes request did not start"); })]);
    await page.click("#btnSearch");
    await page.fill("#searchQ", "Samgori");
    await page.locator('#searchRes a[href*="ms%3Ametrost_Samgori"]').click({ timeout: 6000 });
    await page.waitForSelector(".maplibregl-popup .backsearch", { timeout: 6000 });
    const notes = page.waitForResponse((response) => response.url().includes("/data/street_notes.json"), { timeout: 6000 });
    release();
    await notes;
    await page.waitForTimeout(1000);
    assert.equal(await page.locator("#infoModal").isVisible(), false);
    assert.equal(new URL(page.url()).searchParams.get("o"), "ms:metrost_Samgori");
  } finally {
    release();
    await page.ctx.close();
  }
});

test("BUG-07: monuments.json that fails all its tries comes back by the one automatic second try, without double layers", async () => {
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en#2026`);
  let n = 0;
  await page.route("**/data/monuments.json*", (r) => { n++; return n <= 6 ? r.abort("failed") : r.continue(); });
  await page.reload();
  await waitReady(page);
  await page.waitForFunction(() => { const s = window.TT_E2E.map.getSource("mon"); return s && s.serialize().data.features.length > 0; }, null, { timeout: 40000 });
  const ids = await page.evaluate(() => window.TT_E2E.map.getStyle().layers.map((l) => l.id));
  assert.equal(new Set(ids).size, ids.length, "no layer twice");
  assert.ok(n >= 7, "the second try was made");
  await page.ctx.close();
});
