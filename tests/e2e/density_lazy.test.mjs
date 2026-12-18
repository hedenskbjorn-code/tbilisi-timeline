// The layer of the building density (74 KB picture) is off by default and drawn only from 2015: it is not fetched with the first
// screen, and it appears, under the transport lines, the first time its box is ticked in a year from 2015.
import test from "node:test";
import assert from "node:assert/strict";
import { startServer, launch, openPage, waitReady } from "./helpers.mjs";

let server, browser;
test.before(async () => { server = await startServer(); browser = await launch(); });
test.after(async () => { await browser.close(); server.srv.close(); });

async function open(hash) {
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&noidle=1&lang=en${hash}`);
  page.seen = [];
  page.on("request", (r) => { if (/density\.(png|json)/.test(r.url())) page.seen.push(r.url()); });
  await waitReady(page);
  return page;
}
const tick = (page) => page.evaluate(() => { const el = document.getElementById("showDensity"); el.checked = true; el.dispatchEvent(new Event("change", { bubbles: true })); });

test("the density layer is not fetched with the first screen", async () => {
  const page = await open("#1887");
  await page.waitForTimeout(1500);
  assert.deepEqual(page.seen, [], "density.json / density.png were fetched without being wanted");
  assert.equal(await page.evaluate(() => !!window.TT_E2E.map.getLayer("density-img")), false);
  await page.ctx.close();
});

test("ticking the box in an old year fetches nothing, in a year from 2015 the layer appears under the transport lines", async () => {
  const page = await open("#1887");
  await tick(page);
  await page.waitForTimeout(800);
  assert.deepEqual(page.seen, [], "the layer was fetched in 1887, when it cannot be shown");
  await page.evaluate(() => { window.location.hash = "#2020"; });
  await page.waitForFunction(() => window.TT_E2E.year === 2020, null, { timeout: 15000 });
  await page.waitForFunction(() => { const m = window.TT_E2E.map; return m.getLayer("density-img") && m.getLayoutProperty("density-img", "visibility") === "visible"; }, null, { timeout: 15000 });
  const order = await page.evaluate(() => { const ids = window.TT_E2E.map.getStyle().layers.map((l) => l.id); return [ids.indexOf("density-img"), ids.indexOf("tr-casing")]; });
  assert.ok(order[0] >= 0 && order[0] < order[1], `density-img (${order[0]}) must lie below tr-casing (${order[1]})`);
  assert.equal(page.seen.filter((u) => /density\.png/.test(u)).length, 1, "the picture must be fetched exactly once");
  await page.ctx.close();
});
