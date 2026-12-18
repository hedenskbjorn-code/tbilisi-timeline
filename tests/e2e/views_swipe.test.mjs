// The picture viewer of the window Views: a horizontal swipe turns the picture (also when it starts on an arrow),
// a vertical move, a mouse drag and a swipe that ends on an arrow do not turn it twice.
import test from "node:test";
import assert from "node:assert/strict";
import { startServer, launch, openPage, waitReady } from "./helpers.mjs";

let server, browser;
test.before(async () => { server = await startServer(); browser = await launch(); });
test.after(async () => { await browser.close(); server.srv.close(); });

async function openViewer() {
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&lang=en#1905`, { width: 390, height: 844 });
  await waitReady(page);
  await page.click("#btnViews");
  await page.check("#viewsAll");
  await page.waitForFunction(() => document.querySelectorAll("#vgrid button").length > 3, null, { timeout: 15000 });
  await page.locator("#vgrid button").first().click();
  await page.waitForFunction(() => { const m = document.getElementById("viewModal"); return m && !m.hidden; });
  await page.waitForSelector("#vmNext:not([hidden])");
  return page;
}
const title = (page) => page.evaluate(() => document.getElementById("vmTitle").textContent);
// one finger from (x0,y0) to (x1,y1), pointer events as a touch screen makes them; `on` is the element the finger lands on and leaves
async function drag(page, on, dx, dy, pointerType = "touch") {
  await page.evaluate(({ on, dx, dy, pointerType }) => {
    const el = document.querySelector(on), r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const ev = (type, px, py) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType, isPrimary: true, clientX: px, clientY: py }));
    ev("pointerdown", x, y); ev("pointermove", x + dx / 2, y + dy / 2); ev("pointerup", x + dx, y + dy);
    if (on !== "#vmImg") el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));   // the browser sends a click after a touch on a button
  }, { on, dx, dy, pointerType });
}

test("a swipe on the picture turns it: left goes forward, right goes back", async () => {
  const page = await openViewer();
  const t0 = await title(page);
  await drag(page, "#vmImg", -120, 4);
  const t1 = await title(page);
  assert.notEqual(t1, t0, "swipe left did not turn the picture");
  await drag(page, "#vmImg", 120, -4);
  assert.equal(await title(page), t0, "swipe right did not return to the first picture");
  await page.ctx.close();
});

test("a mostly vertical move and a mouse drag do not turn the picture", async () => {
  const page = await openViewer();
  const t0 = await title(page);
  await drag(page, "#vmImg", 70, 160);
  assert.equal(await title(page), t0, "a vertical move turned the picture");
  await drag(page, "#vmImg", -150, 0, "mouse");
  assert.equal(await title(page), t0, "a mouse drag turned the picture");
  await page.ctx.close();
});

test("a swipe that starts on an arrow turns the picture once, a tap on the arrow turns it once", async () => {
  const page = await openViewer();
  const t0 = await title(page);
  await drag(page, "#vmNext", -120, 2);
  const t1 = await title(page);
  assert.notEqual(t1, t0, "a swipe on the arrow did not turn the picture");
  await page.click("#vmPrev");
  assert.equal(await title(page), t0, "the swipe on the arrow turned the picture more than once, or a tap on the arrow does not work");
  await page.ctx.close();
});
