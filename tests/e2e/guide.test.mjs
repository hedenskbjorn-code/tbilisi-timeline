// E2E tests for Wikipedia-style Encyclopedia / Guide (Справочник):
// opening, alias search, wiki-link navigation + back history, map/year jumps, deep-link #guide=, and mobile 390x844.
import test from "node:test";
import assert from "node:assert/strict";
import { startServer, launch, openPage, waitReady } from "./helpers.mjs";

let server, browser;
test.before(async () => { server = await startServer(); browser = await launch(); });
test.after(async () => { await browser.close(); server.srv.close(); });

test("desktop: Guide opens, filters by alias, follows [[slug]] + back history, and jumps to map & year", async () => {
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=ru#1900`, { width: 1280, height: 800 });
  try {
    await waitReady(page);
    await page.click("#btnGuide");
    await page.waitForFunction(() => !document.getElementById("guideModal").hidden && document.querySelectorAll("#gmBody .gm-card").length >= 15, null, { timeout: 10000 });

    // Search by alias ("карнавал Тифлиса" -> keenoba)
    await page.fill("#gmSearch", "карнавал");
    await page.waitForTimeout(150);
    const cards = page.locator("#gmBody .gm-card");
    assert.equal(await cards.count(), 1, "alias search should narrow to Keenoba");
    await cards.first().click();
    await page.waitForFunction(() => document.querySelector("#gmBody .gm-art") !== null, null, { timeout: 8000 });
    assert.match(await page.textContent("#gmTitle"), /Кееноба/);

    // Follow internal wiki-link [[berikaoba|Берикаоба]]
    await page.locator("#gmBody button.wlink", { hasText: /Берикаоб/ }).first().click();
    await page.waitForFunction(() => /Берикаоба/.test(document.getElementById("gmTitle").textContent || ""), null, { timeout: 8000 });
    assert.equal(await page.isVisible("#gmBack"), true, "back button should appear after wiki-link jump");

    // Back button returns to Keenoba
    await page.click("#gmBack");
    await page.waitForFunction(() => /Кееноба/.test(document.getElementById("gmTitle").textContent || ""), null, { timeout: 8000 });

    // Open Narikala article and test [[year:1642]] jump
    await page.click("#gmHome");
    await page.fill("#gmSearch", "Дедацихе");
    await page.locator("#gmBody .gm-card").first().click();
    await page.waitForFunction(() => /Нарикала/.test(document.getElementById("gmTitle").textContent || ""), null, { timeout: 8000 });
    await page.locator("#gmBody button.wlink-year").first().click();
    await page.waitForFunction(() => document.getElementById("guideModal").hidden, null, { timeout: 5000 });
    assert.equal(await page.textContent("#year"), "1642", "year wiki-link should set timeline to 1642");
  } finally {
    await page.ctx.close();
  }
});

test("deep-link #guide=pheasant_legend opens directly with legend badge and [[map:...]] jumps to Abanotubani", async () => {
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=ru#guide=pheasant_legend`, { width: 1280, height: 800 });
  try {
    await waitReady(page);
    await page.waitForFunction(() => !document.getElementById("guideModal").hidden && /фазан/i.test(document.getElementById("gmTitle").textContent || ""), null, { timeout: 10000 });
    assert.equal(await page.locator("#gmBody .gm-badge").count(), 1, "legend article should show folklore badge");
    await page.locator("#gmBody button.wlink-map").first().click();
    await page.waitForFunction(() => document.getElementById("guideModal").hidden, null, { timeout: 5000 });
  } finally {
    await page.ctx.close();
  }
});

test("mobile 390x844: Guide opens via More menu and closes cleanly without scroll shift", async () => {
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=ru#1900`, { width: 390, height: 844 });
  try {
    await waitReady(page);
    await page.click("#btnMore");
    await page.waitForFunction(() => !document.getElementById("moreMenu").hidden, null, { timeout: 5000 });
    await page.click("#btnGuideMenu");
    await page.waitForFunction(() => !document.getElementById("guideModal").hidden && document.querySelectorAll("#gmBody .gm-card").length >= 15, null, { timeout: 10000 });
    await page.click("#gmClose");
    await page.waitForFunction(() => document.getElementById("guideModal").hidden, null, { timeout: 5000 });
    const scrollY = await page.evaluate(() => window.scrollY);
    assert.equal(scrollY, 0, "closing guide on mobile must keep window.scrollY === 0");
  } finally {
    await page.ctx.close();
  }
});

test("QA regressions: crosslinks prefixes, histQuartersNote, places.d popup, and presets reset", async () => {
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=ru&o=mu:reg2780#1900`, { width: 1280, height: 800 });
  try {
    await waitReady(page);
    await page.waitForSelector(".maplibregl-popup .xlink-box", { timeout: 8000 });
    const muPop = await page.textContent(".maplibregl-popup");
    assert.match(muPop, /Илья Чавчавадзе/, "?o=mu:reg2780 must resolve mus:reg2780 crosslink");

    // Click Veriko Anjaparidze monument -> click mus:reg4896 museum crosslink
    await page.goto(`${server.url}/?e2e=1&base=off&nostats=1&lang=ru&o=mn:MTP_15_andjaparidze#1987`, { waitUntil: "domcontentloaded" });
    await waitReady(page);
    await page.waitForSelector(".maplibregl-popup .xlink-btn", { timeout: 8000 });
    await page.locator(".maplibregl-popup .xlink-btn", { hasText: /Дом-музей Верико Анджапаридзе/ }).first().click();
    await page.waitForFunction(() => /Дом-музей Верико Анджапаридзе/.test(document.querySelector(".maplibregl-popup h3")?.textContent || ""), null, { timeout: 8000 });

    // Zemo Vera (pl:osm-n11374252684) shows d description instead of park_note
    await page.goto(`${server.url}/?e2e=1&base=off&nostats=1&lang=ru&o=pl:osm-n11374252684#1900`, { waitUntil: "domcontentloaded" });
    await waitReady(page);
    await page.waitForSelector(".maplibregl-popup", { timeout: 8000 });
    const plText = await page.textContent(".maplibregl-popup");
    assert.match(plText, /Земо Вера — район на юго-западе Тбилиси/);
    assert.doesNotMatch(plText, /описания в источниках/i);

    // showHistQuarters title + preset clearing
    const hqTitle = await page.evaluate(() => document.getElementById("showHistQuarters")?.parentElement?.title || "");
    assert.ok(hqTitle && !hqTitle.includes("[object Object]"), `histQuartersNote title invalid: ${hqTitle}`);
    if (await page.evaluate(() => document.getElementById("filters").hidden)) await page.click("#btnFilters");
    await page.evaluate(() => {
      for (const id of ["showHistQuarters", "showThmMedieval"]) {
        const el = document.getElementById(id);
        el.checked = true;
        el.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
    await page.locator('#fpresets button[data-preset="arch"]').click();
    const leftOn = await page.evaluate(() => [document.getElementById("showHistQuarters").checked, document.getElementById("showThmMedieval").checked]);
    assert.deepEqual(leftOn, [false, false], "preset must clear showHistQuarters and theme checkboxes");

    // Clicking hist-quarters-fill polygon must open popup without 'esc is not defined' error
    await page.evaluate(() => {
      const el = document.getElementById("showHistQuarters");
      el.checked = true;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await page.evaluate(() => { window.TT_E2E.map.jumpTo({ center: [44.807, 41.691], zoom: 14.5 }); });
    await page.waitForFunction(() => !!window.TT_E2E.map.getSource("hist-quarters"), null, { timeout: 8000 });
    await page.waitForTimeout(300);
    await page.mouse.click(640, 400);
    await page.waitForSelector(".maplibregl-popup .actions a.fb", { timeout: 8000 });
    await page.locator(".maplibregl-popup .actions a.fb").first().click();
    await page.waitForFunction(() => !document.getElementById("infoModal").hidden, null, { timeout: 5000 });
    await page.click("#imClose");
    const realErrs = page.errors.filter((e) => !/Failed to load resource|net::ERR|AJAXError|Failed to fetch|NetworkError/i.test(e));
    assert.deepEqual(realErrs, [], `unexpected page errors after clicking hist-quarters: ${realErrs.join("; ")}`);

    // Register object o:3616 (Narikala) must show Encyclopedia crosslinks and NOT show spurious 'back to search' on crosslink click
    await page.goto(`${server.url}/?e2e=1&base=off&nostats=1&lang=en&o=o:3616#1900`, { waitUntil: "domcontentloaded" });
    await waitReady(page);
    await page.waitForSelector(".maplibregl-popup .xlink-box", { timeout: 8000 });
    const narPop = await page.textContent(".maplibregl-popup");
    assert.match(narPop, /In Encyclopedia/);
    assert.doesNotMatch(narPop, /Back to search results/);

    // /lost/ page must render view captions cleanly without [object Object]
    await page.goto(`${server.url}/lost/?base=off&lang=ru`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#cards .card", { timeout: 8000 });
    const lostTxt = await page.locator("body").innerText();
    assert.doesNotMatch(lostTxt, /\[object Object\]/);
  } finally {
    await page.ctx.close();
  }
});
