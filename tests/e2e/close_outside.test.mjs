// On a phone every window and panel closes by a tap beside it: the windows of the modal kind (details, views, the form of the report, the welcome) by a tap on their backdrop, the cards of the map by a tap on the map,
// the panels (Info, Filters, Views), the search window and the menu by a tap on an empty place.
import test from "node:test";
import assert from "node:assert/strict";
import { startServer, launch, openPage, waitReady } from "./helpers.mjs";

let server, browser;
test.before(async () => { server = await startServer(); browser = await launch(); });
test.after(async () => { await browser.close(); server.srv.close(); });

const vis = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e || e.hidden) return false; const r = e.getBoundingClientRect(); const st = getComputedStyle(e); return r.width > 2 && r.height > 2 && st.display !== "none" && st.visibility !== "hidden"; }, sel);
async function run(name, fn) {
  test("on a phone: " + name, async () => {
    const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en#1960`, { width: 390, height: 844 });
    try { await waitReady(page); assert.equal(await fn(page), true, name); } finally { await page.ctx.close(); }
  });
}
const tap = async (page, x, y) => { await page.mouse.click(x, y); await page.waitForTimeout(500); };

await run("info window (street card): tap in the corner", async (p) => {
  await p.click("#btnSearch"); await p.fill("#searchQ", "Kita Abashidze"); await p.locator("#searchRes li").filter({ hasText: "🛣" }).first().click();
  await p.waitForFunction(() => !document.getElementById("infoModal").hidden, null, { timeout: 15000 });
  await tap(p, 5, 5); return !(await vis(p, "#infoModal"));
});
await run("viewer of the views: tap in the corner", async (p) => {
  await p.click("#btnViews"); await p.check("#viewsAll"); await p.locator("#vgrid button").first().click();
  await p.waitForFunction(() => !document.getElementById("viewModal").hidden, null, { timeout: 5000 });
  await tap(p, 5, 5); return !(await vis(p, "#viewModal"));
});
await run("the list window Views: tap on the map below", async (p) => {
  await p.click("#btnViews"); await p.waitForTimeout(500);
  if (!(await vis(p, "#views"))) throw new Error("the window was not open before the tap");
  await tap(p, 195, 834); return !(await vis(p, "#views"));
});
await run("form 'report a problem': tap in the corner", async (p) => {
  await p.evaluate(() => document.getElementById("fbOpen").click());
  await p.waitForFunction(() => !document.getElementById("fbModal").hidden, null, { timeout: 5000 });
  await tap(p, 5, 5); return !(await vis(p, "#fbModal"));
});
await run("panel Filters: tap on the map", async (p) => {
  await p.click("#btnFilters"); await p.waitForTimeout(500);
  if (!(await vis(p, "#filters"))) throw new Error("the window was not open before the tap");
  await tap(p, 195, 834); return !(await vis(p, "#filters"));
});
await run("panel Info: tap on the map", async (p) => {
  if (!(await vis(p, "#side"))) await p.click("#btnInfo");
  await p.waitForTimeout(400);
  if (!(await vis(p, "#side"))) throw new Error("the window was not open before the tap");
  await tap(p, 195, 834); return !(await vis(p, "#side"));
});
await run("search window: tap on the map", async (p) => {
  await p.click("#btnSearch"); await p.waitForTimeout(400);
  if (!(await vis(p, "#search"))) throw new Error("the window was not open before the tap");
  await tap(p, 195, 450); return !(await vis(p, "#search"));
});
await run("menu more: tap on the map", async (p) => {
  if (!(await vis(p, "#btnMore"))) return "no button";
  await p.click("#btnMore"); await p.waitForTimeout(400);
  if (!(await vis(p, "#moreMenu"))) throw new Error("the window was not open before the tap");
  await tap(p, 195, 450); return !(await vis(p, "#moreMenu"));
});
await run("card on the map (popup): tap on the map beside it", async (p) => {
  await p.click("#btnSearch"); await p.fill("#searchQ", "Mushtaidi"); await p.locator("#searchRes li").first().click();
  await p.waitForSelector(".maplibregl-popup", { timeout: 15000 }); await p.waitForTimeout(1800);
  const pt = await p.evaluate(() => {
    const r = document.querySelector(".maplibregl-popup").getBoundingClientRect();
    const mapEl = document.getElementById("map");
    for (const y of [Math.round(r.top - 24), Math.round(r.bottom + 24), 120, 260, 420, 520]) {
      for (const x of [195, 30, 360]) {
        if (y < 60 || y > 780) continue;
        const hit = document.elementFromPoint(x, y);
        if (hit && mapEl.contains(hit) && !hit.closest(".maplibregl-popup,.maplibregl-ctrl")) return { x, y };
      }
    }
    return { x: 195, y: 120 };
  });
  await tap(p, pt.x, pt.y); return (await p.locator(".maplibregl-popup").count()) === 0;
});
await run("welcome window: tap in the corner", async (p) => {
  await p.goto(`${server.url}/?e2e=1&base=off&nostats=1&lang=en&welcome=1#1960`); await waitReady(p);
  await p.waitForFunction(() => !document.getElementById("infoModal").hidden, null, { timeout: 15000 });
  await tap(p, 5, 5); return !(await vis(p, "#infoModal"));
});

test("phone Bazaleti sheet survives a pan and closes with its pin on a background tap", async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: "block" });
  try {
    await ctx.route(u => !["127.0.0.1", "localhost"].includes(u.hostname), r => r.abort());
    const page = await ctx.newPage();
    await page.goto(server.url + "/?e2e=1&base=off&nostats=1&lang=ru#1913");
    await waitReady(page);
    await page.tap("#btnSearch");
    await page.fill("#searchQ", "Базалети");
    await page.locator("#searchRes li").filter({ hasText: /1626/ }).first().tap();
    await page.waitForSelector("#infoModal.sheet:not([hidden])");
    await page.waitForFunction(() => !window.TT_E2E.map.isMoving());
    await page.locator("#imTitle").tap();
    assert.ok(await vis(page, "#infoModal"));
    await page.mouse.move(100, 180);
    await page.mouse.down();
    await page.mouse.move(170, 200, { steps: 8 });
    await page.mouse.up();
    assert.ok(await vis(page, "#infoModal"));
    await page.touchscreen.tap(100, 180);
    await page.waitForSelector("#infoModal[hidden]", { state: "attached", timeout: 3000 });
    assert.equal(await page.locator(".evpinwrap").count(), 0);
  } finally { await ctx.close(); }
});

test("phone: closing bibliography restores visible top controls and timebar", async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: "block" });
  try {
    await ctx.route(u => !["127.0.0.1", "localhost"].includes(u.hostname), r => r.abort());
    const page = await ctx.newPage();
    await page.goto(server.url + "/?e2e=1&base=off&nostats=1&lang=ru#1960");
    await waitReady(page);
    await page.tap("#btnMore");
    await page.waitForSelector("#moreMenu:not([hidden])");
    await page.tap("#btnAbout");
    await page.waitForSelector("#aboutModal:not([hidden])");
    assert.equal(await vis(page, "#authorNote"), true, "authorNote should be visible in #aboutModal");
    await page.tap("#about summary");
    await page.tap("#btnBiblio");
    await page.waitForSelector("#infoModal:not([hidden])");
    await page.waitForFunction(() => (document.querySelectorAll("#imBody div").length > 5));
    await page.evaluate(() => {
      const box = document.querySelector("#infoModal .modalbox");
      if (box) box.scrollTop = box.scrollHeight;
    });
    await page.tap("#imClose");
    await page.waitForSelector("#infoModal[hidden]", { state: "attached", timeout: 3000 });
    const state = await page.evaluate(() => {
      const inView = (sel) => {
        const e = document.querySelector(sel);
        if (!e || e.hidden) return false;
        const r = e.getBoundingClientRect();
        const st = getComputedStyle(e);
        return st.display !== "none" && st.visibility !== "hidden" && r.width > 2 && r.height > 2 && r.top >= 0 && r.bottom <= window.innerHeight;
      };
      return {
        scrollY: window.scrollY,
        infoHidden: document.getElementById("infoModal").hidden,
        aboutHidden: document.getElementById("aboutModal").hidden,
        top: inView("#top"),
        more: inView("#btnMore"),
        timebar: inView("#timebar")
      };
    });
    assert.equal(state.scrollY, 0);
    assert.equal(state.infoHidden, true);
    assert.equal(state.aboutHidden, true);
    assert.equal(state.top, true);
    assert.equal(state.more, true);
    assert.equal(state.timebar, true);
  } finally { await ctx.close(); }
});

test("map popup card shows a visible Close button at the bottom (desktop & phone) and closes on click", async () => {
  for (const [lang, label] of [["ru", "Закрыть"], ["en", "Close"], ["ka", "დახურვა"]]) {
    const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=${lang}&o=pq:node12495478905#1887`, { width: 1280, height: 800 });
    try {
      await waitReady(page);
      const btn = page.locator(".maplibregl-popup .pop-foot .pop-close");
      await btn.waitFor({ state: "visible", timeout: 15000 });
      assert.equal(await page.locator(".maplibregl-popup-close-button").count(), 0);
      assert.equal((await btn.innerText()).trim(), label);
      const order = await page.evaluate(() => {
        const c = document.querySelector(".maplibregl-popup-content");
        const pop = c.querySelector(".pop");
        const foot = c.querySelector(".pop-foot");
        const br = foot.getBoundingClientRect();
        const cr = c.getBoundingClientRect();
        return !!pop && !!foot && c.lastElementChild === foot && br.top >= cr.top && br.bottom <= cr.bottom + 1;
      });
      assert.equal(order, true, "Close footer is sticky and visible inside popup viewport");
      await btn.click();
      await page.waitForFunction(() => document.querySelectorAll(".maplibregl-popup").length === 0, null, { timeout: 5000 });
      assert.equal(new URL(page.url()).searchParams.get("o"), null);
    } finally { await page.ctx.close(); }
  }

  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: "block" });
  try {
    await ctx.route(u => !["127.0.0.1", "localhost"].includes(u.hostname), r => r.abort());
    const page = await ctx.newPage();
    await page.goto(`${server.url}/?e2e=1&base=off&nostats=1&lang=ru&o=pq:node12495478905#1887`);
    await waitReady(page);
    const btn = page.locator(".maplibregl-popup .pop-foot .pop-close");
    await btn.waitFor({ state: "visible", timeout: 15000 });
    assert.equal(await page.locator(".maplibregl-popup-close-button").count(), 0);
    const m = await page.evaluate(() => {
      const c = document.querySelector(".maplibregl-popup-content").getBoundingClientRect();
      const b = document.querySelector(".maplibregl-popup .pop-foot .pop-close").getBoundingClientRect();
      return { h: b.height, visibleInSheet: b.top >= c.top && b.bottom <= c.bottom + 1 };
    });
    assert.ok(m.h >= 44, `phone Close button height must be >= 44 px, got ${m.h}`);
    assert.equal(m.visibleInSheet, true, "phone Close button must be visible immediately without scrolling");
    await btn.tap();
    await page.waitForFunction(() => document.querySelectorAll(".maplibregl-popup").length === 0, null, { timeout: 5000 });
  } finally { await ctx.close(); }
});
