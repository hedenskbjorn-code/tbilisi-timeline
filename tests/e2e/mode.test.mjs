import test from "node:test";
import assert from "node:assert/strict";
import { startServer, launch, openPage, waitReady, realErrors } from "./helpers.mjs";

let server, browser;
test.before(async () => { server = await startServer(); browser = await launch(); });
test.after(async () => { await browser.close(); server.srv.close(); });

test("default visitor opens in Simple mode with clean map layers, #simpleBar, bottom #timebar, #powerBar and no clutter", async () => {
  const page = await openPage(browser, `${server.url}/?base=off&nostats=1&lang=en#1950`);
  await waitReady(page);
  await page.waitForSelector("#powerBar:not([hidden])", { timeout: 15000 });
  const st = await page.evaluate(() => {
    const vis = (id) => {
      const el = document.getElementById(id);
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return getComputedStyle(el).display !== "none" && r.width > 0 && r.height > 0;
    };
    const m = window.TT_E2E ? window.TT_E2E.map : null;
    const lv = (lid) => (m && m.getLayer(lid)) ? m.getLayoutProperty(lid, "visibility") : "missing";
    const ctrl = document.querySelector(".maplibregl-ctrl-top-right .maplibregl-ctrl")?.getBoundingClientRect();
    return {
      clsSimple: document.documentElement.classList.contains("mode-simple"),
      bootMode: window.__bootMode,
      simpleBar: vis("simpleBar"),
      btnMode: vis("btnMode"),
      btnSearch: vis("btnSearch"),
      btnViews: vis("btnViews"),
      timebar: vis("timebar"),
      powerBar: vis("powerBar"),
      btnFilters: vis("btnFilters"),
      btnInfo: vis("btnInfo"),
      side: vis("side"),
      filters: vis("filters"),
      evmarks: vis("evmarks"),
      zoombox: vis("zoombox"),
      sciVis: lv("sci-pt"),
      trVis: lv("tr-line"),
      distVis: lv("districts-line"),
      ctrlRightGap: ctrl ? Math.round(innerWidth - ctrl.right) : 0,
    };
  });
  assert.equal(st.bootMode, "simple");
  assert.equal(st.clsSimple, true);
  assert.equal(st.simpleBar, true, "#simpleBar is visible");
  assert.equal(st.btnMode, true, "#btnMode toggle is visible");
  assert.equal(st.btnSearch, true, "search stays visible");
  assert.equal(st.btnViews, true, "views stays visible");
  assert.equal(st.timebar, true, "bottom #timebar stays visible");
  assert.equal(st.powerBar, true, "#powerBar stays visible");
  assert.equal(st.btnFilters, false, "#btnFilters hidden in Simple mode");
  assert.equal(st.btnInfo, false, "#btnInfo hidden in Simple mode");
  assert.equal(st.side, false, "#side hidden in Simple mode");
  assert.equal(st.filters, false, "#filters hidden in Simple mode");
  assert.equal(st.evmarks, false, "timeline events hidden in Simple mode");
  assert.equal(st.zoombox, false, "timeline zoom hidden in Simple mode");
  assert.ok(st.ctrlRightGap >= 16, `map controls have breathing margin from right edge (${st.ctrlRightGap}px)`);
  assert.deepEqual(realErrors(page), []);
  await page.ctx.close();
});

test("in Simple mode expert map layers stay off until switching to Expert mode", async () => {
  const page = await openPage(browser, `${server.url}/?e2e=1&mode=simple&base=off&nostats=1&lang=en#1950`);
  await waitReady(page);
  const before = await page.evaluate(() => {
    const m = window.TT_E2E.map;
    return ["sci-pt", "tr-line", "districts-line"].map((id) => m.getLayer(id) && m.getLayoutProperty(id, "visibility"));
  });
  assert.deepEqual(before, ["none", "none", "none"], "expert layers hidden in Simple mode");

  await page.click("#btnMode");
  await page.waitForFunction(() => document.documentElement.classList.contains("mode-expert"), null, { timeout: 5000 });
  const after = await page.evaluate(() => {
    const m = window.TT_E2E.map;
    return ["sci-pt", "tr-line", "districts-line"].map((id) => m.getLayer(id) && m.getLayoutProperty(id, "visibility"));
  });
  assert.deepEqual(after, ["visible", "visible", "visible"], "expert layers restored in Expert mode");
  await page.ctx.close();
});

test("#simpleBar toggles swipe, old plan, boundaries, architecture and religion layers", async () => {
  const page = await openPage(browser, `${server.url}/?base=off&nostats=1&mode=simple&lang=en#1887`);
  await waitReady(page);

  await page.click("#sbArch");
  assert.equal(await page.evaluate(() => document.getElementById("sbArch").getAttribute("aria-pressed")), "true");
  assert.equal(await page.evaluate(() => document.getElementById("showResid").checked && document.getElementById("showPublic").checked), true);
  await page.click("#sbArch");
  assert.equal(await page.evaluate(() => document.getElementById("sbArch").getAttribute("aria-pressed")), "false");

  await page.click("#sbRel");
  assert.equal(await page.evaluate(() => document.getElementById("showRel").checked), false);
  await page.click("#sbRel");
  assert.equal(await page.evaluate(() => document.getElementById("showRel").checked), true);

  await page.click("#sbBnd");
  assert.equal(await page.evaluate(() => document.getElementById("showBnd").checked), false);
  await page.click("#sbBnd");
  assert.equal(await page.evaluate(() => document.getElementById("showBnd").checked), true);

  assert.match((await page.textContent("#sbPlan")).trim(), /1887/, "#sbPlan shows active plan year");
  assert.equal(await page.evaluate(() => !document.getElementById("sbOpWrap").hidden), true, "#sbOpWrap visible when plan is on");
  assert.equal((await page.textContent("#sbOpv")).trim(), "65%", "#sbOpv starts at 65%");
  await page.evaluate(() => { const s = document.getElementById("sbOp"); s.value = "40"; s.dispatchEvent(new Event("input", { bubbles: true })); });
  assert.equal(await page.evaluate(() => document.getElementById("op").value), "40", "#sbOp syncs with #op");
  assert.equal((await page.textContent("#sbOpv")).trim(), "40%", "#sbOpv updates to 40%");

  await page.click("#sbLost");
  assert.equal(await page.evaluate(() => document.getElementById("sbLost").getAttribute("aria-pressed")), "true");
  await page.click("#sbLost");
  assert.equal(await page.evaluate(() => document.getElementById("sbLost").getAttribute("aria-pressed")), "false");

  await page.click("#sbSwipe");
  assert.equal(await page.evaluate(() => !document.getElementById("swipebar").hidden && document.getElementById("showSwipe").checked), true);
  await page.click("#sbSwipe");
  assert.equal(await page.evaluate(() => document.getElementById("swipebar").hidden), true);

  // On a year without a plan (#1500), #sbPlan shows "No plan" and #sbSwipe jumps to the nearest plan (1735)
  await page.evaluate(() => { location.hash = "#1500"; });
  await page.waitForFunction(() => document.getElementById("tbYear").textContent.trim() === "1500", null, { timeout: 5000 });
  assert.equal(await page.evaluate(() => document.getElementById("sbPlan").dataset.empty), "1", "#sbPlan dimmed when no plan exists");
  assert.equal(await page.evaluate(() => document.getElementById("sbOpWrap").hidden), true, "#sbOpWrap hidden when no plan exists");
  await page.click("#sbSwipe");
  assert.ok(+(await page.textContent("#tbYear")).trim() >= 1735, "#sbSwipe jumps to nearest plan year");
  await page.click("#sbSwipe");

  assert.deepEqual(realErrors(page), []);
  await page.ctx.close();
});

test("searching for an expert-layer object in Simple mode reveals its layer on the map", async () => {
  const page = await openPage(browser, `${server.url}/?e2e=1&base=off&nostats=1&mode=simple&lang=en#1950`);
  await waitReady(page);
  await page.click("#btnSearch");
  await page.fill("#searchQ", "Cycling School");
  await page.waitForSelector("#searchRes li", { timeout: 10000 });
  await page.locator("#searchRes li").first().click();
  await page.waitForSelector(".maplibregl-popup", { timeout: 10000 });
  const eduVis = await page.evaluate(() => window.TT_E2E && window.TT_E2E.map.getLayoutProperty("edu-pt", "visibility"));
  assert.equal(eduVis, "visible", "edu-pt layer becomes visible after search in Simple mode");
  await page.ctx.close();
});

test("#powerBar displays verified mayor portrait (.pb-mayor-port) at 1890 & 2020 and clicking it opens full portrait card", async () => {
  for (const [yr, nameRe] of [[1890, /Matinov/i], [2020, /Kaladze/i]]) {
    const p = await openPage(browser, `${server.url}/?base=off&nostats=1&mode=simple&lang=en#${yr}`);
    await waitReady(p);
    await p.waitForSelector("#powerBar:not([hidden]) .pb-mayor-port.clickable", { timeout: 15000 });
    await p.click("#powerBar .pb-mayor-port.clickable");
    await p.waitForFunction(() => !document.getElementById("infoModal").hidden, null, { timeout: 10000 });
    assert.match(await p.locator("#imBody").innerText(), nameRe);
    assert.equal(await p.locator("#imBody img.rbig").count(), 1, "mayor modal shows big portrait");
    await p.ctx.close();
  }
});

test("Simple mode tour launches from #btnMore -> #btnTourMenu and shows badge, quick layers & Expert step", async () => {
  const page = await openPage(browser, `${server.url}/?base=off&nostats=1&mode=simple&lang=en#1890`);
  await waitReady(page);
  await page.waitForSelector("#powerBar:not([hidden])", { timeout: 15000 });
  await page.click("#btnMore");
  await page.click("#btnTourMenu");
  await page.waitForSelector("#tourCard", { timeout: 10000 });
  const badge = (await page.textContent("#tourCard .tbadge")).trim();
  assert.equal(badge, "Simple mode");
  const titles = [];
  for (let k = 0; k < 7; k++) {
    titles.push(await page.locator("#tourTitle").innerText());
    const btn = page.locator("#tourCard button.chip.primary");
    const txt = await btn.innerText();
    await btn.click();
    if (/Done/i.test(txt)) break;
  }
  assert.equal(titles.length, 6, "Simple tour has 6 steps");
  assert.ok(titles.some((t) => /Quick layers and plan opacity/i.test(t)), `Simple tour includes quick layers step: ${titles.join(" | ")}`);
  assert.ok(titles.some((t) => /Expert mode/i.test(t)), `Simple tour includes Expert step: ${titles.join(" | ")}`);
  assert.equal(await page.locator("#tour").count(), 0);
  await page.ctx.close();
});

async function walkTour(page, expectedBadge) {
  await page.waitForSelector("#tourCard", { timeout: 15000 });
  assert.equal((await page.textContent("#tourCard .tbadge")).trim(), expectedBadge);
  const steps = [];
  for (;;) {
    await page.waitForTimeout(300);
    const info = await page.evaluate(() => {
      const c = document.getElementById("tourCard").getBoundingClientRect();
      const h = document.getElementById("tourHole").getBoundingClientRect();
      return {
        title: document.getElementById("tourTitle").innerText,
        txt: document.getElementById("tourCard").innerText,
        c: { l: c.left, t: c.top, r: c.right, b: c.bottom, w: innerWidth, h: innerHeight },
        h: { l: h.left, t: h.top, r: h.right, b: h.bottom },
      };
    });
    assert.ok(info.c.l >= 0 && info.c.t >= 0 && info.c.r <= info.c.w + 1 && info.c.b <= info.c.h + 1, `${expectedBadge} card inside screen: ${JSON.stringify(info.c)}`);
    steps.push(info.title);
    const btn = page.locator("#tourCard button.chip.primary");
    const done = /Done/i.test(await btn.innerText());
    await btn.click();
    if (done) break;
    assert.ok(steps.length < 10, "no infinite tour loop");
  }
  await page.waitForFunction(() => !document.getElementById("tour"), null, { timeout: 5000 });
  return steps;
}

test("two-stage auto-tutorial on desktop (1280x800): Simple on first entry, Expert on first switch", async () => {
  const page = await openPage(browser, `${server.url}/?base=off&nostats=1&lang=en`, { width: 1280, height: 800 });
  await waitReady(page);
  const sSteps = await walkTour(page, "Simple mode");
  assert.equal(sSteps.length, 6, "Simple auto-tour has 6 steps on desktop");
  assert.equal(await page.evaluate(() => localStorage.getItem("tour_simple")), "1");

  // Reloading does NOT re-open Simple tour
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitReady(page);
  await page.waitForTimeout(500);
  assert.equal(await page.locator("#tour").count(), 0, "Simple tour does not auto-repeat on reload");

  // Switching to Expert mode for the first time auto-starts Expert tour
  await page.click("#btnMode");
  const eSteps = await walkTour(page, "Expert mode");
  assert.equal(eSteps.length, 6, "Expert auto-tour has 6 steps on desktop");
  assert.ok(eSteps.some((t) => /Map modes and layers/i.test(t)), "Expert tour shows map modes & layers");
  assert.equal(await page.evaluate(() => localStorage.getItem("tour_expert")), "1");
  assert.equal(await page.evaluate(() => document.getElementById("filters").hidden), true, "filters panel restored after Expert tour");

  // Switching back to Simple and to Expert again does NOT auto-start Expert tour a second time
  await page.click("#btnMode");
  await page.waitForTimeout(200);
  await page.click("#btnMode");
  await page.waitForTimeout(600);
  assert.equal(await page.locator("#tour").count(), 0, "Expert tour does not auto-repeat");
  assert.deepEqual(realErrors(page), []);
  await page.ctx.close();
});

test("two-stage auto-tutorial on mobile (390x844): Simple on first entry, Expert on first switch, all steps fit screen", async () => {
  const page = await openPage(browser, `${server.url}/?base=off&nostats=1&lang=en`, { width: 390, height: 844 });
  await waitReady(page);
  const sSteps = await walkTour(page, "Simple mode");
  assert.equal(sSteps.length, 6, "Simple auto-tour shows all 6 steps on mobile");

  await page.click("#btnMode");
  const eSteps = await walkTour(page, "Expert mode");
  assert.equal(eSteps.length, 6, "Expert auto-tour shows all 6 steps on mobile");
  assert.deepEqual(realErrors(page), []);
  await page.ctx.close();
});

test("switching to Expert mode reveals all panels and persists across reload; switching back returns to Simple", async () => {
  const page = await openPage(browser, `${server.url}/?base=off&nostats=1&lang=en#1887`);
  await waitReady(page);
  await page.click("#btnMode");
  await page.waitForFunction(() => document.documentElement.classList.contains("mode-expert"), null, { timeout: 5000 });
  const exp = await page.evaluate(() => ({
    saved: localStorage.getItem("ui_mode"),
    btnText: document.getElementById("btnMode").textContent.trim(),
    btnFilters: getComputedStyle(document.getElementById("btnFilters")).display !== "none",
    evmarks: getComputedStyle(document.getElementById("evmarks")).display !== "none",
    zoombox: getComputedStyle(document.getElementById("zoombox")).display !== "none",
    simpleBar: getComputedStyle(document.getElementById("simpleBar")).display !== "none",
  }));
  assert.equal(exp.saved, "expert");
  assert.match(exp.btnText, /Expert/);
  assert.equal(exp.btnFilters, true);
  assert.equal(exp.evmarks, true);
  assert.equal(exp.zoombox, true);
  assert.equal(exp.simpleBar, false);

  await page.reload({ waitUntil: "domcontentloaded" });
  await waitReady(page);
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains("mode-expert")), true, "persisted expert across reload");

  await page.click("#btnMode");
  await page.waitForFunction(() => document.documentElement.classList.contains("mode-simple"), null, { timeout: 5000 });
  assert.equal(await page.evaluate(() => localStorage.getItem("ui_mode")), "simple");
  assert.deepEqual(realErrors(page), []);
  await page.ctx.close();
});

test("mobile (390x844) Simple mode starts with #powerBar collapsed to #rcShow and has zero overlap when expanded", async () => {
  const page = await openPage(browser, `${server.url}/?base=off&nostats=1&lang=en#1887`, { width: 390, height: 844 });
  await waitReady(page);
  await page.waitForSelector("#rcShow:not([hidden])", { timeout: 15000 });
  assert.equal(await page.evaluate(() => document.getElementById("powerBar").hidden), true, "#powerBar collapsed by default on mobile");
  await page.click("#rcShow");
  await page.waitForSelector("#powerBar:not([hidden])", { timeout: 15000 });
  const m = await page.evaluate(() => {
    const r = (id) => document.getElementById(id).getBoundingClientRect();
    const t = r("top"), sb = r("simpleBar"), pb = r("powerBar"), tb = r("timebar");
    const ov = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
    return {
      overflowX: document.documentElement.scrollWidth > innerWidth,
      t_sb: ov(t, sb),
      sb_pb: ov(sb, pb),
      pb_tb: ov(pb, tb),
      sbTop: sb.top, tBottom: t.bottom, pbBottom: pb.bottom, tbTop: tb.top,
    };
  });
  assert.equal(m.overflowX, false, "no horizontal overflow on mobile Simple mode");
  assert.equal(m.sb_pb, false, "#simpleBar does not overlap #powerBar");
  assert.equal(m.pb_tb, false, "#powerBar does not overlap #timebar");
  assert.ok(m.sbTop >= m.tBottom - 1, `#simpleBar (${m.sbTop}) below #top (${m.tBottom})`);
  assert.deepEqual(realErrors(page), []);
  await page.ctx.close();
});

test("Swipe keeps Religion on both maps as the divider and year change", async () => {
  for (const width of [390, 1280]) {
    const page = await openPage(browser, server.url + "/?e2e=1&mode=simple&base=off&nostats=1&lang=en#1913", { width, height: 844 });
    try {
      await waitReady(page);
      await page.evaluate(() => {
        window.TT_E2E.map.jumpTo({ center: [44.807, 41.691], zoom: 15 });
      });
      await page.click("#sbSwipe", { timeout: 5000 });
      await page.waitForFunction(() => {
        const m = window.TT_E2E.map;
        return m.getLayer("rel-pt") && m.queryRenderedFeatures({ layers: ["rel-pt"] }).length;
      }, null, { timeout: 15000 });
      await page.locator("#swipebar").press("ArrowLeft");
      await page.waitForFunction(() => {
        const m = window.TT_E2E.swipeMap;
        if (!m?.getLayer("rel-pt")) return false;
        const x = document.getElementById("swipebar").getBoundingClientRect().right;
        const area = [[x, 100], [innerWidth, innerHeight - 170]];
        return x < innerWidth / 2 && ["rel-pt", "rel-lb"].every(id => m.queryRenderedFeatures(area, { layers: [id] }).length);
      }, null, { timeout: 15000 });
      for (const year of [1913, 1887]) {
        await page.evaluate(y => { location.hash = "#" + y; }, year);
        await page.waitForFunction(y => window.TT_E2E.year === y && JSON.stringify(window.TT_E2E.swipeMap.getFilter("rel-pt")).includes(String(y)), year, { timeout: 5000 });
        const states = await page.evaluate(() => {
          const { map, swipeMap } = window.TT_E2E;
          return [map, swipeMap].map(m => ["rel-pt", "rel-lb"].map(id => [m.getLayoutProperty(id, "visibility"), m.getFilter(id)]));
        });
        assert.deepEqual(states[1], states[0]);
        assert.equal(states[1][1][0], "visible");
      }
      await page.click("#sbRel");
      await page.waitForFunction(() => window.TT_E2E.swipeMap.getLayoutProperty("rel-pt", "visibility") === "none", null, { timeout: 5000 });
      assert.deepEqual(realErrors(page), []);
    } finally { await page.ctx.close(); }
  }
});

test("Swipe mirrors thematic layers, keeps plans on the left and picks only visible plaques", async () => {
  const page = await openPage(browser, server.url + "/?e2e=1&base=off&nostats=1&lang=en&mode=expert#1913", { width: 1280, height: 844 });
  try {
    await waitReady(page);
    await page.evaluate(() => {
      const enable = id => { const box = document.getElementById(id); if (!box.checked) box.click(); };
      for (const id of ["showPlan", "showBnd", "showLost", "showSci", "showEdu", "showMus", "showTrTram", "showSwipe"]) enable(id);
      window.TT_E2E.map.jumpTo({ center: [44.804, 41.694], zoom: 16 });
    });
    await page.locator("#swipebar").press("Home");
    await page.waitForFunction(() => window.TT_E2E.swipeMap?.getLayer("urban-fill"), null, { timeout: 15000 });
    const sides = await page.evaluate(() => {
      const { map, swipeMap } = window.TT_E2E;
      return [map, swipeMap].map(m => m.getStyle().layers.map(l => l.id));
    });
    assert.ok(sides[0].some(id => id.startsWith("plan-")));
    assert.deepEqual(sides[1], sides[0].filter(id => !id.startsWith("plan-") && id !== "topo"));
    for (const id of ["mon", "urban-fill", "lost-dot", "sci-pt", "edu-pt", "mus-pt", "tr-line"]) assert.ok(sides[1].includes(id), id);

    // Enable a lazy layer after the second map is already running.
    await page.evaluate(() => {
      for (const id of ["showPlq", "showPlqUndated"]) {
        const box = document.getElementById(id);
        if (!box.checked) box.click();
      }
    });
    const point = await page.waitForFunction(() => {
      const m = window.TT_E2E.swipeMap;
      if (!m.getLayer("plq-pt")) return false;
      for (const f of m.queryRenderedFeatures([[450, 170], [1090, 600]], { layers: ["plq-pt"] })) {
        const { x, y } = m.project(f.geometry.coordinates);
        if (document.elementFromPoint(x, y)?.matches("#map canvas")) return { x, y };
      }
      return false;
    }, null, { timeout: 15000 });
    const { x, y } = await point.jsonValue();
    await page.mouse.click(x, y);
    await page.waitForFunction(() => new URLSearchParams(location.search).get("o")?.startsWith("pq:"), null, { timeout: 5000 });
    await page.locator(".maplibregl-popup-close-button").click();
    // Simulate a missing right-hand marker while its counterpart is still on the left.
    await page.evaluate(() => window.TT_E2E.swipeMap.setLayoutProperty("plq-pt", "visibility", "none"));
    await page.waitForFunction(() => !window.TT_E2E.swipeMap.queryRenderedFeatures({ layers: ["plq-pt"] }).length);
    await page.mouse.click(x, y);
    assert.ok(!await page.evaluate(() => new URLSearchParams(location.search).get("o")?.startsWith("pq:")));
    assert.deepEqual(realErrors(page), []);
  } finally { await page.ctx.close(); }
});
