// Search, cards, windows, the list of sections, the version.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer, launch, openPage, waitReady, realErrors, DATA } from "./helpers.mjs";

let server, browser;
test.before(async () => { server = await startServer(); browser = await launch(); });
test.after(async () => { await browser.close(); server.srv.close(); });

async function main(hash = "#1887", extra = "") {
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en${extra}${hash}`);
  await waitReady(page);
  return page;
}
async function search(page, q) {
  await page.click("#btnSearch");
  await page.fill("#searchQ", q);
  await page.waitForSelector("#searchRes li");
}

test("search: a religious building opens its card with photographs and the layer is shown", async () => {
  const page = await main();
  await search(page, "Great Synagogue");
  await page.locator("#searchRes li", { hasText: "⛪" }).first().click();
  const pop = page.locator(".maplibregl-popup .pop");
  await pop.waitFor({ timeout: 15000 });
  assert.match(await pop.innerText(), /Great Synagogue/);
  await pop.locator(".photos img").nth(1).waitFor({ state: "attached" });
  assert.equal(await pop.locator(".photos img").count(), 2);
  assert.match(await pop.locator(".phcred").innerText(), /Commons/);
  assert.deepEqual(realErrors(page), []);
  await page.ctx.close();
});

test("search: a school opens its card and turns the layer Education on", async () => {
  const page = await main();
  await search(page, "Cycling School");
  await page.locator("#searchRes li", { hasText: "🏫" }).first().click();
  const pop = page.locator(".maplibregl-popup .pop");
  await pop.waitFor({ timeout: 15000 });
  assert.match(await pop.innerText(), /School or educational institution/);
  assert.equal(await page.isChecked("#showEdu"), true);
  await page.ctx.close();
});

test("search: a year goes to the year", async () => {
  const page = await main();
  await search(page, "1735");
  await page.locator("#searchRes li").first().click();
  await page.waitForFunction(() => window.TT_E2E.year === 1735);
  await page.ctx.close();
});

test("search: places and events are found", async () => {
  const page = await main();
  await search(page, "Krtsanisi");
  assert.ok((await page.locator("#searchRes li").count()) > 0);
  await page.ctx.close();
});

async function openSioni(w, h) {
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en#1887`, { width: w, height: h });
  await waitReady(page);
  if (w < 1100) await page.click("#btnSearch");
  else await page.click("#btnSearch");
  await page.fill("#searchQ", "Sioni");
  await page.waitForSelector("#searchRes li");
  await page.locator("#searchRes li", { hasText: "\u26EA" }).first().click();
  await page.locator(".maplibregl-popup .pop").waitFor({ timeout: 15000 });
  await page.waitForTimeout(1800);                                   // the camera flies to the object and the card is fitted when it stops
  return page;
}

for (const [w, h] of [[1280, 800], [1024, 768], [390, 844]]) {
  test(`a card opened from the search sits below the top bar and above the bottom time bar, and its close button can be clicked, ${w}x${h}`, async () => {
    const page = await openSioni(w, h);
    const m = await page.evaluate(() => {
      const b = document.querySelector(".maplibregl-popup .pop-close");
      const r = b.getBoundingClientRect();
      const pr = document.querySelector(".maplibregl-popup").getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return {
        covered: !(hit === b || b.contains(hit)),
        top: pr.top,
        bottom: pr.bottom,
        headerBottom: document.getElementById("top").getBoundingClientRect().bottom,
        tbTop: document.getElementById("timebar").getBoundingClientRect().top,
      };
    });
    assert.equal(m.covered, false, "the close button is covered by another element");
    assert.ok(m.top >= m.headerBottom - 1, `the card (top ${m.top}) is below #top (${m.headerBottom})`);
    assert.ok(m.bottom <= m.tbTop + 1, `the card (bottom ${m.bottom}) is above #timebar (${m.tbTop})`);
    await page.locator(".maplibregl-popup .pop-close").click();
    assert.equal(await page.locator(".maplibregl-popup").count(), 0);
    await page.ctx.close();
  });
}

test("Esc closes the open card of the map", async () => {
  const page = await openSioni(1280, 800);
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".maplibregl-popup").count(), 0);
  await page.ctx.close();
});

test("Esc closes an open window first and the card stays; the second Esc closes the card", async () => {
  const page = await openSioni(1280, 800);
  await page.evaluate(() => document.getElementById("btnVersion").click());      // the button lives in the window About; the changelog window is what this test closes
  await page.waitForFunction(() => !document.getElementById("infoModal").hidden);
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.getElementById("infoModal").hidden);
  assert.equal(await page.locator(".maplibregl-popup").count(), 1, "the card was closed together with the window");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".maplibregl-popup").count(), 0);
  await page.ctx.close();
});

test("events of the Isani palace (1184, 1210) have a pin at Metekhi with the place named as approximate", async () => {
  for (const [q, year] of [["Isani", 1210], ["Isani", 1184]]) {
    const page = await main();
    await search(page, q);
    const row = page.locator("#searchRes li").filter({ hasText: new RegExp(String(year)) }).first();
    assert.ok((await row.count()) > 0, `no search row for ${year}`);
    await row.click();
    const pin = page.locator(".evpinwrap");
    await pin.waitFor({ timeout: 15000 });
    assert.match(await pin.getAttribute("aria-label"), /Metekhi \(the Isani palace; the place is approximate\)/);
    await page.ctx.close();
  }
});

test("the address ?o=<id> opens the card of the object of the register", async () => {
  const page = await main("#1930", "&o=3049");
  const pop = page.locator(".maplibregl-popup .pop");
  await pop.waitFor({ timeout: 20000 });
  assert.match(await pop.innerText(), /Javakhishvili/);
  await page.ctx.close();
});

test("search finds a street by a former name and opens its card; a street without a line on the map has the card too", async () => {
  const page = await main("#1960");
  await search(page, "Kronshtadtskaya");
  const row = page.locator("#searchRes li").filter({ hasText: "Tsagareli" }).first();
  assert.ok((await row.count()) > 0, "the street is found by the former name");
  await row.click();
  await page.waitForFunction(() => !document.getElementById("infoModal").hidden, null, { timeout: 15000 });
  let body = await page.locator("#imBody").innerText();
  assert.match(body, /Archil Tsagareli Street/);
  assert.match(body, /1941–1991 · Kronshtadtskaya Street/, "the former name with the years");
  assert.match(body, /PDF p\. 194/, "the book with the page");
  await page.keyboard.press("Escape");
  await search(page, "Cholokashvili Avenue");               // the avenue has no line in OSM under this name: nogeom
  const row2 = page.locator("#searchRes li").filter({ hasText: /Ilia Chavchavadze|Chavchavadze/ }).first();
  assert.ok((await row2.count()) > 0, "the street without a line is found by a former name too");
  await row2.click();
  await page.waitForFunction(() => !document.getElementById("infoModal").hidden, null, { timeout: 15000 });
  body = await page.locator("#imBody").innerText();
  assert.match(body, /Earlier called \(the year is not named\)/, "the names without a year are in the card");
  await page.ctx.close();
});

test("the card of a street has the section 'On the street' with the buildings of the encyclopedia (the person, the role, the year)", async () => {
  const page = await main("#1960");
  await search(page, "Betlemi Rise");
  const row = page.locator("#searchRes li").filter({ hasText: "Betlemi" }).first();
  assert.ok((await row.count()) > 0, "the street is found");
  await row.click();
  await page.waitForFunction(() => !document.getElementById("infoModal").hidden, null, { timeout: 15000 });
  const body = await page.locator("#imBody").innerText();
  assert.match(body, /On the street:/);
  assert.match(body, /Building/);
  assert.match(body, /Petkhaini Staircase · Timote Beloi \(architect\) · 1850/, "the object with the person, the role and the year");
  await page.ctx.close();
});

test("the legend of the transport has a row with a sign for every kind of line, the tram of the plan of 1913 is not paler than the tram scheme", async () => {
  const page = await main("#1990");
  const rows = await page.locator("#legendbox .legend svg.lsw").count();
  assert.equal(rows, 9, "metro, railway, tram, tram scheme, avenue, main road, bridge, funicular, cable car");
  const o = await page.evaluate(() => { const m = window.TT_E2E.map; return { alpha: m.getPaintProperty("tr-line", "line-opacity"), ticks: m.getPaintProperty("tr-ticks", "line-dasharray"), funic: m.getPaintProperty("tr-funic", "line-dasharray"), cable: m.getPaintProperty("tr-cable", "line-dasharray") }; });
  assert.deepEqual(o.alpha[0], "case");
  assert.ok(o.alpha[2] < o.alpha[3] && JSON.stringify(o.alpha).includes("prec"), "the tram scheme is paler than the lines read from the plan (property prec)");
  assert.notDeepEqual(o.funic, o.cable, "the funicular and the cable car are different signs");
  assert.ok(o.ticks && o.ticks.length === 2, "the tram has cross ticks");
  await page.ctx.close();
});

test("the welcome window: short, with the numbers filled in, off in the tests and after a link; 'Do not show again' is remembered", async () => {
  const quiet = await main("#1887");
  assert.equal(await quiet.evaluate(() => document.getElementById("infoModal").hidden), true, "not shown in the tests without ?welcome=1");
  await quiet.ctx.close();
  const page = await main("#1887", "&welcome=1");
  await page.waitForFunction(() => !document.getElementById("infoModal").hidden, null, { timeout: 15000 });
  assert.equal(await page.locator("#imTitle").innerText(), 'Welcome to "Tbilisi through time"!');
  const body = await page.locator("#imBody").innerText();
  assert.doesNotMatch(body, /\{(objects|events|streets)\}/, "the numbers are filled in");
  assert.match(body, /\d[\d\s ]* heritage objects, \d+ events and \d+ streets/);
  assert.match(body, /Report a problem/, "the name of the button of the form is the real one");
  assert.ok(body.length < 700, "the text is short: " + body.length);
  await page.locator("#imBody button", { hasText: "Do not show again" }).click();
  assert.equal(await page.evaluate(() => document.getElementById("infoModal").hidden), true);
  assert.equal(await page.evaluate(() => localStorage.getItem("welcome")), "1");
  await page.ctx.close();
});

test("the card of a metro station shows the name of the selected year first and the former names with their sources", async () => {
  const tr = JSON.parse(fs.readFileSync(path.join(DATA, "transport.json"), "utf8"));
  const st = tr.features.find((f) => f.properties.id === "metrost_Liberty Square");
  const page = await main("#1980");
  const pt = await page.evaluate((c) => { const m = window.TT_E2E.map; m.jumpTo({ center: c, zoom: 16 }); return new Promise((r) => m.once("idle", () => r(m.project(c)))); }, st.geometry.coordinates);
  const box = await page.locator("#map canvas").first().boundingBox();
  await page.mouse.click(box.x + pt.x, box.y + pt.y);
  const pop = page.locator(".maplibregl-popup .pop");
  await pop.waitFor({ timeout: 15000 });
  const txt = await pop.innerText();
  assert.match(txt, /Lenin Square/, "in 1980 the station is Lenin Square: " + txt);
  assert.match(txt, /now: Liberty Square/);
  assert.match(txt, /Former names:/);
  assert.match(txt, /Lenin Square · until 1991/, "the year of the change with the source");
  await page.ctx.close();
});

test("the card of a metro station shows the project name with its source and opens the list of the stations that were not built", async () => {
  const tr = JSON.parse(fs.readFileSync(path.join(DATA, "transport.json"), "utf8"));
  const st = tr.features.find((f) => f.properties.id === "metrost_Samgori");
  const page = await main("#1980");
  const pt = await page.evaluate((c) => { const m = window.TT_E2E.map; m.jumpTo({ center: c, zoom: 16 }); return new Promise((r) => m.once("idle", () => r(m.project(c)))); }, st.geometry.coordinates);
  const box = await page.locator("#map canvas").first().boundingBox();
  await page.mouse.click(box.x + pt.x, box.y + pt.y);
  const pop = page.locator(".maplibregl-popup .pop");
  await pop.waitFor({ timeout: 15000 });
  assert.match(await pop.innerText(), /At the design stage: Navtlughi/, "the project name");
  await pop.locator("a", { hasText: "Metro stations that were not built" }).click();
  await page.waitForFunction(() => !document.getElementById("infoModal").hidden, null, { timeout: 15000 });
  const body = await page.locator("#imBody").innerText();
  assert.equal(await page.locator("#imTitle").innerText(), "Metro stations that were not built");
  assert.match(body, /Didi Dighomi · not built · Where: Didi Dighomi/);
  assert.match(body, /Rustaveli-2 · work stopped in 1992/);
  assert.equal(await page.locator("#imBody a").count(), 20, "a link to the source for every station");
  await page.ctx.close();
});

test("a square has a point on the map: the card of Heroes Square opens and the map goes to it", async () => {
  const page = await main("#1960");
  await search(page, "Heroes Square");
  await page.locator("#searchRes li").filter({ hasText: "🛣" }).filter({ hasText: /Heroes Square/ }).first().click();
  await page.waitForFunction(() => !document.getElementById("infoModal").hidden, null, { timeout: 15000 });
  assert.match(await page.locator("#imBody").innerText(), /Named after: First Heroes of the Soviet Union/);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(1800);
  const c = await page.evaluate(() => window.TT_E2E.map.getCenter());
  assert.ok(Math.abs(c.lng - 44.78248) < 0.003 && Math.abs(c.lat - 41.71317) < 0.003, "the map is at the square: " + JSON.stringify(c));
  await page.ctx.close();
});

test("the card of a street says in whose honour it is named: the description of the book with its page and a link to Wikipedia only where it is confirmed", async () => {
  const page = await main("#1960");
  await search(page, "Kita Abashidze");
  await page.locator("#searchRes li").filter({ hasText: "🛣" }).filter({ hasText: "Abashidze" }).first().click();
  await page.waitForFunction(() => !document.getElementById("infoModal").hidden, null, { timeout: 15000 });
  const body = await page.locator("#imBody").innerText();
  assert.match(body, /Named after: Kita Abashidze \(1870–1917\)/, body);
  assert.match(body, /Encyclopedia "Tbilisi\. Streets, avenues, squares" \(2008\), p\. 247/);
  const href = await page.locator("#imBody a", { hasText: /^Wikipedia \(/ }).first().getAttribute("href");
  assert.equal(href, "https://en.wikipedia.org/wiki/Kita_Abashidze");
  await page.keyboard.press("Escape");
  await search(page, "Haidar Abashidze");                     // a person with no confirmed link: the description without a link
  await page.locator("#searchRes li").filter({ hasText: "🛣" }).filter({ hasText: "Haidar Abashidze" }).first().click();
  await page.waitForFunction(() => !document.getElementById("infoModal").hidden, null, { timeout: 15000 });
  assert.match(await page.locator("#imBody").innerText(), /Named after: Haidar Abashidze \(1893–1966\)/);
  assert.equal(await page.locator("#imBody a", { hasText: /^Wikipedia \(/ }).count(), 0, "no link without a confirmation");
  await page.keyboard.press("Escape");
  await search(page, "Soso Abzianidze");                      // a street without a history of names: a card without a line, with the namesake and the page of the book
  await page.locator("#searchRes li").filter({ hasText: "🛣" }).filter({ hasText: "Abzianidze" }).first().click();
  await page.waitForFunction(() => !document.getElementById("infoModal").hidden, null, { timeout: 15000 });
  const b2 = await page.locator("#imBody").innerText();
  assert.match(b2, /Soso \(Koba\) Abzianidze Street/);
  assert.match(b2, /Named after: Soso Abzianidze/);
  assert.match(b2, /PDF p\. 10/, "the page of the book of the street");
  await page.ctx.close();
});

test("the metro stations are found by search in Russian by the translated names, and there is no transliteration of the Georgian name", async () => {
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=ru#2020`);
  await waitReady(page);
  await search(page, "Государственный университет");
  const rows = await page.locator("#searchRes li").allInnerTexts();
  assert.ok(rows.some((t) => /Государственный университет/.test(t) && /станция метро/i.test(t)), "the station is found: " + rows.join(" | "));
  assert.ok(!rows.some((t) => /Сахельмципо/.test(t)), "no transliteration");
  await page.locator("#searchRes li").filter({ hasText: "Ⓜ" }).first().click();
  await page.locator(".maplibregl-popup .pop").waitFor({ timeout: 15000 });
  assert.match(await page.locator(".maplibregl-popup .pop h3").innerText(), /Государственный университет/);
  await page.ctx.close();
});

test("the years without tram lines on the map (1923-1961, 1905-1912) say that there was a tram", async () => {
  const page = await main("#1923");
  assert.match(await page.locator("#trevents").textContent(), /There was a tram in these years/, "1923: the first year after the plan of 1913");
  await page.evaluate(() => { location.hash = "#1940"; });
  await page.waitForFunction(() => /about 84 km/.test(document.getElementById("trevents").textContent), null, { timeout: 15000 });
  await page.ctx.close();
});

test("the list of the old street names shows the encyclopedia as text with the page where the street has no link", async () => {
  const page = await main("#1960");
  const txt = await page.locator("#stnames").textContent();
  assert.match(txt, /Kutuzov/, "the Kutuzov Street of 1960 is in the list");
  assert.match(txt, /\[Tbilisi\. Streets, avenues, squares[^\]]*PDF p\. 40\]/, "the book reference with the page stands as text");
  const hrefs = await page.locator("#stnames a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  assert.ok(hrefs.length > 0 && hrefs.every((h) => /^https?:/.test(h)), "the streets with a source have a real link");
  await page.ctx.close();
});

test("the card of an event from a textbook shows the book with the page as text, a Wikipedia source stays a link", async () => {
  for (const [q, year, bookOnly] of [["Primakov", 1997, true], ["Erivan Square", 1907, false]]) {
    const page = await main(`#${year}`);
    await search(page, q);
    const row = page.locator("#searchRes li").filter({ hasText: new RegExp(String(year)) }).first();
    assert.ok((await row.count()) > 0, `no search row for ${q}`);
    await row.click();
    await page.waitForFunction(() => !document.getElementById("infoModal").hidden, null, { timeout: 15000 });
    const body = page.locator("#imBody");
    assert.match(await body.innerText(), /Muskhelishvili[^\n]*PDF p\. \d+/, "the book reference with the page is in the card");
    const links = await body.locator("a").evaluateAll((as) => as.map((a) => a.textContent));
    assert.ok(!links.some((t) => /Muskhelishvili/.test(t)), "the book is not a link");
    if (bookOnly) assert.equal(links.length, 0, "an event with a book source only has no link");
    else assert.ok(links.some((t) => /wikipedia/i.test(t)), "the Wikipedia source is still a link");
    await page.ctx.close();
  }
});

test("the list of sections leads to the other pages and keeps the language", async () => {
  const page = await main("#1887");
  await page.selectOption("#pagesSel", "entrances/");
  await page.waitForURL(/\/entrances\/\?lang=en/);
  assert.equal(await page.locator("#pagesSel").inputValue(), "../entrances/");
  await page.selectOption("#pagesSel", "../run/");
  await page.waitForURL(/\/run\/\?lang=en/);
  await page.selectOption("#pagesSel", "../");
  await page.waitForURL(/\/\?lang=en/);
  await page.ctx.close();
});

test("the window Views lists all the pictures and opens the viewer", async () => {
  const page = await main("#1905");
  const views = JSON.parse(fs.readFileSync(path.join(DATA, "views.json"), "utf8"));
  await page.click("#btnViews");
  await page.check("#viewsAll");
  await page.waitForFunction((n) => document.querySelectorAll("#vgrid button").length === n, views.length, { timeout: 15000 });
  assert.ok((await page.locator("#vgrid button", { hasText: /Fedoseev/ }).count()) >= 1);
  await page.locator("#vgrid button").first().click();
  await page.waitForFunction(() => { const m = document.getElementById("viewModal"); return m && !m.hidden; });
  await page.ctx.close();
});

test("the button of the version shows the current version of the changelog", async () => {
  const page = await main();
  const log = JSON.parse(fs.readFileSync(path.join(DATA, "changelog.json"), "utf8"));
  const want = "v" + log[0].version.replace(/\.0$/, "");
  assert.equal((await page.textContent("#btnVersion")).trim(), want);
  await page.ctx.close();
});

test("the map is not black: the canvas exists and has the size of the window", async () => {
  const page = await main();
  const box = await page.locator(".maplibregl-canvas").first().boundingBox();
  assert.ok(box.width > 600 && box.height > 400);
  await page.ctx.close();
});

test("MiniSearch: museum opens without error, undated register o:3394 opens, folk names & translated addresses match", async () => {
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=ru#2020`);
  await waitReady(page);
  const loaded = page.waitForResponse((r) => r.url().includes("data/search_index.json") && r.status() === 200, { timeout: 15000 });
  await page.click("#btnSearch");
  await loaded;
  await page.waitForFunction(() => Boolean(window.MiniSearch), null, { timeout: 10000 });

  for (const q of ["Нахаловка", "Кувшины Рике", "Aghmashenebeli 39", "Агмашенебели 39"]) {
    await page.fill("#searchQ", q);
    await page.waitForSelector("#searchRes li[data-i]", { timeout: 5000 });
    assert.ok((await page.locator("#searchRes li[data-i]").count()) >= 1, `expected results for "${q}"`);
  }

  await page.fill("#searchQ", "Джанашиа");
  const musRow = page.locator("#searchRes li[data-i]").filter({ hasText: /Музей Грузии/ }).first();
  await musRow.waitFor({ timeout: 5000 });
  await musRow.click();
  await page.locator(".maplibregl-popup .pop").waitFor({ timeout: 15000 });
  await page.keyboard.press("Escape");

  const page2 = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=ru&o=o:3394#1887`);
  await waitReady(page2);
  await page2.locator(".maplibregl-popup .pop").waitFor({ timeout: 15000 });
  await page2.ctx.close();
  await page.ctx.close();
});

test("fallback search (without search_index.json): finds undated register object o:3394 and opens its card", async () => {
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=ru#1887`);
  await page.route("**/data/search_index.json*", (route) => route.abort());
  await waitReady(page);
  await page.click("#btnSearch");
  await page.fill("#searchQ", "Петриашвили 35");
  const row = page.locator("#searchRes li[data-i]").filter({ hasText: "Петриашвили" }).first();
  await row.waitFor({ timeout: 10000 });
  assert.match(await row.innerText(), /неизвестна \(в реестре не указана\)/i);
  await row.click();
  await page.locator(".maplibregl-popup .pop").waitFor({ timeout: 15000 });
  assert.match(await page.locator(".maplibregl-popup .pop").innerText(), /Петриашвили\/35/);
  await page.ctx.close();
});

test("unified catalog search: deduplicates multi-layer objects, shows address and period, and offers back-to-search", async () => {
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=ru#1887`);
  await waitReady(page);
  await page.click("#btnSearch");
  await page.waitForFunction(() => Boolean(window.MiniSearch), null, { timeout: 10000 });
  await page.fill("#searchQ", "Атешга");
  await page.waitForSelector("#searchRes li[data-i]", { timeout: 5000 });
  const ateshRows = await page.locator("#searchRes li[data-i]").filter({ hasText: "Атешга" }).allInnerTexts();
  assert.equal(ateshRows.length, 1, "Ateshgah is deduplicated to 1 catalog row: " + JSON.stringify(ateshRows));
  await page.fill("#searchQ", "Петриашвили 35");
  const pRow = page.locator("#searchRes li[data-i]").filter({ hasText: "Петриашвили" }).first();
  await pRow.waitFor({ timeout: 5000 });
  assert.match(await pRow.innerText(), /Петриашвили\/35/);
  await pRow.click();
  const backBtn = page.locator(".maplibregl-popup .backsearch");
  await backBtn.waitFor({ timeout: 15000 });
  await backBtn.click();
  await page.waitForSelector("#search:not([hidden])");
  assert.equal(await page.inputValue("#searchQ"), "Петриашвили 35");
  await page.ctx.close();
});

test("phone photo viewer keeps both arrows at opposite edges and steps in both directions", async () => {
  const page = await openPage(browser, server.url + "/?e2e=1&base=off&nostats=1&lang=en#1913", { width: 390, height: 844 });
  try {
    // Use a fixed image size even when external photo requests are blocked.
    await page.route("**/*", route => route.request().resourceType() === "image" && !route.request().url().startsWith(server.url)
      ? route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="750" height="1000"/>' })
      : route.fallback());
    await waitReady(page);
    await search(page, "Great Synagogue");
    await page.locator("#searchRes li", { hasText: "⛪" }).first().click();
    await page.locator(".photos img").first().click();
    await page.waitForFunction(() => document.getElementById("pbImg").naturalWidth > 0, null, { timeout: 5000 });
    const [prev, next] = await Promise.all(["#pbPrev", "#pbNext"].map(id => page.locator(id).boundingBox()));
    assert.ok(prev.x + prev.width < 100 && next.x > 290, "arrows leave the center clear");
    await page.click("#pbNext");
    assert.match(await page.textContent("#pbCap"), /2 \/ 2/);
    await page.click("#pbPrev");
    assert.match(await page.textContent("#pbCap"), /1 \/ 2/);
  } finally { await page.ctx.close(); }
});

test("run route shows the sourced detail and photo credit for each stop in all languages", async () => {
  const data = JSON.parse(fs.readFileSync(new URL("../../data/curated/run_supplement.json", import.meta.url), "utf8"));
  for (const [lang, width] of [["ru", 360], ["ka", 390], ["en", 1280]]) {
    const page = await openPage(browser, server.url + "/run/?lang=" + lang + "&nostats=1", { width });
    await page.locator("#s57 h2").waitFor();
    const cards = await page.locator("#cards .card").evaluateAll(nodes => nodes.map(node => ({
      number: node.id.slice(1),
      text: node.querySelector(".detail")?.textContent,
      links: [...node.querySelectorAll(".links a")].map(a => a.href),
      images: [...node.querySelectorAll("figure")].map(figure => ({
        src: figure.querySelector("img").src,
        credit: figure.querySelector("a").textContent,
        url: figure.querySelector("a").href,
        archive: !!figure.querySelector(".archive"),
      })),
    })));
    assert.equal(cards.length, 57);
    for (const { number, text, links, images } of cards) {
      const row = data[number];
      assert.ok(text && text === row.texts[lang], lang + " stop " + number);
      assert.ok(links.includes(row.source), row.source);
      if (row.registryPhoto) assert.ok(links.includes(row.registryPhoto));
      assert.equal(images.length, row.photos.length);
      for (const photo of row.photos) {
        const image = images.find(i => i.src === photo.thumb);
        assert.equal(image.url, photo.page);
        assert.ok(image.credit.includes(photo.author) && image.credit.includes(photo.license));
        assert.equal(image.archive, !!photo.archive);
      }
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(page.errors.filter(x => x.startsWith("pageerror:")), []);
    await page.ctx.close();
  }
});

test("route stops open a full description without leaving the current card", async () => {
  for (const [pageName, file] of [["run", "run_trc2026"], ["entrances", "entrances"], ["lost", "lost_tours"], ["museums", "museum_tours"], ["mtskheta", "mtskheta_tour"]]) {
    const source = JSON.parse(fs.readFileSync(path.join(DATA, file + ".json"), "utf8"));
    const stops = source.sights || source.parts[0].stops;
    const p = await openPage(browser, server.url + "/" + pageName + "/?lang=ru&nostats=1", {width:390, height:844});
    try {
      const buttons = p.locator(".stop-details");
      await buttons.first().waitFor({timeout:12000});
      assert.equal(await buttons.count(), stops.length);
      const before = p.url();
      await buttons.first().click();
      const reader = p.getByRole("dialog", {name:stops[0].name.ru});
      await reader.waitFor();
      const first = pageName === "run" ? JSON.parse(fs.readFileSync(path.join(DATA, "run_details.json"), "utf8")).sights["1"] : stops[0];
      assert.ok((await reader.textContent()).includes(first.desc.ru));
      if (pageName === "run" || pageName === "entrances") await reader.locator(".stop-passport").waitFor({timeout:8000});
      await reader.getByRole("button", {name:"Закрыть"}).click();
      assert.equal(await reader.count(), 0);
      assert.equal(p.url(), before);
    } finally { await p.ctx.close(); }
  }
});

test("lost buildings (incl. string IDs rike_pitchers & pompey_bridge) are searchable, rendered on lost-dot, and show note description", async () => {
  for (const [q, lid, expectNote] of [
    ["Кувшины Рике", "rike_pitchers", "Футуристический комплекс"],
    ["Помпеев мост", "pompey_bridge", "Помпеев мост"],
  ]) {
    const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=ru#2026`);
    try {
      await waitReady(page);
      await page.click("#btnSearch");
      await page.fill("#searchQ", q);
      await page.waitForSelector("#searchRes li[data-i]", { timeout: 8000 });
      await page.locator("#searchRes li[data-i]").first().click();
      const pop = page.locator(".maplibregl-popup .pop");
      await pop.waitFor({ timeout: 10000 });
      const txt = await pop.innerText();
      assert.ok(txt.includes(expectNote), `lost ${lid} card missing description '${expectNote}'`);
      await page.waitForFunction(() => !window.TT_E2E.map.isMoving(), null, { timeout: 5000 });
      await page.evaluate(() => new Promise((r) => {
        const m = window.TT_E2E.map;
        if (m.isMoving() || !m.areTilesLoaded()) m.once("idle", r);
        else m.once("render", () => setTimeout(r, 50));
      }));
      const renderedIds = await page.evaluate(() => {
        const m = window.TT_E2E.map;
        return m.queryRenderedFeatures({ layers: ["lost-dot"] }).map((f) => String(f.properties._lid));
      });
      assert.ok(renderedIds.includes(lid), `lost ${lid} pin not rendered on lost-dot: ${JSON.stringify(renderedIds)}`);
      assert.deepEqual(realErrors(page), []);
    } finally { await page.ctx.close(); }
  }
});
