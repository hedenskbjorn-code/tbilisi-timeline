// The guided tour after the welcome window: six concise steps (step 3 opens the layers panel and restores it), welcome quick-start scenarios, modal focus trap, Esc/Back.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer, launch, openPage, waitReady, DATA, tick } from "./helpers.mjs";

let server, browser;
test.before(async () => { server = await startServer(); browser = await launch(); });
test.after(async () => { await browser.close(); server.srv.close(); });

const url = (extra = "") => `${server.url}/?e2e=1&base=off&nostats=1&lang=en${extra}#1887`;
const hole = async (page) => { await page.waitForTimeout(450); return page.evaluate(() => { const r = document.getElementById("tourHole").getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; }); };
const card = async (page) => { await page.waitForTimeout(300); return page.evaluate(() => { const r = document.getElementById("tourCard").getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: innerWidth, h: innerHeight, txt: document.getElementById("tourCard").innerText }; }); };
const center = (page, id) => page.evaluate((i) => { const r = document.getElementById(i).getBoundingClientRect(); return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 }; }, id);
const inside = (h, p) => p.x >= h.l && p.x <= h.r && p.y >= h.t && p.y <= h.b;

test("the welcome window offers 4 scenarios and the 6-step tour; modal keeps focus inside", async () => {
  const page = await openPage(browser, url("&welcome=1"));
  await waitReady(page);
  await page.waitForFunction(() => !document.getElementById("infoModal").hidden, null, { timeout: 15000 });
  assert.equal(await page.locator("#imBody .wel-sc button").count(), 4, "4 starter scenarios");
  assert.equal(await page.evaluate(() => !!document.activeElement.closest("#infoModal")), true, "focus moved into infoModal");
  await page.locator("#imBody button", { hasText: "Quick tour" }).click();
  await page.waitForSelector("#tourHole", { timeout: 10000 });
  assert.equal(await page.evaluate(() => document.getElementById("infoModal").hidden), true, "the welcome window is closed");

  let c = await card(page);
  assert.match(c.txt, /1 of 6/);
  assert.ok(inside(await hole(page), await center(page, "timebar")), "step 1 lights the time scale");
  const tbPos = await page.evaluate(() => ({ top: document.getElementById("timebar").getBoundingClientRect().top, h: innerHeight }));
  assert.ok(tbPos.top > tbPos.h / 2, `timebar is at bottom of viewport (${tbPos.top} > ${tbPos.h / 2})`);

  await page.click("#tourCard button.chip.primary");
  c = await card(page);
  assert.match(c.txt, /2 of 6/);
  assert.ok(inside(await hole(page), await center(page, "btnSearch")), "step 2 lights Search");

  await page.click("#tourCard button.chip.primary");
  c = await card(page);
  assert.match(c.txt, /3 of 6/);
  assert.match(c.txt, /Map modes/);
  await page.waitForTimeout(500);
  const ok3 = await page.evaluate(() => {
    const h = document.getElementById("tourHole").getBoundingClientRect(), el = document.querySelector("#fpresets"), r = el && el.getBoundingClientRect(), f = document.getElementById("filters");
    return { open: !f.hidden && f.getBoundingClientRect().height > 20, lit: !!r && r.width > 0 && (r.left + r.right) / 2 >= h.left && (r.left + r.right) / 2 <= h.right && (r.top + r.bottom) / 2 >= h.top && (r.top + r.bottom) / 2 <= h.bottom };
  });
  assert.equal(ok3.open, true, "step 3 opens filters panel");
  assert.equal(ok3.lit, true, "step 3 lights presets");

  await page.click("#tourCard button.chip.primary");
  c = await card(page);
  assert.match(c.txt, /4 of 6/);
  const h4 = await hole(page);
  for (const id of ["thenBtn", "hereBtn", "linkBtn"]) assert.ok(inside(h4, await center(page, id)), "step 4 lights " + id);

  await page.waitForSelector("#powerBar:not([hidden])", { timeout: 15000 });
  await page.click("#tourCard button.chip.primary");
  c = await card(page);
  assert.match(c.txt, /5 of 6/);
  assert.match(c.txt, /Rulers and Tbilisi mayor/);
  assert.ok(inside(await hole(page), await center(page, "powerBar")), "step 5 lights power bar");

  await page.click("#tourCard button.chip.primary");
  c = await card(page);
  assert.match(c.txt, /6 of 6/);
  assert.match(c.txt, /Other site pages/);
  assert.ok(inside(await hole(page), await center(page, "pagesSel")), "step 6 lights pages selector");
  assert.match(await page.locator("#tourCard button.chip.primary").innerText(), /Done/);

  await page.click("#tourCard button.chip.primary");
  assert.equal(await page.locator("#tour").count(), 0, "the tour is gone");
  await page.ctx.close();
});

test("welcome quick-start scenario opens multi-phase Ateshgah card in 1 click", async () => {
  const page = await openPage(browser, url("&welcome=1"));
  await waitReady(page);
  await page.waitForFunction(() => !document.getElementById("infoModal").hidden, null, { timeout: 15000 });
  await page.locator("#imBody .wel-sc button").nth(2).click();
  await page.locator(".maplibregl-popup .pop .catphases").waitFor({ timeout: 15000 });
  assert.match(await page.locator(".maplibregl-popup .pop").innerText(), /Atashgah|Ateshgah/i);
  await page.ctx.close();
});

test("Esc closes the tour; the button starts it again; Back goes one step back", async () => {
  const page = await openPage(browser, url());
  await waitReady(page);
  await page.evaluate(() => document.getElementById("btnTour").click());
  await page.waitForSelector("#tourHole", { timeout: 10000 });
  await page.click("#tourCard button.chip.primary");
  await page.click("#tourCard button.chip:not(.primary)");
  assert.match((await card(page)).txt, /1 of 6/, "Back");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#tour").count(), 0, "Esc");
  await page.ctx.close();
});

test("on a phone the card stays inside the screen at every step and the panel of the filters is put back as it was", async () => {
  const page = await openPage(browser, url("&welcome=1"), { width: 390, height: 844 });
  await waitReady(page);
  await page.waitForFunction(() => !document.getElementById("infoModal").hidden, null, { timeout: 15000 });
  const filtersOpen = () => page.evaluate(() => document.body.classList.contains("filters-open") || getComputedStyle(document.getElementById("filters")).display !== "none" && document.getElementById("filters").getBoundingClientRect().right <= innerWidth && document.getElementById("filters").getBoundingClientRect().width > 0 && document.getElementById("filters").getBoundingClientRect().left >= 0);
  const f0 = await filtersOpen();
  await page.locator("#imBody button", { hasText: "Quick tour" }).click();
  await page.waitForSelector("#tourHole", { timeout: 10000 });
  let n = 0;
  for (;;) {
    const c = await card(page);
    n++;
    assert.ok(c.l >= 0 && c.t >= 0 && c.r <= c.w && c.b <= c.h, `step ${n}: the card is inside the screen ${JSON.stringify([c.l, c.t, c.r, c.b, c.w, c.h])}`);
    const done = /Done/.test(await page.locator("#tourCard button.chip.primary").innerText());
    await page.click("#tourCard button.chip.primary");
    if (done) break;
    assert.ok(n < 8, "no endless loop");
  }
  assert.equal(n, 6, "all 6 steps shown on phone");
  assert.equal(await filtersOpen(), f0, "the panel of the filters is as it was before the tour");
  await page.ctx.close();
});

test("the button of the tour is the first control of the panel City; the button of the version is in the window About", async () => {
  const page = await openPage(browser, url());
  await waitReady(page);
  const o = await page.evaluate(() => {
    const side = document.getElementById("side"), first = [...side.querySelectorAll("button:not(.pclose)")][0];
    const tb = document.getElementById("btnTour").getBoundingClientRect(), sb = side.getBoundingClientRect();
    return { first: first && first.id, tourTop: tb.top - sb.top, inTop: !!document.querySelector("#top #btnVersion"), inSide: !!document.querySelector("#side #btnVersion"), inAbout: !!document.querySelector("#aboutModal #btnVersion") };
  });
  assert.equal(o.first, "btnTour", "the first button of the panel");
  assert.ok(o.tourTop < 160, "it is seen without scrolling: " + o.tourTop);
  assert.equal(o.inTop, false, "no version button in the top bar");
  assert.equal(o.inSide, false, "the panel City does not hold the version button");
  assert.equal(o.inAbout, true);
  await page.ctx.close();
});

test("on a phone the tour started from the panel City closes the panel", async () => {
  const page = await openPage(browser, url(), { width: 390, height: 844 });
  await waitReady(page);
  const side = () => page.evaluate(() => { const s = document.getElementById("side"); return !s.hidden && s.getBoundingClientRect().height > 20; });
  if (!(await side())) await page.click("#btnInfo");
  assert.equal(await side(), true, "the panel City is open before the tour");
  await page.click("#btnTour");
  await page.waitForSelector("#tourHole", { timeout: 10000 });
  assert.equal(await side(), false, "the panel City is closed when the tour starts");
  await page.keyboard.press("Escape");
  await page.ctx.close();
});

test("clicking a portrait or mayor in #powerBar opens the biography modal and dismiss/restore via #rcShow works", async () => {
  const page = await openPage(browser, url());
  await waitReady(page);
  await page.waitForSelector("#powerBar:not([hidden]) .pb-media .clickable", { timeout: 15000 });
  await page.click("#powerBar .pb-media .clickable");
  await page.waitForFunction(() => !document.getElementById("infoModal").hidden, null, { timeout: 10000 });
  const bodyTxt = await page.locator("#imBody").innerText();
  assert.ok(bodyTxt.length > 20, "ruler biography modal opened");
  await page.click("#imClose");
  await page.click("#powerBar .pb-close");
  await page.waitForSelector("#rcShow:not([hidden])", { timeout: 5000 });
  await page.click("#rcShow");
  await page.waitForSelector("#powerBar:not([hidden])", { timeout: 5000 });
  await page.ctx.close();
});

test("clicking the second ruler portrait (viceroy) in #powerBar opens the viceroy card, not the emperor", async () => {
  const page = await openPage(browser, url());
  await waitReady(page);
  await page.waitForFunction(() => document.querySelectorAll("#powerBar .pb-port.clickable").length >= 2, null, { timeout: 15000 });
  await page.locator("#powerBar .pb-port.clickable").nth(1).click();
  await page.waitForFunction(() => !document.getElementById("infoModal").hidden, null, { timeout: 10000 });
  const bodyTxt = await page.locator("#imBody").innerText();
  assert.ok(/Viceroy|Наместник|Дондуков|Dondukov|დონდუკოვ/i.test(bodyTxt), "expected viceroy card, got: " + bodyTxt.slice(0, 120));
  await page.ctx.close();
});

test("USSR dual-tier (#1950): #powerBar shows 2 portraits + Gorispolkom chairman and each opens its card", async () => {
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en#1950`);
  await waitReady(page);
  await page.waitForFunction(() => document.querySelectorAll("#powerBar .pb-port.clickable").length === 2, null, { timeout: 15000 });
  await page.waitForSelector("#powerBar .pb-mayor .pb-item", { timeout: 10000 });
  assert.match(await page.locator("#powerBar .pb-mayor").innerText(), /Lelashvili/);

  for (const [idx, nameRe, bioRe, wikiRe] of [
    [0, /Joseph Stalin/i, /General Secretary of the Communist Party/i, /en\.wikipedia\.org\/wiki\/Joseph_Stalin/],
    [1, /Charkviani/i, /First Secretary of the Communist Party of Georgia/i, /en\.wikipedia\.org\/wiki\/Kandid_Charkviani/],
  ]) {
    await page.locator("#powerBar .pb-port.clickable").nth(idx).click();
    await page.waitForFunction(() => !document.getElementById("infoModal").hidden, null, { timeout: 10000 });
    const bodyTxt = await page.locator("#imBody").innerText();
    const wikiHrefs = await page.locator('#imBody a[href*="wikipedia.org"]').evaluateAll((els) => els.map((e) => e.getAttribute("href")));
    assert.match(bodyTxt, nameRe, `portrait ${idx} opened expected ruler`);
    assert.match(bodyTxt, bioRe, `portrait ${idx} shows bio`);
    assert.ok(wikiHrefs.some((h) => wikiRe.test(h || "")), `portrait ${idx} shows Wikipedia bio_src link: ${wikiHrefs.join(", ")}`);
    await page.click("#imClose");
    await page.waitForFunction(() => document.getElementById("infoModal").hidden, null, { timeout: 5000 });
  }
  await page.locator("#powerBar .pb-mayor .pb-item").first().click();
  await page.waitForFunction(() => !document.getElementById("infoModal").hidden, null, { timeout: 10000 });
  assert.match(await page.locator("#imBody").innerText(), /Lelashvili/);
  await page.ctx.close();
});

test("#powerBar displays Tbilisi City Head at 1890, Mayor at 2020, and #searchRes uses real <a href> links", async () => {
  for (const [yr, expectedRe] of [[1890, /Matinov/i], [2020, /Kaladze/i]]) {
    const p = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en#${yr}`);
    await waitReady(p);
    await p.waitForSelector("#powerBar .pb-mayor .pb-item", { timeout: 15000 });
    assert.match(await p.locator("#powerBar .pb-mayor").innerText(), expectedRe, `year ${yr} mayor matches`);
    await p.ctx.close();
  }
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=ka#1887`);
  await waitReady(page);
  assert.equal(await page.evaluate(() => document.documentElement.lang), "ka", "boot.js sets <html lang='ka'> early");
  await page.click("#btnSearch");
  await page.fill("#searchQ", "Sioni");
  await page.waitForSelector("#searchRes li a.slink[href]", { timeout: 10000 });
  const href = await page.locator("#searchRes li a.slink").first().getAttribute("href");
  assert.ok(href && (href.startsWith("?") || href.startsWith("#")), `search item has real href: ${href}`);
  await page.ctx.close();
});

test("#yearchip is visible below #top and above bottom #timebar when #side is hidden", async () => {
  const page = await openPage(browser, url());
  await waitReady(page);
  await page.click("#side .pclose");
  await page.waitForFunction(() => document.getElementById("side").hidden, null, { timeout: 5000 });
  const m = await page.evaluate(() => {
    const yc = document.getElementById("yearchip"), tb = document.getElementById("timebar"), hd = document.getElementById("top");
    const cs = getComputedStyle(yc), yr = yc.getBoundingClientRect(), tr = tb.getBoundingClientRect(), hr = hd.getBoundingClientRect();
    return { display: cs.display, text: yc.textContent.trim(), w: yr.width, h: yr.height, top: yr.top, bottom: yr.bottom, topBottom: hr.bottom, tbTop: tr.top };
  });
  assert.notEqual(m.display, "none", "#yearchip is displayed when #side is hidden");
  assert.ok(m.w > 0 && m.h > 0, "#yearchip has non-zero size");
  assert.equal(m.text, "1887", "#yearchip shows active year");
  assert.ok(m.top >= m.topBottom - 1, `#yearchip (${m.top}) sits below #top (${m.topBottom})`);
  assert.ok(m.bottom <= m.tbTop + 1, `#yearchip (${m.bottom}) sits above #timebar (${m.tbTop})`);
  await page.ctx.close();
});

test("clicking a museum marker (showMus) opens a popup with #objShare link", async () => {
  const museums = JSON.parse(fs.readFileSync(path.join(DATA, "museums.json"), "utf8"));
  const science = JSON.parse(fs.readFileSync(path.join(DATA, "science.json"), "utf8"));
  const sciIds = new Set(science.map((s) => s.id));
  const mus = museums.find((m) => !sciIds.has(m.id) && m.from <= 2026) || museums[0];
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en#2026`);
  await waitReady(page);
  await tick(page, "#showMus", true);
  await tick(page, "#showSci", false);
  await tick(page, "#showRel", false);
  await page.waitForFunction(() => {
    const m = window.TT_E2E.map;
    return m.getLayer("mus-pt") && m.getLayoutProperty("mus-pt", "visibility") === "visible";
  }, null, { timeout: 15000 });
  const pt = await page.evaluate((c) => {
    const m = window.TT_E2E.map;
    m.jumpTo({ center: [c.lon, c.lat], zoom: 17 });
    return new Promise((r) => m.once("idle", () => r(m.project([c.lon, c.lat]))));
  }, mus);
  const box = await page.locator("#map").boundingBox();
  await page.mouse.click(box.x + pt.x, box.y + pt.y);
  const pop = page.locator(".maplibregl-popup .pop");
  await pop.waitFor({ timeout: 15000 });
  assert.match(await pop.innerText(), new RegExp(mus.name.en.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").slice(0, 20)));
  assert.equal(await pop.locator("#objShare").count(), 1, "museum popup has #objShare");
  assert.equal(await page.evaluate(() => new URL(location.href).searchParams.get("o")), "mu:" + mus.id, "URL parameter ?o=mu:<id> is set");
  await page.ctx.close();
});

test("on desktop (1280x800), #powerBar does not overlap #side or #timebar when #side is open", async () => {
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en#1950`, { width: 1280, height: 800 });
  await waitReady(page);
  await page.waitForSelector("#powerBar:not([hidden])", { timeout: 15000 });
  await page.waitForFunction(() => !document.getElementById("side").hidden, null, { timeout: 10000 });
  const m = await page.evaluate(() => {
    const pb = document.getElementById("powerBar").getBoundingClientRect();
    const s = document.getElementById("side").getBoundingClientRect();
    const tb = document.getElementById("timebar").getBoundingClientRect();
    const ov = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
    return { pb: { l: pb.left, t: pb.top, r: pb.right, b: pb.bottom, w: pb.width, h: pb.height }, s: { l: s.left, t: s.top, r: s.right, b: s.bottom, w: s.width, h: s.height }, overlapSide: ov(pb, s), overlapTb: ov(pb, tb) };
  });
  assert.ok(m.pb.w > 0 && m.pb.h > 0, `#powerBar is visible: ${JSON.stringify(m.pb)}`);
  assert.ok(m.s.w > 0 && m.s.h > 0, `#side is visible: ${JSON.stringify(m.s)}`);
  assert.equal(m.overlapSide, false, `#powerBar ${JSON.stringify(m.pb)} overlaps #side ${JSON.stringify(m.s)}`);
  assert.equal(m.overlapTb, false, "#powerBar does not overlap #timebar");
  await page.ctx.close();
});

test("on mobile (390x844), #rcShow does not overlap #timebar when #powerBar is closed", async () => {
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en#1950`, { width: 390, height: 844 });
  await waitReady(page);
  await page.waitForSelector("#rcShow:not([hidden])", { timeout: 15000 });
  await page.click("#rcShow");
  await page.waitForSelector("#powerBar:not([hidden]) .pb-close", { timeout: 10000 });
  await page.click("#powerBar .pb-close");
  await page.waitForSelector("#rcShow:not([hidden])", { timeout: 5000 });
  const m = await page.evaluate(() => {
    const rc = document.getElementById("rcShow").getBoundingClientRect();
    const tb = document.getElementById("timebar").getBoundingClientRect();
    const overlap = !(rc.right <= tb.left || rc.left >= tb.right || rc.bottom <= tb.top || rc.top >= tb.bottom);
    return {
      rc: { l: rc.left, t: rc.top, r: rc.right, b: rc.bottom, w: rc.width, h: rc.height },
      tb: { l: tb.left, t: tb.top, r: tb.right, b: tb.bottom, w: tb.width, h: tb.height },
      overlap,
    };
  });
  assert.ok(m.rc.w > 0 && m.rc.h > 0, `#rcShow is visible: ${JSON.stringify(m.rc)}`);
  assert.ok(m.tb.w > 0 && m.tb.h > 0, `#timebar is visible: ${JSON.stringify(m.tb)}`);
  assert.equal(m.overlap, false, `#rcShow ${JSON.stringify(m.rc)} overlaps #timebar ${JSON.stringify(m.tb)}`);
  await page.ctx.close();
});
