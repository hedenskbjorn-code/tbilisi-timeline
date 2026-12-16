import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer, launch, openPage, waitReady, DATA } from "./helpers.mjs";

let server, browser, page;
test.before(async () => {
  server = await startServer();
  browser = await launch();
  page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en#2026`);
  await waitReady(page);
});
test.after(async () => { await page.ctx.close(); await browser.close(); server.srv.close(); });

async function clickCoords(lon, lat, zoom = 19) {
  await page.evaluate(() => document.querySelectorAll(".maplibregl-popup-close-button").forEach((b) => b.click()));
  const pt = await page.evaluate(([lo, la, z]) => {
    const m = window.TT_E2E.map;
    m.jumpTo({ center: [lo, la], zoom: z });
    return new Promise((r) => m.once("idle", () => r(m.project([lo, la]))));
  }, [lon, lat, zoom]);
  const box = await page.locator("#map canvas").first().boundingBox();
  await page.mouse.click(box.x + pt.x, box.y + pt.y);
  const pop = page.locator(".maplibregl-popup .pop");
  await pop.waitFor({ timeout: 15000 });
  return pop;
}

test("overlapping plaques near Levan Paliashvili (node12512156240) open a picker and select target card", async () => {
  await page.check("#showPlq");
  await page.waitForFunction(() => window.TT_E2E.map.getSource("plqs"), null, { timeout: 20000 });
  const pop = await clickCoords(44.751054, 41.724529, 19);
  const picks = pop.locator(".pick-item");
  assert.ok(await picks.count() >= 2, "picker lists multiple overlapping plaques");
  await pop.locator(".pick-item", { hasText: "Levan Paliashvili" }).click();
  const h = await pop.locator("h3").innerText();
  assert.equal(h, "Levan Paliashvili");
});

test("overlapping undated plaques near Shota Panjakidze (node12834705906) open a picker and select target card", async () => {
  await page.check("#showPlqUndated");
  await page.waitForTimeout(300);
  const pop = await clickCoords(44.752631, 41.725079, 19);
  const picks = pop.locator(".pick-item");
  assert.ok(await picks.count() >= 4, "picker lists stacked plaques on the facade");
  await pop.locator(".pick-item", { hasText: "Shota Panjakidze" }).click();
  const h = await pop.locator("h3").innerText();
  assert.equal(h, "Shota Panjakidze");
});

test("overlapping register monuments within 10px open a picker", async () => {
  await page.uncheck("#showPlq");
  await page.check("#showResid");
  await page.waitForTimeout(300);
  const mons = JSON.parse(fs.readFileSync(path.join(DATA, "monuments.json"), "utf8")).features;
  const byCoord = new Map();
  let pairCoord = null;
  for (const f of mons) {
    const p = f.properties;
    if (f.geometry?.type !== "Point" || !p || p.dup || p.unc || p.y0 == null || p.y0 > 2026) continue;
    const key = f.geometry.coordinates.map((v) => v.toFixed(4)).join(",");
    if (byCoord.has(key)) { pairCoord = f.geometry.coordinates; break; }
    byCoord.set(key, f);
  }
  assert.ok(pairCoord, "found overlapping monument coordinates");
  const pop = await clickCoords(pairCoord[0], pairCoord[1], 17);
  const picks = pop.locator(".pick-item");
  assert.ok(await picks.count() >= 2, "picker lists overlapping register buildings");
  await picks.nth(1).click();
  assert.equal(await pop.locator(".pick-item").count(), 0, "opened individual monument card");
});
