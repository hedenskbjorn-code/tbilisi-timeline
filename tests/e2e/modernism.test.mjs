// The layer "Soviet modernism" (data/modernism.json): a lazy file, off by default, a building appears in the year of the end of its construction, the card (architects, function then and now,
// condition, photo with licence, sources with a link to every source), the details with the quotations, the link to the object, the search, and the folk names of the layer of places.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer, launch, openPage, waitReady, DATA, tick } from "./helpers.mjs";

let server, browser, page, reqs;
test.before(async () => {
  server = await startServer();
  browser = await launch();
  page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en#1990`);
  reqs = [];
  page.on("request", (r) => reqs.push(r.url()));
  await waitReady(page);
});
test.after(async () => { await page.ctx.close(); await browser.close(); server.srv.close(); });

const MOD = JSON.parse(fs.readFileSync(path.join(DATA, "modernism.json"), "utf8"));
const PLACES = JSON.parse(fs.readFileSync(path.join(DATA, "places.json"), "utf8"));
const feats = () => page.evaluate(() => window.TT_E2E.map.getSource("mods").serialize().data.features.length);

async function openCard(c, zoom = 17) {
  await page.evaluate(() => document.querySelectorAll(".maplibregl-popup .pop-close").forEach((b) => b.click()));
  const pt = await page.evaluate(([c, z]) => { const m = window.TT_E2E.map; m.jumpTo({ center: [c.lon, c.lat], zoom: z }); return new Promise((r) => m.once("idle", () => r(m.project([c.lon, c.lat])))); }, [c, zoom]);
  const box = await page.locator("#map canvas").first().boundingBox();
  await page.mouse.click(box.x + pt.x, box.y + pt.y);
  const pop = page.locator(".maplibregl-popup .pop");
  await pop.waitFor({ timeout: 15000 });
  return pop;
}

test("the file is lazy and the layer is off", async () => {
  assert.ok(!reqs.some((u) => /modernism\.json/.test(u)));
  assert.equal(await page.isChecked("#showMod"), false);
});

test("a building appears in the year of the end of its construction", async () => {
  await page.check("#showMod");
  await page.waitForFunction(() => window.TT_E2E.map.getSource("mods"), null, { timeout: 20000 });
  assert.equal(await feats(), MOD.items.filter((c) => c.y <= 1990).length);
  assert.ok(MOD.items.some((c) => c.y > 1990) || MOD.items.every((c) => c.y <= 1990));
  // a layer of one kind has no legend line under its box (it only repeated the name): the colour is a dot in the row of the box
  assert.equal(await page.locator("#modLegend, #plqLegend").count(), 0);
  const dot = await page.evaluate(() => { const l = document.getElementById("showMod").closest("label"), i = l.querySelector("img.lico"); return [!!i, !!(i && i.src.startsWith("data:image/png")), i && getComputedStyle(i).width]; });
  assert.deepEqual(dot, [true, true, "14px"]);
});

test("the card of a building: year, architects, function, condition, photo with its licence, sources", async () => {
  const c = MOD.items.find((x) => x.y <= 1990 && x.ph && x.ar.length && x.ft && x.fn);
  assert.ok(c, "a building with everything");
  const pop = await openCard(c);
  const txt = await pop.innerText();
  assert.ok(txt.includes(c.n.en), txt);
  assert.match(txt, new RegExp("Built: " + c.y));
  assert.ok(txt.includes("Architects: " + c.ar.join(", ")), txt);
  assert.ok(txt.includes(c.d.en), "the description");
  assert.ok(txt.includes("Built as: "), txt);
  assert.ok(txt.includes("Now: "), txt);
  const ph = MOD.photos[c.ph];
  assert.ok(await pop.locator(`img[src="${ph.thumb}"]`).count() === 1, "the photo");
  assert.ok(txt.includes(ph.license), "the licence");
  assert.equal(await pop.locator(".src a").count(), c.s.length, "a link for each source");
  assert.ok(await pop.locator("a[href^='https://commons.wikimedia.org/']").count() >= 1);
});

test("the details give a quotation for every source and the origin of the point", async () => {
  const c = MOD.items.find((x) => x.y <= 1990 && x.ph);
  const pop = await openCard(c);
  await page.locator(".maplibregl-popup .actions a.fb").first().click();
  await page.waitForFunction(() => !document.getElementById("imBody").closest("#infoModal").hidden, null, { timeout: 15000 });
  const txt = await page.locator("#imBody").innerText();
  await page.keyboard.press("Escape");
  for (const q of c.s) assert.ok(txt.includes(q.q.slice(0, 40)), "the quotation of " + q.u);
  assert.match(txt, /ODbL|Wikidata|coordinates/);
});

test("a building without a photo has a card without a picture", async () => {
  const c = MOD.items.find((x) => x.y <= 1990 && !x.ph);
  assert.ok(c, "a building without a photo exists");
  const pop = await openCard(c);
  assert.equal(await pop.locator("img").count(), 0);
});

test("the link ?o=md:<id> opens the card of the building", async () => {
  const c = MOD.items[0];
  const p2 = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en&o=${encodeURIComponent("md:" + c.id)}#1990`);
  await waitReady(p2);
  await p2.locator(".maplibregl-popup .pop h3").waitFor({ timeout: 20000 });
  assert.equal(await p2.locator(".maplibregl-popup .pop h3").innerText(), c.n.en);
  assert.equal(await p2.isChecked("#showMod"), true);
  await p2.ctx.close();
});

test("the search finds a building by its name and by its folk name", async () => {
  const c = MOD.items.find((x) => (x.f || []).length);
  assert.ok(c, "a building with a folk name");
  await page.click("#btnSearch");
  await page.fill("#searchQ", c.n.en.slice(0, 12));
  await page.waitForSelector("#searchRes li");
  const txt = await page.locator("#searchRes").innerText();
  assert.ok(txt.includes(c.n.en), txt);
  const folk = Object.values(c.f[0].n).find(Boolean);
  await page.fill("#searchQ", folk);
  await page.waitForTimeout(400);
  assert.ok((await page.locator("#searchRes").innerText()).includes(c.n.en), "found by the folk name " + folk);
  await page.keyboard.press("Escape");
});

test("the folk names of the places: a card shows the name, the meaning and the pages; a rude name is not there", async () => {
  const withF = PLACES.items.filter((c) => c.f);
  assert.ok(withF.length >= 10, "folk names exist: " + withF.length);
  assert.ok(!JSON.stringify(PLACES).includes("Always Ultra"), "the rude nickname is left out");
  await tick(page, "#showPlaces", true);
  await page.waitForFunction(() => window.TT_E2E.map.getSource("places"), null, { timeout: 20000 });
  const c = withF.find((x) => x.f[0].m && x.f[0].n.ka && x.id.startsWith("district-"));
  assert.ok(c, "a place with a folk name and a meaning");
  const pop = await openCard(c, 15.5);
  const txt = await pop.innerText();
  assert.ok(txt.includes("Folk name"), txt);
  assert.ok(txt.includes(c.f[0].n.ka), txt);
  assert.ok(txt.includes(c.f[0].m.en), txt);
  const folkOnly = withF.find((x) => !x.a);
  assert.ok(folkOnly, "a place that exists for its folk name only");
  const pop2 = await openCard(folkOnly, 16.5);
  assert.ok((await pop2.innerText()).includes("Folk name"));
});

test("objects on one point: the card has a row 'Also here' and a tap on a name switches the card, with a way back", async () => {
  const c = MOD.items.find((x) => x.id === "md-national-science-library");
  await page.evaluate(() => { for (const id of ["showSci", "showResid", "showPublic", "showDef", "showOtherB"]) { const e = document.getElementById(id); if (e && !e.checked) { e.checked = true; e.dispatchEvent(new Event("change", { bubbles: true })); } } });
  await page.check("#showMod");
  const pop = await openCard(c, 16);
  assert.equal(await page.locator(".maplibregl-popup").count(), 1, "one card, not two");
  const initial = await pop.locator("h3").innerText();
  assert.match(initial, /National Science Library/);
  const row = pop.locator(".nearby");
  assert.equal(await row.count(), 1, "the row 'Also here'");
  assert.match(await row.innerText(), /^Also here: /);
  const first = row.locator("a").first();
  const other = (await first.innerText()).trim();
  assert.ok(other && other !== initial);
  await first.click();
  await page.waitForFunction((n) => { const h = document.querySelector(".maplibregl-popup .pop h3"); return h && h.textContent !== n; }, initial, { timeout: 8000 });
  assert.equal(await page.locator(".maplibregl-popup").count(), 1);
  const back = page.locator(".maplibregl-popup .pop .nearby a", { hasText: initial });
  assert.equal(await back.count(), 1, "a way back to the first card");
  await back.click();
  await page.waitForFunction((n) => document.querySelector(".maplibregl-popup .pop h3")?.textContent === n, initial, { timeout: 8000 });
});


test("a modernist building replaces its register marker only while active", async () => {
  const c = MOD.items.find(x => x.rid === 5000);
  const p = await openPage(browser, server.url + "/?e2e=1&base=off&nostats=1&lang=ru#2026");
  try {
    await waitReady(p);
    await p.evaluate(c => {
      TT_E2E.map.jumpTo({ center: [c.lon, c.lat], zoom: 17 });
      if (!document.getElementById("showPublic").checked) document.getElementById("showPublic").click();
    }, c);
    for (const enabled of [false, true, false]) {
      await p.evaluate(on => {
        const el = document.getElementById("showMod");
        if (el.checked !== on) el.click();
      }, enabled);
      await p.waitForFunction(({c,enabled}) => {
        const map = TT_E2E.map;
        const hits = map.queryRenderedFeatures(map.project([c.lon,c.lat]));
        const seen = id => hits.some(f => f.properties.id === id);
        return seen(c.id) === enabled && seen(c.rid) !== enabled;
      }, {c,enabled}, {timeout:10000});
    }
  } finally { await p.ctx.close(); }
});

test("Metekhi and Sports Palace show the register text inside the phone card", async () => {
  for (const [ref, id, year] of [["rl:metekhi", 3364, 1887], ["md:md-tbilisi-sports-palace", 5000, 2026]]) {
    const p = await openPage(browser, server.url + "/?e2e=1&base=off&nostats=1&lang=ru&o=" + ref + "#" + year, {width:390,height:844});
    try {
      await waitReady(p);
      const box = p.locator('.pop .register-passport[data-rid="' + id + '"]');
      await box.waitFor({timeout:12000});
      const pp = JSON.parse(fs.readFileSync(path.join(DATA, "passports", id % 16 + ".json"), "utf8"))[id];
      assert.ok((await box.textContent()).includes(pp.r));
      assert.equal(await p.locator("#infoModal").isVisible(), false);
    } finally { await p.ctx.close(); }
  }
});

test("phone: museum, science and modernism share one marker on both swipe maps", async () => {
  const p = await openPage(browser, server.url + "/?e2e=1&base=off&nostats=1&lang=ru#2026", {width:390,height:844});
  const arch = MOD.items.find(x => x.rid === 24678);
  const hall = MOD.items.find(x => x.rid === 4606);
  const musNote = JSON.parse(fs.readFileSync(path.join(DATA, "museums.json"), "utf8")).find(x => x.rid === arch.rid).note.ru;
  try {
    await waitReady(p);
    await p.evaluate(c => {
      TT_E2E.map.jumpTo({center:[c.lon + 0.003,c.lat], zoom:15});
      for (const id of ["showSci","showMus","showMod","showSwipe"]) {
        const box = document.getElementById(id);
        if (!box.checked) box.click();
      }
    }, arch);
    for (const [toggle, winner] of [[null,"mod-pt"],["showMod","mus-pt"],["showMod","mod-pt"]]) {
      if (toggle) await p.evaluate(id => document.getElementById(id).click(), toggle);
      await p.waitForFunction(({c,winner}) => [TT_E2E.map,TT_E2E.swipeMap].every(m => {
        const layers = ["mod-pt","mus-pt","sci-pt"];
        if (!m || !layers.every(id => m.getLayer(id))) return false;
        const hits = m.queryRenderedFeatures({layers}).filter(f => [c.id,"reg24678"].includes(f.properties.id));
        return hits.length > 0 && hits.every(f => f.layer.id === winner);
      }), {c: arch, winner}, {timeout:15000});
      if (!toggle) {
        const canvas = p.locator("#map canvas").first();
        const pt = await p.evaluate(c => TT_E2E.map.project([c.lon,c.lat]), arch);
        const rect = await canvas.boundingBox();
        await p.mouse.click(rect.x + pt.x, rect.y + pt.y);
        await p.locator(".pop .building-extra").first().waitFor({timeout:6000});
        const text = await p.locator(".pop").first().textContent();
        assert.ok(text.includes(musNote), musNote);
        await p.evaluate(() => document.querySelector(".maplibregl-popup .pop-close").click());
      }
    }
    await p.evaluate(c => TT_E2E.map.jumpTo({center:[c.lon + 0.003,c.lat], zoom:15}), hall);
    for (const [toggle, winner] of [[null,"mod-pt"],["showMod","sci-pt"],["showMod","mod-pt"]]) {
      if (toggle) await p.evaluate(id => document.getElementById(id).click(), toggle);
      await p.waitForFunction(({c,winner}) => [TT_E2E.map,TT_E2E.swipeMap].every(m => {
        const layers = ["mod-pt","mus-pt","sci-pt"];
        if (!m || !layers.every(id => m.getLayer(id))) return false;
        const hits = m.queryRenderedFeatures({layers}).filter(f => [c.id,"reg4606"].includes(f.properties.id));
        return hits.length > 0 && hits.every(f => f.layer.id === winner);
      }), {c: hall, winner}, {timeout:15000});
    }
  } finally { await p.ctx.close(); }
});
