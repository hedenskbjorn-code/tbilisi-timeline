import { getJSON, prefetchJSON, verUrl } from "./js/net.js?v=7e4c70e3";
import { selectPlan, territoryPlans } from "./js/plans.js?v=2282229a";
import { fitYear as navFitYear, fromYear as navFromYear, evKey, eventById as navEventById, objectRef, rowKey, keepIndex } from "./js/nav.js?v=1d4a90e5";
import { yearToSlider, sliderToYear, computeZoomWindow, centeredZoomWindow } from "./js/timeline.js?v=54a1da95";
import { drawIconShape, makeMapIcon } from "./js/icons.js?v=c536c09c";
import { attachSwipe, bigSrc } from "./js/swipe.js?v=4ae9cad3";
import { MAX_PHOTOS, photoSrc, initPhotoBox } from "./js/photos.js?v=fa3d451d";
import { createPassports } from "./js/passports.js?v=663b3370";
import { activePowerForYear as rulersForYear, rankRulerEvents } from "./js/rulers.js?v=6ef7ec8f";
import { msTok, searchCommands as searchCmds, runSearchQuery } from "./js/search.js?v=2bfa466f";
import { CARD_WIDTH, PICK_WIDTH, CAT_COLOR, createCard, makePickItem } from "./js/card.js?v=a01607c3";
(() => {
  "use strict";
  // The timeline starts in the 2nd century CE (Armaziskhevi / Mtskheta antiquities; Tbilisi fortress ~364); the long early period is
  // compressed: slider units 0..1000 map piecewise-linearly to years (100-1000 -> 0-150, 1000-1700 -> 150-350, 1700-2026 -> 350-1000); the early centuries have 71 events in 1336 years, the last 326 years 199, so they keep the larger part
  const MIN = 100, MAX = 2026, NEW_YEARS = 25;
  const FULL_KNOTS = [[100, 0], [1000, 150], [1700, 350], [2026, 1000]];
  const ZOOM_W = [0, 1000, 600, 330, 230, 150, 90, 50, 26];   // width in years of the window of the zoomed time scale (0 = the whole scale)
  let zoomIx = 0, zoomLo = 100, zoomHi = 2026;
  let rulersMedia = null;                                              // portraits of the rulers and flags of the states (data/rulers_media.json, made by tools/fetch_rulers_media.py)
  let rulersData = null;                                               // forms of state and rulers (data/rulers.json), see updatePowerBar
  let reopenPopup = null, reopenInfo = null, openPop = null;          // the open card (a popup or the modal) and how to build it again, when the language is switched
  let placesLoading = null, placesFailedAt = 0, placesTimer = null;
  let places = null;                                                   // local names (data/places.json, loaded when the layer is switched on or the search is opened), see ensurePlaces
  let education = [];                                                  // schools and kindergartens of the register (data/education.json), see addEducation
  let museums = [];                                                    // museums and house-museums (data/museums.json), see addMuseums
  let science = [];                                                    // science and culture buildings (data/science.json), see addScience
  let religious = [];                                                  // religious buildings (data/religious.json), see addReligious
  let searchIndex = null, searchRows = [], searchSel = -1;      // search (see the block "search" below)
  let KNOTS = FULL_KNOTS;                         // zoomed scale: one linear piece over the window zoomLo..zoomHi (see applyWindow)
  const y2v = (y) => yearToSlider(y, KNOTS);
  const v2y = (v) => sliderToYear(v, KNOTS, MAX);
  const PLAN_AFTER = 10; // the last plan is shown at most this many years after its date
  const COARSE = new Set(["century", "half", "mixed"]);

  const T = window.TT_I18N;
  const SVG_NS = "http://www.w3.org/2000/svg";
  function mkIco(id, cls = "ico") {
    const s = document.createElementNS(SVG_NS, "svg");
    s.setAttribute("class", cls); s.setAttribute("aria-hidden", "true");
    const u = document.createElementNS(SVG_NS, "use");
    u.setAttribute("href", "#i-" + id);
    s.appendChild(u);
    return s;
  }
  function setIco(el, id, cls = "ico") { if (!el) return; el.textContent = ""; el.appendChild(mkIco(id, cls)); }


  const LANGS = ["ka", "en", "ru"];
  let lang = LANGS.includes(window.__bootLang) ? window.__bootLang : "en";
  if (!window.__bootLang) {
    const nav = (navigator.language || "en").slice(0, 2);
    if (LANGS.includes(nav)) lang = nav;
    try { const s = localStorage.getItem("lang"); if (LANGS.includes(s)) lang = s; } catch (e) {}
    const q = new URLSearchParams(location.search).get("lang");
    if (LANGS.includes(q)) lang = q;
  }
  let uiMode = (window.__bootMode === "expert" || window.__bootMode === "simple") ? window.__bootMode : (new URLSearchParams(location.search).has("e2e") ? "expert" : "simple");
  let simpleLost = false;
  const searchRevealed = new Set();
  const layerOn = (id) => !!($(id) && $(id).checked && (uiMode === "expert" || (id === "showLost" && simpleLost) || searchRevealed.has(id)));
  const $ = (id) => document.getElementById(id);
  const t = () => T[lang];

  // The objects of the register are drawn by the layers of the panel (no list of the register): a check box of a layer switches the register objects with its purpose (fn)
  // on or off. The objects that a thematic layer already shows carry "dup" and are not drawn (tools/mark_register_dups.py).
  const FN_BOXES = { showResid: ["residential"], showPublic: ["public", "culture"], showRel: ["religious"], showDef: ["defense"], showOtherB: ["memorial", "rural", "transport", "other"] };
  const activeFns = () => { const s = new Set(); for (const [id, fns] of Object.entries(FN_BOXES)) if ($(id).checked) for (const k of fns) s.add(k); return s; };
  // Shared catalogue identities only. The three named records lack a numeric rid.
  const venueRid = { academy_arts: 4478, opera: 4282, janashia: 4157 };
  const coveredRegister = new Set(), coveredSci = new Set(), coveredMus = new Set();
  const buildingExtras = new Map();
  function groupBuildings() {
    coveredRegister.clear();
    coveredSci.clear();
    coveredMus.clear();
    buildingExtras.clear();
    const first = new Map();
    function include(ref, key, card, hidden) {
      const winner = first.get(key);
      if (!winner) { first.set(key, ref); return; }
      if (!hidden) return;
      hidden.add(card.id);
      if (!buildingExtras.has(winner)) buildingExtras.set(winner, []);
      buildingExtras.get(winner).push(card);
    }
    // Earlier layers retain the marker. Wait for lazy layers before hiding anything.
    if (c94Active() && map.getLayer("c94-pt")) {
      for (const {properties: p} of c94.features) if (p.reg) {
        coveredRegister.add(p.reg);
        include("94:" + p.id, p.reg);
      }
    }
    if (layerOn("showMod") && map.getLayer("mod-pt")) {
      for (const c of MP.mod.data.items) if (c.rid && mpVisible("mod", c)) {
        coveredRegister.add(c.rid);
        include("md:" + c.id, c.rid);
      }
    }
    if (layerOn("showEdu") && map.getLayer("edu-pt")) {
      for (const c of education) if (c.rid && c.from <= year) include("ed:" + c.id, c.rid);
    }
    for (const [box, layer, prefix, items, hidden] of [
      ["showMus", "mus-pt", "mu:", museums, coveredMus],
      ["showSci", "sci-pt", "sc:", science, coveredSci]
    ]) {
      if (!layerOn(box) || !map.getLayer(layer)) continue;
      for (const c of items) if (c.from <= year && (!c.undated || year >= MAX)) {
        include(prefix + c.id, c.rid || venueRid[c.id] || c.id, c, hidden);
      }
    }
  }
  function omitCovered(filter, ids) {
    return ids.size ? ["all", filter, ["!", ["in", ["get", "id"], ["literal", [...ids]]]]] : filter;
  }
  function appendBuildingExtras(el, ref, main) {
    const extras = buildingExtras.get(ref);
    if (!extras) return;
    const L = t(), seen = new Set((main.ph || "").split("|"));
    const links = new Set([...el.querySelectorAll("a")].map(a => a.getAttribute("href")));
    for (const c of extras) {
      const block = document.createElement("section");
      block.className = "building-extra";
      const line = (text, cls) => {
        if (text && !el.textContent.includes(text)) infoLine(block, text, cls);
      };
      const local = v => v && (v[lang] || v.en);
      line(local(c.name), "k");
      if (c.founded) line(L.sciFounded + ": " + c.founded);
      if (c.built) line(L.sciBuilt + ": " + c.built);
      if (c.addr) line(L.relAddr + ": " + local(c.addr));
      if (c.sf && year < c.sf) line(L.sciFaint);
      line(local(c.note));
      const ph = (c.ph || "").split("|").filter(id => id && !seen.has(id));
      ph.forEach(id => seen.add(id));
      if (ph.length) cardPhotos(block, { name: c.name, ph: ph.join("|") });
      if (!c.src.length && c.rid) line(L.relRegSrc + " " + (c.regno ? L.relRegNo + " " + c.regno : L.relRegId + " " + c.rid));
      const moreLbl = L.moreInfo || "Further reading";
      const renderSrc = (arr, lbl) => {
        for (const u of arr) if (!links.has(u)) {
          links.add(u);
          const a = document.createElement("a");
          a.href = u;
          a.target = "_blank";
          a.rel = "noopener";
          a.textContent = hostLabel(u, lang);
          infoLine(block, lbl + ": ", "src").appendChild(a);
        }
      };
      renderSrc(c.src.filter((u) => u && u.indexOf("wikipedia.org") < 0), L.sciSrc);
      renderSrc(c.src.filter((u) => u && u.indexOf("wikipedia.org") >= 0), moreLbl);
      if (block.childElementCount) el.appendChild(block);
    }
  }
  const regVisible = (p, fns) => !(p.ye > year) && !p.dup && !coveredRegister.has(p.id) && fns.has(p.fn);
  let plans = [], monuments = null, monAllById = new Map(), sharedCollisionRegs = new Set(), undated = 0, areas = [];
  let urbanSnaps = [], urbanMeta = {}, distHist = null, distModern = [];
  let year = 1887;
  const h = parseInt((location.hash || "").slice(1), 10);
  const hadInitHash = h >= MIN && h <= MAX;
  if (hadInitHash) year = h;

  // Basemap: OpenFreeMap. If it cannot be loaded (blocked or throttled in some countries), the map falls back to a plain background
  // with our own glyphs, so that all historical layers still work. ?base=off forces the fallback, ?base=bad simulates an unreachable basemap.
  const BASE_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
  const baseParam = new URLSearchParams(location.search).get("base");
  function offlineStyle() {
    return { version: 8, glyphs: location.origin + location.pathname.replace(/[^/]*$/, "") + "fonts/{fontstack}/{range}.pbf", sources: {},
             layers: [{ id: "bg-offline", type: "background", paint: { "background-color": "#ece9df" } }] };
  }
  let baseStyle = baseParam === "off" ? offlineStyle() : baseParam === "bad" ? "https://tiles.invalid/styles/liberty" : BASE_STYLE_URL;
  let baseOffline = baseParam === "off", mapLoaded = false;
  // WebGL guard: when the graphics of the browser cannot start (a driver update, a lost context) the map would stay black without a word; the page says what to do instead.
  function glNote(key, blocking) {
    if (document.getElementById("glnote")) return;
    const n = document.createElement("div");
    n.id = "glnote"; n.className = blocking ? "block" : "";
    const p = document.createElement("p"); p.textContent = t()[key];
    n.append(p);
    if (!blocking) { const b = document.createElement("button"); b.type = "button"; b.textContent = t().glReload; b.onclick = () => location.reload(); n.append(b); }   // a reload does not cure a failed graphics driver: the blocking text asks for a restart of the browser instead
    document.body.appendChild(n);
  }
  (function () {
    let ok = false;
    try { const c = document.createElement("canvas"); ok = !!(c.getContext("webgl2") || c.getContext("webgl")); } catch (e) {}
    if (!ok) { glNote("glFail", true); window.__noGL = true; }
  })();
  if (window.__noGL) return;
  const map = new maplibregl.Map({
    container: "map",
    // OpenFreeMap vector tiles (free, no key; data © OpenStreetMap contributors, © OpenMapTiles; attribution added by MapLibre)
    // OpenFreeMap "liberty" style, same in light and dark system themes (free, no key; attribution is added by MapLibre)
    style: baseStyle,
    center: (() => { const c = (new URLSearchParams(location.search).get("c") || "").split(",").map(Number); return c.length >= 2 && c.every(isFinite) ? [c[0], c[1]] : [44.8085, 41.6955]; })(),
    zoom: (() => { const c = (new URLSearchParams(location.search).get("c") || "").split(",").map(Number); return c.length >= 3 && isFinite(c[2]) ? c[2] : 13.2; })(), minZoom: 9, maxZoom: 19, hash: false,
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
  // a read-only handle for the browser tests (tests/e2e): only with ?e2e=1 in the address
  if (new URLSearchParams(location.search).has("e2e")) window.TT_E2E = { map, get swipeMap() { return map2; }, get year() { return year; }, get lang() { return lang; }, nearCandidates: (pt) => nearCandidates(pt).map((c) => c.key + "|" + c.label), get lastClick() { return lastClick; } };
  map.once("load", () => { const n = document.getElementById("glnote"); if (n) n.remove(); });
  map.getCanvas().addEventListener("webglcontextlost", () => glNote("glFail", false));
  setTimeout(() => { if (!mapLoaded) glNote("glSlow", false); }, 25000);
  const initGuideSlug = (() => { try { const u = new URL(location.href); return u.searchParams.get("guide") || (location.hash.startsWith("#guide=") ? decodeURIComponent(location.hash.slice(7)) : ""); } catch (e) { return ""; } })();
  function syncUrl() {                           // permalink: ?c=lng,lat,zoom (the year stays in the hash), ?sw=the bar of the comparison
    try {
      const u = new URL(location.href), c = map.getCenter();
      u.searchParams.set("c", c.lng.toFixed(5) + "," + c.lat.toFixed(5) + "," + map.getZoom().toFixed(1));
      if ($("showSwipe") && $("showSwipe").checked) u.searchParams.set("sw", swipeFrac.toFixed(2)); else u.searchParams.delete("sw");
      history.replaceState(null, "", u.pathname + u.search + u.hash);
    } catch (e) {}
  }
  map.on("moveend", syncUrl);

  function currentPlan(y) {
    return selectPlan(plans, y, map ? map.getCenter() : null, PLAN_AFTER);
  }
  let shownPlanId = null;
  map.on("moveend", () => {
    const nextId = currentPlan(year)?.id || null;
    if (nextId !== shownPlanId) { shownPlanId = nextId; update(); }
  });

  function getCss(v) { return getComputedStyle(document.documentElement).getPropertyValue(v).trim() || "#b4412c"; }

  function filterExpr() {
    const f = ["all", ["<=", ["get", "ye"], year], ["!=", ["get", "dup"], 1], ["in", ["get", "fn"], ["literal", [...activeFns()]]]];
    if (coveredRegister.size) f.push(["!", ["in", ["get", "id"], ["literal", [...coveredRegister]]]]);
    return f;
  }

  function countVisible() {
    if (!monuments) return 0;
    const fns = activeFns();
    let n = 0;
    for (const f of monuments.features) if (regVisible(f.properties, fns)) n++;
    return n;
  }

  let bndText = "";
  function updateUrban() {
    if (!map.getLayer("urban-fill")) return;
    let snap = null;
    for (const s of urbanSnaps) if (s <= year) snap = s;
    const on = $("showBnd").checked && snap !== null;
    const traced = ["in", ["get", "src"], ["literal", ["traced", "khar", "approx"]]];                // hand-traced, digitised and approximate outlines: dashed
    const filters = {
      "urban-fill": ["==", ["get", "snap"], snap === null ? -1 : snap],
      "urban-line": ["all", ["==", ["get", "snap"], snap === null ? -1 : snap], ["!", traced]],
      "urban-line-approx": ["all", ["==", ["get", "snap"], snap === null ? -1 : snap], traced],
    };
    for (const id of Object.keys(filters)) {
      map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
      map.setFilter(id, filters[id]);
    }
    if (!urbanSnaps.length) bndText = "";
    else if (snap === null) bndText = t().urbanNone(urbanSnaps[0]);
    else bndText = t().urbanLine(snap, t().urbanSrc[urbanMeta[snap].src] || "", urbanMeta[snap].partial, year, urbanMeta[snap].acc);
  }

  function updateDistInfo() {
    const sum = $("distsum"), body = $("distbody");
    if (!sum || !body) return;
    body.textContent = "";
    if (!distHist) { sum.textContent = ""; return; }
    const per = distHist.periods.find((p) => year >= p.from && year <= p.to);
    if (!per) { sum.textContent = t().distTitle("—"); const m = document.createElement("p"); m.className = "small"; m.textContent = t().distNone; body.appendChild(m); return; }
    sum.textContent = t().distTitle(per.label[lang]);
    const modName = (en) => { const d = distModern.find((x) => x.name_en === en); return d ? d["name_" + lang] || d.name_en : en; };
    const items = per.items === "modern" ? distModern.map((d) => ({ [lang]: d["name_" + lang] || d.name_en, modern: null })) : per.items;
    const ul = document.createElement("ul");
    for (const it of items) {
      const li = document.createElement("li");
      li.textContent = it[lang] || it.en;
      if (it.modern) li.textContent += " — " + t().distMod + ": " + it.modern.map(modName).join(", ");
      ul.appendChild(li);
    }
    body.appendChild(ul);
    if (per.items !== "modern") { const n = document.createElement("p"); n.className = "small"; n.textContent = t().distNote; body.appendChild(n); }
  }

  // topographic maps of the National Agency of Public Registry of Georgia (maps.gov.ge): tiles of the Tbilisi area were downloaded (tools/fetch_napr_topo.py) and are served from site/topo
  const TOPO = {
    t2: { max: 17 },
    t10: { max: 16 },
    t25: { max: 16 },
    t50: { max: 15 },
    t100: { max: 14 },
  };
  const TOPO_BOUNDS = [44.60, 41.55, 45.05, 41.88];
  let topoShown = null;
  const TOPO_FROM = 1953, TOPO_TO = 2005;
  // ONE basemap "the old map of the chosen year": the source is picked by the year (the old plan of the year; from 1953 to 2005, where there is no plan, the topographic map 1:25 000), or by the choice
  // in the list "map source": only the plans, or one scale of the topographic map for every year. The map and the plan share one opacity slider.
  const topoMode = () => $("topoSel").value;                     // auto | plan | t2 | t10 | t25 | t50 | t100
  const explicitTopo = () => !!TOPO[topoMode()];
  const autoTopoOn = () => topoMode() === "auto" && year >= TOPO_FROM && year <= TOPO_TO && !currentPlan(year);
  const topoWanted = () => $("showPlan").checked && (explicitTopo() || autoTopoOn());
  const topoKey = () => (explicitTopo() ? topoMode() : "t25");
  const topoOpacity = () => ($("showSwipe").checked ? 1 : $("op").value / 100);
  function updateTopo() {
    const on = topoWanted(), key = topoKey();
    $("topobox").hidden = !$("showPlan").checked;
    $("topoNoteRow").hidden = !on;                                // the note about the editions of the topographic maps is shown while one is on the map
    if (topoShown && (!on || topoShown !== key)) {
      if (map.getLayer("topo")) map.removeLayer("topo");
      if (map.getSource("topo")) map.removeSource("topo");
      topoShown = null;
    }
    if (!on) return;
    if (!topoShown) {
      const c = TOPO[key], base = new URL("topo/" + key + "/", document.baseURI).href;
      map.addSource("topo", { type: "raster", tiles: [base + "{z}/{x}/{y}.webp"], tileSize: 256, minzoom: 11, maxzoom: c.max, bounds: TOPO_BOUNDS, attribution: "© NAPR (maps.gov.ge)" });
      map.addLayer({ id: "topo", type: "raster", source: "topo", paint: { "raster-opacity": topoOpacity(), "raster-fade-duration": 0 } }, "admin-line");
      liftTransport();
      topoShown = key;
    }
    map.setPaintProperty("topo", "raster-opacity", topoOpacity());
  }
  function fillPlanSelectors() {
    const sel = $("topoSel");
    if (!sel || sel.dataset.plansBuilt === "1") return;
    const tb = territoryPlans(plans);
    if (!tb.length) return;
    const grp = document.createElement("optgroup");
    grp.label = t().swPlanWord || "Plans";
    for (const p of tb) {
      const o = document.createElement("option");
      o.value = "p:" + p.year;
      o.textContent = p.year + (p.accuracy_m ? " (\u00B1" + Math.round(p.accuracy_m) + " " + t().swM + ")" : "");
      grp.appendChild(o);
    }
    sel.appendChild(grp);
    sel.dataset.plansBuilt = "1";
  }
  $("topoSel").addEventListener("input", () => {
    const v = $("topoSel").value;
    if (v.startsWith("p:")) {
      year = +v.slice(2);
      $("topoSel").value = "plan";
      if ($("showPlan") && !$("showPlan").checked) $("showPlan").checked = true;
    }
    update();
  });

  // ---- swipe comparison: a second, non-interactive map with today's basemap and the same thematic layers lies over the first one, clipped from the bar to the right edge
  let map2 = null, swipeReady = false, swipeFrac = 0.5;
  function planOpacity() { return $("showSwipe").checked ? 1 : $("op").value / 100; }
  // Only project overlays belong on both maps. Leave the two basemaps independent,
  // including the historical plan and topo tiles on the left.
  let baseSources = new Set();
  const changedSources = new Set();
  let swipeLayers = new Map();
  function setOverlayData(source, data) {
    source.setData(data);
    if (map2) {
      changedSources.add(source.id);
      queueSwipeSync();
    }
  }
  function syncSwipeLayers() {
    if (!swipeReady || !$("showSwipe").checked) return;
    const { sources, layers } = map.getStyle();
    const overlays = layers.filter(l => !baseSources.has(l.source) &&
      (sources[l.source]?.type === "geojson" || l.source === "density"));
    const next = new Map(overlays.map(l => [l.id, l]));
    for (const id of swipeLayers.keys()) if (!next.has(id)) map2.removeLayer(id);
    const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
    for (const layer of overlays) {
      const { id, source } = layer, prev = swipeLayers.get(id);
      if (!map2.getSource(source)) map2.addSource(source, sources[source]);
      else if (changedSources.has(source)) map2.getSource(source).setData(sources[source].data);
      changedSources.delete(source);
      if (!prev) {
        map2.addLayer(layer);
        continue;
      }
      if (!same(prev.filter, layer.filter)) map2.setFilter(id, layer.filter || null);
      for (const group of ["layout", "paint"]) {
        const set = group === "layout" ? "setLayoutProperty" : "setPaintProperty";
        for (const key of new Set([...Object.keys(prev[group] || {}), ...Object.keys(layer[group] || {})])) {
          const value = layer[group]?.[key];
          if (!same(prev[group]?.[key], value)) map2[set](id, key, value ?? null);
        }
      }
    }
    if (!same([...swipeLayers.keys()], [...next.keys()])) {
      for (const id of next.keys()) map2.moveLayer(id);
    }
    swipeLayers = next;
  }
  let swipeQueued = false;
  function queueSwipeSync() {
    if (swipeQueued || !swipeReady || !$("showSwipe").checked) return;
    swipeQueued = true;
    queueMicrotask(() => { swipeQueued = false; syncSwipeLayers(); });
  }
  map.on("styledata", queueSwipeSync);

  // The second canvas passes pointer events through. Hit-test the side actually shown.
  function mapAt(point) {
    const right = map2 && $("showSwipe").checked && point.x >= Math.round($("map").clientWidth * swipeFrac);
    return right ? (swipeReady ? map2 : null) : map;
  }
  function visibleFeatures(point, area, layers) {
    const target = mapAt(point);
    if (!target) return [];
    const ids = layers.filter(id => target.getLayer(id));
    return ids.length ? target.queryRenderedFeatures(area, { layers: ids }) : [];
  }
  function onLayerClick(id, handle) {
    map.on("click", e => {
      const features = visibleFeatures(e.point, e.point, [id]);
      if (features.length) handle({ ...e, features });
    });
  }
  function syncMap2() { if (map2 && $("showSwipe").checked) map2.jumpTo({ center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() }); }
  function layoutSwipe() {
    const on = $("showSwipe").checked;
    $("map2").style.display = on ? "block" : "none";
    $("swipebar").hidden = !on;
    $("swl").hidden = $("swr").hidden = !on;
    if (!on) return;
    const w = $("map").clientWidth, x = Math.round(w * swipeFrac);
    const pl = currentPlan(year), tp = topoWanted();
    const tb = territoryPlans(plans);
    const allPlans = tb.concat(plans.filter((p) => !tb.includes(p)));
    const topoOpts = [["t2", t().topoPlanOpt], ["t10", "1:10 000 · 1952–2007"], ["t25", "1:25 000 · 1953–2004"], ["t50", "1:50 000 · 1973–1990"], ["t100", "1:100 000 · 1978–1990"]];
    $("swlTxt").textContent = "← " + t().swPlanWord;
    const sel = $("swPlan");
    const wantLen = allPlans.length + topoOpts.length;
    if (sel.options.length !== wantLen) {
      sel.textContent = "";
      for (const p of allPlans) { const o = document.createElement("option"); o.value = String(p.year); o.textContent = p.territory && p.territory !== "tbilisi" ? `${p.year} (${p.territory})` : String(p.year); sel.appendChild(o); }
      for (const [k, label] of topoOpts) { const o = document.createElement("option"); o.value = "topo:" + k; o.textContent = label; sel.appendChild(o); }
    }
    sel.setAttribute("aria-label", t().swPlanSel);
    if (tp) sel.value = "topo:" + topoKey();
    else if (pl) sel.value = String(pl.year);
    $("swAcc").textContent = pl && pl.accuracy_m ? "\u00B1" + Math.round(pl.accuracy_m) + " " + t().swM : "";
    $("swr").textContent = t().swRight + " \u2192";
    $("swipebar").setAttribute("aria-label", t().swBar); $("swipebar").setAttribute("aria-valuenow", String(Math.round(swipeFrac * 100)));
    $("swl").style.left = $("swr").style.left = x + "px";
    $("map2").style.clipPath = "inset(0 0 0 " + x + "px)";
    $("swipebar").style.left = x + "px";
  }
  function updateSwipe() {
    if ($("showSwipe").checked && !map2) {
      map2 = new maplibregl.Map({ container: "map2", style: baseStyle, center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(),
                                  interactive: false, attributionControl: false, minZoom: 9, maxZoom: 19, fadeDuration: 0 });
      map2.on("styleimagemissing", ({ id }) => {
        const icon = map.getImage(id);
        if (icon && !map2.hasImage(id)) map2.addImage(id, icon.data, { pixelRatio: icon.pixelRatio, sdf: icon.sdf });
      });
      map2.once("load", () => {
        swipeReady = true;
        syncSwipeLayers();
      });
    }
    layoutSwipe();
    if (map2) { map2.resize(); syncMap2(); queueSwipeSync(); }
    for (const p of plans) if (map.getLayer("plan-" + p.id)) map.setPaintProperty("plan-" + p.id, "raster-opacity", planOpacity());
  }
  map.on("move", syncMap2);
  window.addEventListener("resize", () => { layoutSwipe(); if (map2) map2.resize(); });
  {
    const bar = $("swipebar");
    const move = (ev) => { const r = $("map").getBoundingClientRect(); swipeFrac = Math.min(0.97, Math.max(0.03, (ev.clientX - r.left) / r.width)); layoutSwipe(); };
    bar.addEventListener("pointerdown", (ev) => { bar.setPointerCapture(ev.pointerId); move(ev); ev.preventDefault(); });
    bar.addEventListener("pointermove", (ev) => { if (bar.hasPointerCapture(ev.pointerId)) move(ev); });
    bar.addEventListener("pointerup", () => syncUrl());                 // the position of the bar goes to the address
    bar.addEventListener("keydown", (ev) => {
      const step = ev.shiftKey ? 0.1 : 0.02;
      let f = null;
      if (ev.key === "ArrowLeft") f = swipeFrac - step; else if (ev.key === "ArrowRight") f = swipeFrac + step;
      else if (ev.key === "Home") f = 0.03; else if (ev.key === "End") f = 0.97;
      if (f === null) return;
      ev.preventDefault();
      swipeFrac = Math.min(0.97, Math.max(0.03, f)); layoutSwipe(); syncUrl();
    });
    $("swPlan").addEventListener("change", (e) => {
      const v = String(e.target.value);
      if (v.startsWith("topo:")) { $("topoSel").value = v.slice(5); if ($("showPlan") && !$("showPlan").checked) $("showPlan").checked = true; update(); syncFilterUi(); return; }
      if (explicitTopo()) { $("topoSel").value = "auto"; syncFilterUi(); }
      year = +v;
      update();
    });
    // the shared link: ?sw=0.5 opens the page with the bar on
    const sw = parseFloat(new URLSearchParams(location.search).get("sw"));
    if (isFinite(sw) && sw >= 0.03 && sw <= 0.97) { swipeFrac = sw; $("showSwipe").checked = true; }
  }
  function toggleSwipe() {
    const cb = $("showSwipe"), turnOn = !cb.checked;
    if (turnOn) {
      if (!$("showPlan").checked) $("showPlan").checked = true;
      if (explicitTopo()) { $("topoSel").value = "auto"; syncFilterUi(); }
      if (!currentPlan(year)) { const tb = territoryPlans(plans); if (tb.length) year = year < tb[0].year ? tb[0].year : tb[tb.length - 1].year; }   // the nearest plan
    }
    cb.checked = turnOn; update(); syncUrl(); syncFilterUi();
  }
  // the buttons of the map: "then and now" (the bar on/off; a year without a plan jumps to the nearest plan) and "copy the link to this view"
  map.addControl({
    onAdd() {
      const box = document.createElement("div"); box.className = "maplibregl-ctrl maplibregl-ctrl-group";
      const b1 = document.createElement("button"); b1.type = "button"; b1.className = "thenctl"; b1.id = "thenBtn"; b1.appendChild(mkIco("swipe"));
      b1.addEventListener("click", toggleSwipe);
      const b2 = document.createElement("button"); b2.type = "button"; b2.className = "linkctl"; b2.id = "linkBtn"; b2.appendChild(mkIco("link"));
      b2.addEventListener("click", async () => {
        syncUrl();
        const url = location.href;
        try { await navigator.clipboard.writeText(url); setIco(b2, "check"); setTimeout(() => setIco(b2, "link"), 1600); }
        catch (e) { window.prompt(t().linkTitle, url); }
      });
      const b3 = document.createElement("button"); b3.type = "button"; b3.className = "thenctl"; b3.id = "hereBtn"; b3.appendChild(mkIco("pin"));
      b3.addEventListener("click", () => { const cb = $("showHere"); cb.checked = !cb.checked; cb.dispatchEvent(new Event("change", { bubbles: true })); });
      box.appendChild(b1); box.appendChild(b3); box.appendChild(b2); return box;
    },
    onRemove() {},
  }, "top-right");
  function updateThenTitles() {
    const b1 = $("thenBtn"), b2 = $("linkBtn"), b3 = $("hereBtn");
    if (b3) { b3.title = t().showHere; b3.setAttribute("aria-label", t().showHere); b3.setAttribute("aria-pressed", String($("showHere").checked)); }
    if (b1) { b1.title = t().thenTitle; b1.setAttribute("aria-label", t().thenTitle); b1.setAttribute("aria-pressed", String($("showSwipe").checked)); }
    if (b2) { b2.title = t().linkTitle; b2.setAttribute("aria-label", t().linkTitle); }
  }

  // ---- "what was here": a click shows the clicked point cut out of every plan that covers it (plans are loaded one by one, only on demand)
  const HERE_M = 260, HERE_PX = 360;
  const imgCache = {};
  let hereToken = 0;
  function loadImg(url) {
    if (!imgCache[url]) imgCache[url] = new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
    return imgCache[url];
  }
  const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  async function showHere(ll) {
    const L = t();
    if ($("infoModal").hidden) infoFocus = document.activeElement;
    reopenInfo = null;
    $("infoModal").classList.remove("sheet");
    $("imTitle").textContent = L.hereTitle;
    const body = $("imBody");
    body.textContent = "";
    body.className = "herebox";
    infoLine(body, ll.lat.toFixed(5) + ", " + ll.lng.toFixed(5));
    const cover = plans.filter((p) => {
      const c = p.corners, lngs = [c[0][0], c[1][0]], lats = [c[3][1], c[0][1]];
      return ll.lng >= Math.min(...lngs) && ll.lng <= Math.max(...lngs) && ll.lat >= Math.min(...lats) && ll.lat <= Math.max(...lats);
    });
    const wait = infoLine(body, cover.length ? L.hereLoad : L.hereNone);
    $("imReport").textContent = L.fbBtn || "";
    $("infoModal").hidden = false;
    const f = [...$("infoModal").querySelectorAll('button:not([hidden]):not([disabled]), a[href], input:not([hidden]), select:not([hidden])')].filter((el) => el.offsetParent !== null);
    if (f.length) f[0].focus();
    const mine = ++hereToken;
    for (const p of cover) {
      let im;
      try { im = await loadImg(p.image); } catch (e) { continue; }
      if (mine !== hereToken || $("infoModal").hidden) return;
      const c = p.corners, lng0 = c[0][0], lng1 = c[1][0], latT = c[0][1], latB = c[3][1];
      const px = ((ll.lng - lng0) / (lng1 - lng0)) * im.naturalWidth;
      const py = ((mercY(latT) - mercY(ll.lat)) / (mercY(latT) - mercY(latB))) * im.naturalHeight;
      const mPerPx = ((lng1 - lng0) * 111320 * Math.cos((ll.lat * Math.PI) / 180)) / im.naturalWidth;
      const side = HERE_M / mPerPx;
      const cv = document.createElement("canvas");
      cv.width = cv.height = HERE_PX;
      const g = cv.getContext("2d");
      g.fillStyle = "#ddd"; g.fillRect(0, 0, HERE_PX, HERE_PX);
      g.drawImage(im, px - side / 2, py - side / 2, side, side, 0, 0, HERE_PX, HERE_PX);
      g.strokeStyle = "#d6336c"; g.lineWidth = 2;
      g.beginPath(); g.moveTo(HERE_PX / 2 - 12, HERE_PX / 2); g.lineTo(HERE_PX / 2 + 12, HERE_PX / 2); g.moveTo(HERE_PX / 2, HERE_PX / 2 - 12); g.lineTo(HERE_PX / 2, HERE_PX / 2 + 12); g.stroke();
      const fig = document.createElement("figure");
      fig.appendChild(cv);
      const cap = document.createElement("figcaption");
      cap.textContent = p.year + (p.accuracy_m ? " · " + L.hereAcc(p.accuracy_m) : "");
      fig.appendChild(cap);
      body.appendChild(fig);
    }
    if (mine === hereToken && cover.length) wait.textContent = L.hereNote;
  }
  let lastClick = null;                                              // the last click on the map (where and when): a card that opens right after it knows what else lies under the click, see nearCandidates
  map.getContainer().addEventListener("click", (ev) => {          // in the capture phase: before MapLibre sends its own click to the layers whose handlers open the card
    const r = map.getCanvas().getBoundingClientRect();
    lastClick = { t: Date.now(), point: { x: ev.clientX - r.left, y: ev.clientY - r.top } };
  }, true);
  map.on("click", (e) => {
    if (!$("showHere").checked) return;
    queueMicrotask(() => {
      if (e.originalEvent && e.originalEvent._ttHit) return;
      if (openPop) openPop.remove();
      showHere(e.lngLat);
    });
  });
  $("showHere").addEventListener("change", () => { $("map").classList.toggle("here", $("showHere").checked); });

  // plan rasters are added to the map only when a plan is first needed (keeps the first page load light)
  // transport (tram, metro, railway, bridges, avenues) lies above the old plans and the topographic map: layers added later go in just under "admin-line", i.e. above the transport
  // that was added earlier, so the transport is lifted again after every plan or topographic map is added (found out 2026-11-19: the tram was hidden under the topographic map)
  // the layers of the transport, from the bottom: the casing of the avenues, the lines, the cross ticks of the tram, the metro stations (circle, letter), the funicular, the cable car
  const TR_IDS = ["tr-casing", "tr-line", "tr-ticks", "tr-pt", "tr-pt-m", "tr-funic", "tr-cable"];
  function liftTransport() {
    for (const id of TR_IDS) if (map.getLayer(id) && map.getLayer("admin-line")) map.moveLayer(id, "admin-line");
  }
  function ensurePlan(p) {
    if (map.getLayer("plan-" + p.id)) return;
    map.addSource("plan-" + p.id, { type: "image", url: p.overview || p.image, coordinates: p.corners });      // the light copy first (see upgradePlans)
    p._full = !p.overview;
    map.addLayer({ id: "plan-" + p.id, type: "raster", source: "plan-" + p.id, layout: { visibility: "none" },
                   paint: { "raster-opacity": planOpacity(), "raster-fade-duration": 0 } }, "admin-line");
    liftTransport();
    if (dataReady) { setLoading("loadPlan", true); map.once("idle", hideLoading); }
  }
  // The first screen shows the light copy of a plan (p.overview, about 8 m per pixel, made by tools/make_plan_overviews.py): it is as sharp as the screen at the
  // starting scale and 10 times lighter than the full picture. The full picture takes its place when it is needed: when the map is zoomed in until a pixel of the
  // overview is bigger than a pixel of the screen, or at once (in the background, after the first screen) on a screen with a dense pixel grid. No quality is lost.
  function planNeedsFull(p) {
    const zNeed = Math.log2(156543.03 * Math.cos(41.7 * Math.PI / 180) / (p.overview_mpp || 8)) - 0.3;
    return map.getZoom() + Math.log2(window.devicePixelRatio || 1) >= zNeed;
  }
  function upgradePlans() {
    if (!dataReady) return;                                                  // the first screen first
    for (const p of plans) {
      if (p._full || !p.overview) continue;
      const src = map.getSource("plan-" + p.id);
      if (!src || map.getLayoutProperty("plan-" + p.id, "visibility") !== "visible" || !planNeedsFull(p)) continue;
      p._full = true;
      src.updateImage({ url: p.image, coordinates: p.corners });
    }
  }
  map.on("zoomend", upgradePlans);
  map.on("idle", upgradePlans);

  // the periods of the history of Georgia as the sections of the tests for the Georgian citizenship (2024): 4th-10th, 11th-15th, 16th-18th centuries, 19th century - 1921, from 1921.
  // The select shows the period of the year on the slider; a choice jumps to the beginning of the period.
  const EPOCHS = [100, 1001, 1501, 1801, 1921];
  const epochOf = (y) => { let k = 0; for (let i = 0; i < EPOCHS.length; i++) if (y >= EPOCHS[i]) k = i; return k; };
  function buildEpochs() {
    const sel = $("epochSel");
    if (!sel) return;
    sel.textContent = "";
    t().epochs.forEach((name, i) => { const o = document.createElement("option"); o.value = String(i); o.textContent = name; sel.appendChild(o); });
    sel.setAttribute("aria-label", t().ariaEpoch);
    sel.title = t().ariaEpoch;
    sel.value = String(epochOf(year));
    sel.dataset.e = String(epochOf(year));
  }
  $("epochSel").addEventListener("change", (e) => { year = EPOCHS[+e.target.value]; update(); });
  // the band behind the slider: one coloured segment per period, so that it is clear where one period ends and the next begins; labels are numerals only (no translation)
  const EPOCH_SHORT = ["IV\u2013X", "XI\u2013XV", "XVI\u2013XVIII", "XIX\u20131921", "1921\u2013"];
  function buildEpochBand() {
    const box = $("epochBand");
    if (!box) return;
    box.textContent = "";
    const wpx = box.clientWidth || 300;
    EPOCHS.forEach((s0, i) => {
      const v0 = Math.max(0, y2v(s0)), v1 = Math.min(1000, i + 1 < EPOCHS.length ? y2v(EPOCHS[i + 1]) : 1000);
      if (v1 <= v0 + 0.5) return;
      const seg = document.createElement("i");
      seg.style.left = (v0 / 10) + "%";
      seg.style.width = ((v1 - v0) / 10) + "%";
      seg.style.setProperty("--ep", `var(--ep${i})`);
      if (((v1 - v0) / 1000) * wpx >= EPOCH_SHORT[i].length * 6.2 + 8) { const b = document.createElement("b"); b.textContent = EPOCH_SHORT[i]; seg.appendChild(b); }
      box.appendChild(seg);
    });
  }

  function update() {
    ensureInWindow();
    syncFilterUi();
    $("year").textContent = year;
    if ($("epochSel")) { $("epochSel").value = String(epochOf(year)); $("epochSel").dataset.e = String(epochOf(year)); }
    if ($("yearchip")) $("yearchip").textContent = year;
    if ($("tbYear")) $("tbYear").textContent = year;
    $("slider").value = Math.round(y2v(year));
    $("slider").setAttribute("aria-valuetext", String(year));                     // a screen reader says the year, not the position 0-1000
    try { history.replaceState(null, "", "#" + year); } catch (e) {}
    if (!map.getLayer("mon")) return;
    groupBuildings();
    map.setFilter("mon", ["all", filterExpr(), ["!", ["has", "ico"]]]);
    if (map.getLayer("mon-ico")) map.setFilter("mon-ico", ["all", filterExpr(), ["has", "ico"]]);
    if (map.getLayer("mon-ruin")) map.setFilter("mon-ruin", ["all", filterExpr(), ["==", ["get", "ruin"], true]]);
    map.setPaintProperty("mon", "circle-color", ["case",
      ["==", ["get", "national"], true], getCss("--nat"),
      ["<=", ["-", year, ["get", "ye"]], NEW_YEARS], getCss("--accent"),
      getCss("--old")]);
    const pl = currentPlan(year);
    shownPlanId = pl ? pl.id : null;
    for (const p of plans) {
      const on = pl && p.id === pl.id && $("showPlan").checked && !explicitTopo();      // a chosen scale of the topographic map takes the place of the plan
      if (on) ensurePlan(p);
      if (map.getLayer("plan-" + p.id)) map.setLayoutProperty("plan-" + p.id, "visibility", on ? "visible" : "none");
    }
    updateUrban();
    updateSettle();
    updateWater();
    updateDensity();
    updateTransport();
    updateTopo();
    updateC94();
    updateReligious();
    updateScience();
    updateEducation();
    updateMuseums();
    updateBattleMap();
    updatePlaces();
    updateThemes();
    updateMP("mon");
    updateMP("plq");
    updateMP("mod");
    updateMtskheta();
    updateNoPhoto();
    updateRuleBar();
    updateStreets();
    updateSwipe();
    updateThenTitles();
    updateLost();
    if (map.getLayer("admin-line")) map.setLayoutProperty("admin-line", "visibility", layerOn("showAdmin") ? "visible" : "none");
    const oldOn = layerOn("showAdmin") && year >= 1973 && year <= 2005;
    if (map.getLayer("admin-old-line")) map.setLayoutProperty("admin-old-line", "visibility", oldOn ? "visible" : "none");
    const dOn = layerOn("showDistricts") ? "visible" : "none";
    for (const id of ["districts-line", "districts-label"]) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", dOn);
    if (map.getLayer("districts-label")) map.setLayoutProperty("districts-label", "text-field", ["get", "name_" + lang]);
    const hqOn = layerOn("showHistQuarters");
    if ($("showHistQuarters") && $("showHistQuarters").parentElement) $("showHistQuarters").parentElement.title = t().histQuartersNote;
    if (hqOn && typeof ensureHistQuarters === "function") ensureHistQuarters();
    for (const id of ["hist-quarters-fill", "hist-quarters-line", "hist-quarters-label"]) {
      if (!map.getLayer(id)) continue;
      map.setLayoutProperty(id, "visibility", hqOn ? "visible" : "none");
      const gtype = id === "hist-quarters-label" ? "Point" : "Polygon";
      map.setFilter(id, ["all", ["==", ["geometry-type"], gtype], ["<=", ["coalesce", ["get", "y0"], -10000], year]]);
    }
    if (map.getLayer("hist-quarters-label")) map.setLayoutProperty("hist-quarters-label", "text-field", ["get", "name_" + lang]);
    syncSections();
    schedulePanels();
  }

  // The map, the year and the time scale follow every step; the content panels (the text on the left, the views on the right, the chart) are drawn
  // a moment after the last change (0.3 s) and, while the playback runs, only when it stops: they cannot be read at that speed and they made everything jerk.
  let playing = false, panelTimer = 0, panelsDrawn = false;
  function updatePanels() {
    $("count").textContent = t().count(countVisible(), year);
    updateStNames();
    updatePop();
    updateRuleBox();
    updateViews();
    let ar = null;
    for (const x of areas) if (x.year <= year) ar = x;
    $("arealine").textContent = (ar ? t().area(ar.km2, ar.year, ar.src) : "") + ($("showAdmin").checked && year >= 1973 && year <= 2005 ? " · " + t().oldAdmin : "");
    updateDistInfo();
    updatePlanLine();
    $("bndline").textContent = bndText;
    syncSections();
    document.body.classList.remove("stale");
  }
  let secState = {};
  try { secState = JSON.parse(localStorage.getItem("sec") || "{}") || {}; } catch (e) {}
  function syncSections() {
    for (const sec of document.querySelectorAll("#side details.sec")) {
      const id = sec.dataset.sec;
      if (!sec.dataset.ready) {
        sec.dataset.ready = "1";
        if (id in secState) sec.open = !!secState[id];
        sec.addEventListener("toggle", () => { secState[id] = sec.open; try { localStorage.setItem("sec", JSON.stringify(secState)); } catch (e) {} });
      }
      sec.hidden = ![...sec.querySelectorAll(":scope > div")].some((d) => !d.hidden && (d.children.length || d.textContent.trim()));
    }
  }
  function flushPanels() { clearTimeout(panelTimer); panelTimer = 0; updatePanels(); }
  function schedulePanels() {
    if (!panelsDrawn) { panelsDrawn = true; flushPanels(); return; }          // the first drawing is at once
    if (playing) { document.body.classList.add("stale"); liveViews(); return; }
    document.body.classList.add("stale");
    clearTimeout(panelTimer);
    panelTimer = setTimeout(flushPanels, 300);
  }
  // the panel "Views" follows the playback too, but not at every step: at most once in 0.8 s (the set of tiles is rebuilt only when it changes, the tiles and their pictures are reused), the other panels wait for the stop
  let viewsLiveAt = 0;
  function liveViews() {
    const now = performance.now();
    if (now - viewsLiveAt < 800) return;
    viewsLiveAt = now;
    updateViews();
  }

  function updatePlanLine() {
    const pl = currentPlan(year), tb = territoryPlans(plans), sel = $("topoSel"), opt = sel.querySelector('option[value="' + topoKey() + '"]');
    $("planline").textContent = explicitTopo() ? t().topoLine(opt.textContent) : pl ? t().plan(pl.year, pl.accuracy_m) : topoWanted() ? t().topoLine(opt.textContent) : (tb.length ? t().noPlan(tb[0].year, tb[tb.length - 1].year, year) : "");
  }

  function applyLang() {
    document.documentElement.lang = lang;
    document.title = t().title;
    if (typeof feedbackRefreshCtx === "function") feedbackRefreshCtx();
    $("title").textContent = t().title;
    syncLangUi();
    if ($("loading") && !$("loading").hidden) $("loadingTxt").textContent = t()[loadKey];
    $("slider").setAttribute("aria-label", t().ariaYear);
    if ($("entrLink")) $("entrLink").href = "entrances/?lang=" + lang;
    { const sel = $("pagesSel");                                               // the sections of the site: the map, the walking route, the running route
      if (sel) {
        sel.textContent = "";
        sel.setAttribute("aria-label", t().ariaPages); sel.title = t().ariaPages;
        for (const [v, k] of [["./", "navMap"], ["entrances/", "navEntr"], ["run/", "navRun"], ["museums/", "navMus"], ["mtskheta/", "navMtskheta"], ["ethno/", "navEthno"], ["lost/", "navLost"]]) { const o = document.createElement("option"); o.value = v; o.textContent = t()[k]; sel.appendChild(o); }
        sel.value = "./";
      } }
    $("speed").setAttribute("aria-label", t().ariaSpeed);
    buildEpochs();
    $("btnMore").setAttribute("aria-label", t().ariaMore); $("btnMore").title = t().ariaMore;
    $("vmPrev").setAttribute("aria-label", t().ariaPrev);
    $("vmNext").setAttribute("aria-label", t().ariaNext);
    if (typeof updateLocTitles === "function") updateLocTitles();
    if (typeof updateFoldTitles === "function" && $("tbToggle")) updateFoldTitles();
    document.querySelectorAll(".pclose").forEach((b) => b.setAttribute("aria-label", t().ariaClose));
    document.querySelectorAll(".pop-close").forEach((b) => { b.textContent = t().viewClose; });
    if ($("fbContactInput")) $("fbContactInput").placeholder = t().fbContactPh;
    updateVersionBtn();
    updatePhotoUi();
    if (window.TT_PWA) window.TT_PWA.retext();
    document.querySelectorAll("[data-i]").forEach((el) => { el.textContent = t()[el.dataset.i]; });
    $("fbOpen").title = t().fbBtn; $("fbOpen").setAttribute("aria-label", t().fbBtn);
    updateZoomUi();
    updateSearchUi();
    updateC94Ui();
    updateRelUi();
    updateRuleLine();
    if (typeof syncModeUi === "function") syncModeUi();
    updateSciUi();
    updateEduUi();
    updateMusUi();
    updateBattleMapUi();
    updatePlacesUi();
    updateThemes();
    updateMPUi();
    $("note").textContent = t().note(undated);
    buildAbout();
    buildHow();
    update();
  }

  function buildHow() {
    const box = $("howtext");
    if (!box) return;
    box.textContent = "";
    for (const para of t().how) {
      const p = document.createElement("p");
      p.className = "small";
      p.textContent = para;
      box.appendChild(p);
    }
    let seen = false;
    try { seen = localStorage.getItem("howSeen") === "1"; } catch (e) {}
    if (!seen) {                                          // opened once on the first visit
      $("how").open = true;
      try { localStorage.setItem("howSeen", "1"); } catch (e) {}
    }
  }

  // the window "Literature and sources": the list is made by tools/build_bibliography.py from the data of the events
  let biblioData = null;
  async function showBiblio() {
    if ($("aboutModal") && !$("aboutModal").hidden) { $("aboutModal").hidden = true; aboutFocus = null; }
    try {
      if (!biblioData) {
        biblioData = await getJSON("data/bibliography.json", 1);
      }
    } catch (e) {
      openInfo((body) => infoLine(body, t().biblioFail), false, t().biblioTitle);
      return;
    }
    const d = biblioData;
    openInfo((body) => {
      infoLine(body, t().biblioIntro);
      const head = (txt) => { const h = document.createElement("h4"); h.textContent = txt; body.appendChild(h); };
      const links = (box, arr) => {
        for (const l of arr) {
          box.appendChild(document.createTextNode(" "));
          const a = document.createElement("a");
          a.href = l.u; a.target = "_blank"; a.rel = "noopener";
          a.textContent = l.t === "scan" ? t().biblioScan : l.t;
          box.appendChild(a);
        }
      };
      const refText = (x) => (typeof x.ref === "string" ? x.ref : (x.ref?.[lang] || x.ref?.en || x.ref?.ru || ""));
      head(t().biblioBooks);
      for (const b of d.books) {
        const row = infoLine(body, refText(b) + " (" + t().biblioEvents(b.events) + ")");
        links(row, b.links);
      }
      head(t().biblioConsulted);
      for (const b of d.consulted) {
        const row = infoLine(body, refText(b));
        links(row, b.links);
      }
      head(t().biblioWeb);
      for (const w of d.web) infoLine(body, w.name + ": " + w.pages + " / " + t().biblioEvents(w.events));
      infoLine(body, t().biblioMethod);
    }, false, t().biblioTitle);
  }
  $("btnBiblio").addEventListener("click", showBiblio);

  function buildAbout() {
    const box = $("abouttext");
    box.textContent = "";
    for (const para of t().about) {
      const p = document.createElement("p");
      p.className = "small";
      p.textContent = para;
      box.appendChild(p);
    }
  }

  function buildTicks() {
    const box = $("ticks");
    box.textContent = "";
    const add = (y, cls) => {
      const s = document.createElement("span");
      s.textContent = y;
      s.title = String(y);
      if (cls) s.className = cls;
      s.style.left = `calc(8px + (100% - 16px) * ${y2v(y) / 1000})`;
      s.addEventListener("click", () => { year = y; update(); });
      box.appendChild(s);
    };
    // every year that has a data snapshot (built-up outline or old plan) is marked and clickable; round years fill gaps
    const lo = zoomLo, hi = zoomHi, zoomed = KNOTS !== FULL_KNOTS;
    const marked = [...new Set([...urbanSnaps, ...plans.map((p) => p.year), ...views.map((v) => v.year)])].filter((y) => y >= lo && y <= hi).sort((a, b) => a - b);
    const round = [];
    let last = MAX;
    if (!zoomed) {
      for (let y = 400; y < 1700; y += 200) round.push(y);                  // the compressed early period: every 200 years
      for (let y = 1750; y <= MAX; y += 50) if (!marked.some((p) => Math.abs(p - y) < 12)) round.push(y);
    } else {
      const span = hi - lo, st = span <= 40 ? 2 : span <= 70 ? 5 : span <= 120 ? 10 : span <= 260 ? 25 : 50;   // zoomed: round years with a finer step
      for (let y = Math.ceil(lo / st) * st; y <= hi; y += st) if (!marked.some((p) => Math.abs(p - y) < st / 2)) round.push(y);
      last = hi;
    }
    if (!marked.some((p) => Math.abs(p - last) < 12)) round.push(last);
    round.unshift(lo);
    const width = Math.max(box.clientWidth - 16, 260);
    const mob = window.matchMedia("(max-width:640px)").matches;
    const gap = mob ? 48 : 46;
    const rows = [[], []], tickXs = [];                      // x positions of labels on up to 2 rows, and of tick lines
    const fits = (r, x) => rows[r].every((q) => Math.abs(q - x) >= gap);
    const items = [];
    for (const y of marked) {                                // snapshot years first: label if room, tick only if not piled on another
      const x = (y2v(y) / 1000) * width;
      const r = fits(0, x) ? 0 : (!mob && fits(1, x)) ? 1 : -1;
      if (r >= 0) { rows[r].push(x); tickXs.push(x); items.push({ y, cls: "plan", r, label: true }); }
      else if (tickXs.every((q) => Math.abs(q - x) >= 7)) { tickXs.push(x); items.push({ y, cls: "plan", r: -1, label: false }); }
    }
    for (const y of round) {                                 // round years only where they do not collide
      const x = (y2v(y) / 1000) * width;
      const r = fits(0, x) ? 0 : (!mob && fits(1, x)) ? 1 : -1;
      if (r >= 0) { rows[r].push(x); tickXs.push(x); items.push({ y, cls: "", r, label: true }); }
    }
    for (const it of items) add(it.y, (it.cls + (it.r === 1 ? " r2" : "") + (it.label ? "" : " nl")).trim());
  }

  // historical events (invasions, earthquakes, floods, changes of power): icons above the slider; every event has a source (data/history_events.json)
  let histEvents = [];
  // objects named in the 1894 description of Tbilisi (Majd-os-Saltaneh): a small layer, shown 1894-1899
  let c94 = null, c94Loading = null;
  function ensureC94() {
    if (c94) return Promise.resolve(c94);
    if (c94Loading) return c94Loading;
    c94Loading = getJSON("data/city1894.json", 2).then((d) => { c94 = d; addC94(); return c94; }).catch((e) => { console.error("c94", e && e.message); c94Loading = null; return null; });
    return c94Loading;
  }
  function c94Active() { return c94 && layerOn("showThmTravelers") && year >= c94.y0 && year < c94.y1; }
  function updateC94() {
    if (layerOn("showThmTravelers") && !c94) ensureC94();
    if (!c94 || !map.getLayer("c94-pt")) return;
    const on = c94Active();
    for (const id of ["c94-pt", "c94-lb"]) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
  }
  function updateC94Ui() {
    if (!c94 || !map.getSource("c94")) return;
    for (const f of c94.features) f.properties.short = (f.properties.name[lang] || f.properties.name.en).split(":")[0];
    setOverlayData(map.getSource("c94"), c94);
  }
  function addC94() {
    if (!c94 || map.getSource("c94")) return;
    if (!map.isStyleLoaded()) { map.once("idle", addC94); return; }
    map.addSource("c94", { type: "geojson", data: c94 });
    map.addLayer({ id: "c94-pt", type: "circle", source: "c94", layout: { visibility: "none" }, paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 5, 17, 10], "circle-color": "#0b7285", "circle-stroke-color": "#ffffff", "circle-stroke-width": 2 } });
    map.addLayer({ id: "c94-lb", type: "symbol", source: "c94", minzoom: 14.5, layout: { visibility: "none", "text-field": ["get", "short"], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-offset": [0, 1.2], "text-anchor": "top", "text-optional": true }, paint: { "text-color": "#0b4a56", "text-halo-color": "#ffffff", "text-halo-width": 2 } });
    updateC94Ui();
    onLayerClick("c94-pt", (e) => { if (!claimClick(e)) return; if (e.features && e.features[0]) popupC94(e.features[0].properties, e.lngLat); });
    map.on("mouseenter", "c94-pt", () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "c94-pt", () => { map.getCanvas().style.cursor = ""; });
    updateC94();
  }
  function popupC94(p, lngLat) {
    reopenPopup = () => popupC94(p, lngLat);
    const L = t();
    const nm = typeof p.name === "string" ? JSON.parse(p.name) : p.name;
    const { el, addBlock } = createCard({ category: L.c94Title, catColor: CAT_COLOR.c94, title: nm[lang] || nm.en });
    const c94Intro = lang === "ru" ? "Из заметок иранского путешественника (1894): " : (lang === "ka" ? "1894 წლის ირანელი მოგზაურის ჩანაწერებიდან: " : "From the 1894 traveler's notes: ");
    addBlock(c94Intro + pickName(p.what));
    if (p.note && p.note !== "null") addBlock(pickName(p.note), "small");
    addBlock(L.c94Pos + ": " + pickName(p.pos) + " (" + (L.c94Conf[p.conf] || p.conf) + ")", "small");
    const sr = addBlock("", "src");
    const a = document.createElement("a");
    a.href = c94.src_url; a.target = "_blank"; a.rel = "noopener"; a.textContent = pickName(c94.source) + ", " + pickName(p.page);
    sr.appendChild(document.createTextNode(L.c94Src + ": "));
    sr.appendChild(a);
    if (p.reg) appendPassport(el, p.reg);
    appendBuildingExtras(el, "94:" + p.id, p);
    actions(el, null, fbRef("C94", p.id ?? p.num, el));
    showPopup(CARD_WIDTH, lngLat, el);
  }
  let popData = null;
  function updatePop() {
    const box = $("popbox");
    if (!box || !popData) return;
    const L = t(), P = popData.points;
    box.textContent = "";
    const prev = P.filter((p) => p.y <= year);
    if (!prev.length) { box.hidden = true; return; }
    box.hidden = false;
    const cur = prev[prev.length - 1];
    const h = document.createElement("div");
    const b = document.createElement("b");
    b.textContent = L.popTitle + ": ";
    h.appendChild(b);
    h.appendChild(document.createTextNode("~" + cur.v.toLocaleString(lang === "ru" ? "ru-RU" : lang === "ka" ? "ka-GE" : "en-US") + " (" + cur.y + ")"));
    box.appendChild(h);
    const ssrc = popData.sources[cur.s];
    const d = document.createElement("div");
    d.className = "src";
    const a = document.createElement("a");
    a.href = ssrc.url; a.target = "_blank"; a.rel = "noopener"; a.textContent = "[src]";
    d.appendChild(document.createTextNode((cur.u && pickName(cur.u) || (cur.ref && pickName(cur.ref)) || "") + " "));
    d.appendChild(a);
    box.appendChild(d);
    // chart: linear years 1800-2026, population in thousands
    const W = 260, H = 70, x0 = 4, x1 = W - 4, ymax = 1400000, Y0 = 1800, Y1 = 2026;
    const X = (y) => x0 + ((y - Y0) / (Y1 - Y0)) * (x1 - x0), Yv = (v) => H - 4 - (v / ymax) * (H - 10);
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    const sol = P.filter((p) => p.q !== "outlier" && p.q !== "uncertain");
    const pl = document.createElementNS(ns, "polyline");
    pl.setAttribute("points", sol.map((p) => X(p.y).toFixed(1) + "," + Yv(p.v).toFixed(1)).join(" "));
    pl.setAttribute("fill", "none"); pl.setAttribute("stroke", getCss("--old")); pl.setAttribute("stroke-width", "1.5");
    svg.appendChild(pl);
    for (const p of P) {
      const c = document.createElementNS(ns, "circle");
      c.setAttribute("cx", X(p.y)); c.setAttribute("cy", Yv(p.v)); c.setAttribute("r", p === cur ? 4 : 2.4);
      const hollow = p.q === "outlier" || p.q === "uncertain";
      c.setAttribute("fill", hollow ? "none" : p === cur ? getCss("--accent") : getCss("--old"));
      c.setAttribute("stroke", p === cur ? getCss("--accent") : getCss("--old")); c.setAttribute("stroke-width", "1.2");
      svg.appendChild(c);
    }
    if (year >= Y0 && year <= Y1) {
      const ln = document.createElementNS(ns, "line");
      ln.setAttribute("x1", X(year)); ln.setAttribute("x2", X(year)); ln.setAttribute("y1", 2); ln.setAttribute("y2", H - 2);
      ln.setAttribute("stroke", getCss("--accent")); ln.setAttribute("stroke-dasharray", "2 2");
      svg.appendChild(ln);
    }
    box.appendChild(svg);
    const n = document.createElement("div");
    n.className = "src";
    n.textContent = L.popNote;
    box.appendChild(n);
  }
  // a text that may be a plain string, a {ru,en,ka} object, or such an object as a JSON string (MapLibre stringifies nested feature properties)
  const pickName = (o) => {
    if (typeof o === "string") { if (o[0] !== "{") return o; try { o = JSON.parse(o); } catch (e) { return o; } }
    return o ? o[lang] || o.en || o.ru || "" : "";
  };
  let stNames = [], stGeom = {}, trStations = [];                 // trStations: the stations of the metro (for the search)
  function updateStLabelsLayer() {
    const src = map.getSource("stlabels");
    if (!src) return;
    const feats = [];
    if (layerOn("showStLabels")) {
      for (const st of stNames) {
        const g = stGeom[st.geom || st.now.en], iv = st.iv.find((x) => year >= x[0] && year < x[1] && x[2]);
        if (g && iv) feats.push({ type: "Feature", geometry: g, properties: { t: pickName(iv[2]), k: stNames.indexOf(st) } });
      }
    }
    setOverlayData(src, { type: "FeatureCollection", features: feats });
  }
  // the road-name labels of the basemap lie under the old plan; they can be lifted above it (below the object dots)
  const ROAD_LABELS = ["highway-name-path", "highway-name-minor", "highway-name-major"];
  let roadOrigin = null;
  function updateRoadLabels() {
    const ids = ROAD_LABELS.filter((id) => map.getLayer(id));
    if (!ids.length) return;
    if (!roadOrigin) {
      const order = map.getStyle().layers.map((l) => l.id);
      roadOrigin = ids.map((id) => [id, order[order.indexOf(id) + 1]]);
    }
    if ($("roadLabels").checked) {
      const before = map.getLayer("mon") ? "mon" : undefined;
      for (const id of ids) { map.setLayoutProperty(id, "visibility", "visible"); map.moveLayer(id, before); }
    } else {
      for (const [id, next] of roadOrigin) if (map.getLayer(id)) { map.setLayoutProperty(id, "visibility", "none"); map.moveLayer(id, next); }
    }
  }
  function addStLabelsLayer() {
    if (map.getSource("stlabels")) return;
    map.addSource("stlabels", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    const paint = { "text-color": "#8b0a0a", "text-halo-color": "#ffffff", "text-halo-width": 3.2 };
    map.addLayer({ id: "stl-line", type: "symbol", source: "stlabels", filter: ["!=", ["geometry-type"], "Point"],
                   layout: { "symbol-placement": "line", "text-field": ["get", "t"], "text-font": ["Noto Sans Bold"], "text-size": 16, "text-letter-spacing": 0.04, "text-max-angle": 40, "symbol-spacing": 350, "text-allow-overlap": true, "text-ignore-placement": true }, paint });
    map.addLayer({ id: "stl-pt", type: "symbol", source: "stlabels", filter: ["==", ["geometry-type"], "Point"],
                   layout: { "text-field": ["get", "t"], "text-font": ["Noto Sans Bold"], "text-size": 15, "text-anchor": "center", "text-allow-overlap": true, "text-ignore-placement": true }, paint });
    for (const id of ["stl-line", "stl-pt"]) {                    // a click on the name of a street opens the card of the street
      onLayerClick(id, (e) => { if (!claimClick(e)) return; const f = e.features && e.features[0]; if (f && stNames[f.properties.k]) showStreetCard(stNames[f.properties.k]); });
      map.on("mouseenter", id, () => { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", id, () => { map.getCanvas().style.cursor = ""; });
    }
  }
  // the namesake (in whose honour or after what the object is named; data/namesakes.json, loaded when a card or a popup is opened): the name, the years, the description of the encyclopedia of 2008 with its
  // page, a link to Wikipedia only where the link is confirmed (tools/verify_namesakes.py)
  let namesakes = null;
  async function loadNamesakes() {
    if (!namesakes) { try { namesakes = await getJSON("data/namesakes.json", 1); } catch (e) { return { streets: {}, objects: {}, ui: {} }; } }   // a failure is not remembered: the next card asks again
    return namesakes;
  }
  function addNamesake(parent, it) {
    const U = (k) => ((namesakes.ui || {})[k] && ((namesakes.ui[k][lang]) || namesakes.ui[k].en)) || "";
    const d = document.createElement("div");
    d.className = "small";
    const yrs = it.y ? " (" + (it.y[0] != null ? it.y[0] : "?") + "\u2013" + (it.y[1] != null ? it.y[1] : "") + ")" : "";
    const desc = it.d && (it.d[lang] || it.d.en);
    d.textContent = U("named") + ": " + (it.n[lang] || it.n.en) + yrs + (desc ? " \u2014 " + desc : "") + " ";
    const l = it.w && [lang, "en", "ru", "ka"].find((x) => it.w[x]);
    if (l) { const a = document.createElement("a"); a.href = "https://" + l + ".wikipedia.org/wiki/" + encodeURIComponent(it.w[l].replace(/ /g, "_")); a.target = "_blank"; a.rel = "noopener"; a.textContent = U("wiki") + " (" + l + ")"; d.appendChild(a); }
    parent.appendChild(d);
    if (it.p) { const b = document.createElement("div"); b.className = "small"; b.textContent = U("book") + " " + it.p; parent.appendChild(b); }
  }
  async function addNamesakeTo(parent, id) {                       // for a popup that is already on the screen: the line comes when the file is loaded
    const ns = await loadNamesakes();
    if (ns.objects[id]) addNamesake(parent, ns.objects[id]);
  }
  // the card of a street: the name today, every former name with its years (also the names without a year), the note and the source (a link or a book with the page)
  let stNotes = null;                                             // the notes of the streets: street_notes.json, loaded when the first card is opened
  let stObjects = null;                                           // the objects on the streets (buildings, monuments, ...): street_objects.json, loaded with the first card
  const OBJ_KINDS = ["building", "monument", "church", "memorial", "vanished", "planner"];
  let stCardSeq = 0;                                              // the last card asked for wins: a slow first load of the files must not open an older street over a newer one
  async function showStreetCard(s, fly, fromResult = false) {
    const mySeq = ++stCardSeq, myTok = infoToken;                   // also stale when another card was opened or the window was closed while the files were loading
    let notesNow = stNotes, objectsNow = stObjects;                // a failed load gives an empty set for this card only and is not cached
    if (!notesNow) { try { notesNow = stNotes = (await getJSON("data/street_notes.json", 2)).notes; } catch (e) { notesNow = {}; } }
    if (!objectsNow) { try { objectsNow = stObjects = (await getJSON("data/street_objects.json", 2)).objects; } catch (e) { objectsNow = {}; } }
    const nsAll = await loadNamesakes();
    if (mySeq !== stCardSeq || myTok !== infoToken) return;
    reopenInfo = () => showStreetCard(s);
    try { const u = new URL(location.href); u.searchParams.set("o", "st:" + (s.geom || s.now.en)); history.replaceState(null, "", u.pathname + u.search + u.hash); } catch (e) {}
    const L = t(), now = s.now[lang] || s.now.en, note = notesNow[s.geom || s.now.en];
    withSearchBack(fromResult, () => openInfo((body) => {
      infoLine(body, now, "");
      for (const iv of s.iv) if (iv[2]) infoLine(body, iv[0] + "–" + (iv[1] >= 9999 ? "" : iv[1]) + " · " + pickName(iv[2]), "small");
      if (s.undated && s.undated.length) infoLine(body, L.stUndated + ": " + s.undated.map((u) => pickName(u)).join("; "), "small");
      if (note) {
        let nt = pickName(note);
        if (s.undated && s.undated.length) {
          nt = nt
            .replace(/(?:Энциклопедия «Тбилиси\. Улицы, проспекты, площади» \(2008\): |Encyclopedia 'Tbilisi\. Streets, avenues, squares' \(2008\): |ენციკლოპედია „თბილისი\. ქუჩები, გამზირები, მოედნები“ \(2008\): )?(?:Ранее называлась \(год не назван\)|Earlier called \(the year is not named\)|ადრე ერქვა \(წელი დასახელებული არ არის\)): [^.\n]+\.?/g, "")
            .replace(/\s{2,}/g, " ").trim();
        }
        if (nt) infoLine(body, nt);
      }
      const nsItem = nsAll.streets[s.geom || s.now.en];
      if (nsItem) addNamesake(body, nsItem);
      appendCrosslinks(body, "st:" + (s.geom || s.now.en));
      const objs = objectsNow[s.geom || s.now.en];
      if (objs && objs.length) {                                  // "On the street": by kind, each with the person (the role), the years and the house number
        infoLine(body, L.objTitle + ":", "");
        for (const k of OBJ_KINDS) {
          const list = objs.filter((o) => o.k === k);
          if (!list.length) continue;
          infoLine(body, L.objKinds[k], "small");
          for (const o of list) {
            const parts = [k === "planner" ? "" : pickName(o.n)];
            if (o.p) parts.push(pickName(o.p) + (o.r ? " (" + L.objRoles[o.r] + ")" : ""));
            else if (o.r && k !== "planner") parts.push(L.objRoles[o.r]);
            if (o.y) parts.push(o.y.join("–"));
            if (o.a) parts.push("№ " + o.a);
            infoLine(body, "• " + parts.filter(Boolean).join(" · "), "small");
          }
        }
      }
      infoLine(body, L.evSrc + ":");
      if (s.src) { const d = infoLine(body, "", "small"), a = document.createElement("a"); a.href = s.src; a.target = "_blank"; a.rel = "noopener"; a.textContent = decodeURI(s.src); d.appendChild(a); }
      if (s.book) infoLine(body, s.book, "small");
    }, false, now));
    const g = stGeom[s.geom || s.now.en];
    if (fly && g) {
      const pts = g.type === "Point" ? [g.coordinates] : g.coordinates.flat();
      const b = pts.reduce((a, p) => [Math.min(a[0], p[0]), Math.min(a[1], p[1]), Math.max(a[2], p[0]), Math.max(a[3], p[1])], [180, 90, -180, -90]);
      map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 80, maxZoom: 17, duration: 1200 });
    }
  }
  function updateStNames() {
    updateStLabelsLayer();
    updateRoadLabels();
    const box = $("stnames");
    if (!box) return;
    const L = t(), rows = [];
    for (const s of stNames) {
      const iv = s.iv.find((x) => year >= x[0] && year < x[1] && x[2]);
      if (iv) rows.push([pickName(iv[2]), s.now[lang] || s.now.en, s.src, s.book, s]);
    }
    box.textContent = "";
    box.hidden = !rows.length;
    if (!rows.length) return;
    const h = document.createElement("div");
    h.textContent = L.stTitle;
    box.appendChild(h);
    for (const [old, now, src, book, st] of rows) {
      const d = document.createElement("div");
      d.style.cursor = "pointer";
      d.addEventListener("click", (e) => { if (!e.target.closest("a")) showStreetCard(st, true); });   // the card of the street
      const b = document.createElement("b");
      b.textContent = old;
      d.appendChild(b);
      d.appendChild(document.createTextNode(" \u2192 " + L.stNow + ": " + now + " "));
      if (src) {
        const a = document.createElement("a");
        a.href = src; a.target = "_blank"; a.rel = "noopener"; a.className = "src"; a.textContent = "[src]";
        d.appendChild(a);
      } else if (book) {                                          // a book without a link: the reference with the page, as plain text
        const sp = document.createElement("span");
        sp.className = "src"; sp.textContent = "[" + book + "]";
        d.appendChild(sp);
      }
      box.appendChild(d);
    }
    const m = document.createElement("div");
    m.className = "src";
    m.textContent = L.stMore;
    box.appendChild(m);
  }
  const EV_ICON = { unrest: "ev-unrest", oldest: "ev-oldest", build: "ev-build", invasion: "ev-invasion", battle: "ev-battle", earthquake: "ev-earthquake", fire: "ev-fire", flood: "ev-flood", power: "ev-power", science: "ev-science", other: "ev-other" };
  function buildEvMarks() {
    const box = $("evmarks");
    if (!box) return;
    box.textContent = "";
    // markers that would overlap on the scale are merged into one marker with a count; a click on it lists the events
    const W = Math.max(0, box.clientWidth - 16), GAP = window.matchMedia("(max-width:640px)").matches ? 32 : 28;
    const items = histEvents.filter((ev) => (ev.cat !== "battle" || $("showBattles").checked) && ev.year >= zoomLo && ev.year <= zoomHi).map((ev) => ({ ev, x: 8 + W * (y2v(ev.year) / 1000) })).sort((a, b) => a.x - b.x || a.ev.year - b.ev.year);
    const groups = [];
    for (const it of items) {
      const g = groups[groups.length - 1];
      if (g && it.x - g.x0 < GAP) g.list.push(it.ev); else groups.push({ x0: it.x, list: [it.ev] });
    }
    for (const g of groups) {
      const b = document.createElement("button");
      b.type = "button";
      const first = g.list[0];
      b.appendChild(mkIco(EV_ICON[first.cat] || EV_ICON.other, "ico evico"));
      b.style.left = `calc(8px + (100% - 16px) * ${y2v(first.year) / 1000})`;
      if (g.list.length === 1) {
        b.title = first.date + " \u00B7 " + (first[lang] || first.en);
        b.addEventListener("click", () => { year = first.year; update(); showHistEvent(first); });
      } else {
        const last = g.list[g.list.length - 1];
        b.className = "cl";
        b.dataset.n = g.list.length;
        b.title = g.list.length + " \u00B7 " + first.year + (last.year !== first.year ? "\u2013" + last.year : "");
        b.addEventListener("click", () => showEventList(g.list));
      }
      b.setAttribute("aria-label", b.title);
      box.appendChild(b);
    }
  }
  function showEventList(list) {
    reopenInfo = () => showEventList(list);
    const L = t();
    openInfo((body) => {
      for (const ev of list) {
        const d = document.createElement("div");
        d.className = "evrow";
        const txt = ev[lang] || ev.en;
        d.appendChild(mkIco(EV_ICON[ev.cat] || EV_ICON.other, "ico evico"));
        const sp = document.createElement("span");
        sp.textContent = ev.date + " \u00B7 " + (txt.length > 130 ? txt.slice(0, 127) + "\u2026" : txt);
        d.appendChild(sp);
        d.tabIndex = 0;
        d.addEventListener("click", () => { year = ev.year; update(); showHistEvent(ev); });
        d.addEventListener("keydown", (e) => { if (e.key === "Enter") d.click(); });
        body.appendChild(d);
      }
    });
    $("imTitle").textContent = L.evCluster;
  }
  { let rz = null; window.addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => { buildTicks(); buildEpochBand(); if (histEvents.length) buildEvMarks(); }, 150); }); }
  let evMarker = null;
  // a red pin on the map at the place of the event, the map flies there; the card of the event is a sheet at the bottom (the map stays in sight)
  function pinElement(label) {
    const wrap = document.createElement("div");
    wrap.className = "evpinwrap"; wrap.setAttribute("role", "img"); wrap.setAttribute("aria-label", label);
    const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 30 42"); svg.setAttribute("width", "30"); svg.setAttribute("height", "42"); svg.setAttribute("class", "evpin");
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", "M15 1C7.3 1 1.5 6.9 1.5 14.4c0 9.8 11.3 24.2 12.6 25.8a1.1 1.1 0 0 0 1.8 0c1.3-1.6 12.6-16 12.6-25.8C28.5 6.9 22.7 1 15 1z");
    p.setAttribute("fill", "#e03131"); p.setAttribute("stroke", "#fff"); p.setAttribute("stroke-width", "2");
    const c = document.createElementNS(NS, "circle");
    c.setAttribute("cx", "15"); c.setAttribute("cy", "14.5"); c.setAttribute("r", "5.2"); c.setAttribute("fill", "#fff");
    svg.append(p, c);
    const ring = document.createElement("span"); ring.className = "evring";
    wrap.append(ring, svg);
    return wrap;
  }
  function showEventPlace(ev) {
    if (evMarker) { evMarker.remove(); evMarker = null; }
    if (!ev.place) return;
    const nm = ev.place[lang] || ev.place.en || "";
    evMarker = new maplibregl.Marker({ element: pinElement(nm), anchor: "bottom" }).setLngLat([ev.place.lng, ev.place.lat]).addTo(map);
    evMarker.getElement().setAttribute("aria-label", nm);        // MapLibre sets its own label "Map marker"
    const topB = ($("top") ? Math.round($("top").getBoundingClientRect().bottom) : 52) + 12;
    const tbTop = $("timebar") ? $("timebar").getBoundingClientRect().top : window.innerHeight;
    const pbTop = ($("powerBar") && !$("powerBar").hidden) ? $("powerBar").getBoundingClientRect().top : window.innerHeight;
    const botClear = Math.max(0, Math.round(window.innerHeight - Math.min(tbTop, pbTop)));
    const pad = { top: topB, bottom: Math.max(botClear + 16, Math.min(Math.round(window.innerHeight * 0.42), 380) + Math.round(botClear * 0.3)), left: 16, right: 16 };
    map.flyTo({ center: [ev.place.lng, ev.place.lat], zoom: ev.place.zoom || 16, padding: pad, duration: 1200 });
  }
  function showHistEvent(ev) {
    if (window.TT_closePanels) window.TT_closePanels();          // a phone: the card takes the place of the open panel
    if (ev.cat === "battle" && !$("showBattles").checked) { $("showBattles").checked = true; buildEvMarks(); syncFilterUi(); }          // an opened battle must be visible on the scale
    reopenInfo = () => showHistEvent(ev);
    const L = t();
    showEventPlace(ev);
    openInfo((body) => {
      infoLine(body, ev.date + " \u00B7 " + (L.evCats[ev.cat] || ""), "small");
      infoLine(body, ev[lang] || ev.en, "");
      if (ev.note) infoLine(body, pickName(ev.note));
      if (ev.place) infoLine(body, "\uD83D\uDCCD " + (ev.place[lang] || ev.place.en));
      else infoLine(body, "\uD83D\uDCCD " + L.evNoPlace, "small");
      const isWikiU = (u) => /wikipedia\.org/i.test(typeof u === "string" ? u : u.url || "");
      const primEv = ev.src.filter((u) => !isWikiU(u));
      const wikiEv = ev.src.filter((u) => isWikiU(u));
      if (wikiEv.length) infoLine(body, L.evNote);
      const drawEvSrc = (arr, lbl) => {
        if (!arr.length) return;
        infoLine(body, lbl + ":");
        const merged = [], byBook = new Map();
        for (const u of arr) {
          const m = typeof u !== "string" && !u.url && u.label ? /^(.*,\s*(?:PDF\s+)?(?:p\.|с\.|გვ\.)\s*)(\d+(?:\s*[–-]\s*\d+)?)$/.exec(u.label) : null;
          if (m) {
            const existing = byBook.get(m[1]);
            if (existing) {
              if (!existing.pages.includes(m[2])) existing.pages.push(m[2]);
              continue;
            }
            const entry = { prefix: m[1], pages: [m[2]] };
            byBook.set(m[1], entry);
            merged.push(entry);
          } else {
            merged.push(u);
          }
        }
        for (const u of merged) {
          const d = document.createElement("div");
          d.className = "small";
          if (u.prefix) {
            d.textContent = u.prefix + u.pages.join(", ");
            body.appendChild(d);
            continue;
          }
          if (typeof u !== "string" && !u.url) {                  // a book without a link: the reference with the page, as plain text
            d.textContent = u.label;
            body.appendChild(d);
            continue;
          }
          const a = document.createElement("a");
          const url = typeof u === "string" ? u : u.url;
          a.href = url; a.target = "_blank"; a.rel = "noopener"; a.textContent = typeof u === "string" ? decodeURI(u) : u.label + " \u2014 " + decodeURI(url);
          d.appendChild(a);
          body.appendChild(d);
        }
      };
      drawEvSrc(primEv, L.evSrc);
      drawEvSrc(wikiEv, L.moreInfo || "Further reading");
    }, !!ev.place);
  }

  let photoInfo = null, photoInfoP = null, infoToken = 0;
  function ensurePhotoInfo() { return photoInfo ? Promise.resolve(photoInfo) : (photoInfoP ||= getJSON("data/photos.json").then((d) => (photoInfo = d)).catch((e) => { photoInfoP = null; throw e; })); }
  // Details that do not belong on the card (licences, sources, register notes) live in a separate window opened by a button.
  let infoFocus = null, viewFocus = null, fbFocus = null;       // the element that had the focus before a window was opened: the focus goes back to it
  const FOCUSABLE = 'button:not([hidden]):not([disabled]), a[href], input:not([hidden]):not([disabled]):not([tabindex="-1"]), select:not([hidden]):not([disabled]), textarea:not([hidden]):not([disabled])';
  const giveFocusBack = (el, ...fallbacks) => {                 // the element may be gone (the tiles are rebuilt when the year changes) or inside a closed #moreMenu
    const extra = el && el.closest && el.closest("#moreMenu") ? ["#btnMore"] : [];
    const cands = [el, ...fallbacks.map((q) => document.querySelector(q)), ...extra.map((q) => document.querySelector(q))];
    const target = cands.find((c) => c && c.isConnected && c.offsetParent !== null);
    if (target) { try { target.focus({ preventScroll: true }); } catch (e) {} }
  };
  function openInfo(build, sheet, title) {
    ++infoToken;
    if ($("infoModal").hidden) infoFocus = document.activeElement;
    $("imTitle").textContent = title || t().infoTitle;
    const body = $("imBody");
    body.textContent = "";
    body.className = "";
    const bs = makeBackSearchBtn(closeInfo);
    if (bs) body.appendChild(bs);
    build(body);
    $("imReport").textContent = t().fbPopup;
    $("infoModal").classList.toggle("sheet", !!sheet);          // an event with a place: a sheet at the bottom, the map and the pin stay in sight
    $("infoModal").hidden = false;
    const box = $("infoModal").querySelector(".modalbox");
    if (box) box.scrollTop = 0;
    body.scrollTop = 0;
    if (!sheet) {
      const f = [...$("infoModal").querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (f.length) f[0].focus({ preventScroll: true });
    }
  }
  let lastInfoFbObj = null;
  function closeInfo() { ++infoToken; reopenInfo = null; lastInfoFbObj = null; try { const u = new URL(location.href); if (/^st:/.test(u.searchParams.get("o") || "")) { u.searchParams.delete("o"); history.replaceState(null, "", u.pathname + u.search + u.hash); } } catch (e) {} const was = !$("infoModal").hidden; $("infoModal").hidden = true; if (evMarker) { evMarker.remove(); evMarker = null; } try { window.scrollTo(0, 0); } catch (e) {} if (was) { giveFocusBack(infoFocus, "#btnMore"); infoFocus = null; } }
  $("imClose").addEventListener("click", closeInfo);
  // The event sheet lets map gestures through. MapLibre distinguishes a click from a pan.
  map.on("click", (e) => {
    const modal = $("infoModal");
    if (modal.hidden || !modal.classList.contains("sheet") || e.originalEvent?.target !== map.getCanvas()) return;
    if (window.matchMedia("(max-width:640px)").matches) closeInfo();
  });
  // the window "About the project": how to use, notes, sources, literature, version, support (it used to be at the bottom of the panel City)
  let aboutFocus = null;
  function openAbout() {
    aboutFocus = document.activeElement;
    $("aboutModal").hidden = false;
    const box = $("aboutModal").querySelector(".modalbox"); if (box) box.scrollTop = 0;
    $("abClose").focus();
  }
  function closeAbout() { const was = !$("aboutModal").hidden; $("aboutModal").hidden = true; if (was) { giveFocusBack(aboutFocus, "#btnAboutSide", "#btnMore"); aboutFocus = null; } }
  $("btnAbout").addEventListener("click", openAbout);
  $("btnAboutSide").addEventListener("click", openAbout);
  $("abClose").addEventListener("click", closeAbout);
  $("aboutModal").addEventListener("click", (e) => { if (e.target === $("aboutModal")) closeAbout(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("aboutModal").hidden && $("infoModal").hidden && $("viewModal").hidden && $("fbModal").hidden && !document.querySelector(".modal:not([hidden]):not(#aboutModal)")) closeAbout(); });
  // ---- Wikipedia-style Encyclopedia / Guide (lazy-loaded guide_index.json + per-article guide/<slug>.json) ----
  let guideIndex = null, guideIndexP = null;
  const guideCache = new Map();
  let guideCur = null, guideHist = [], guideSec = "all", guideQ = "", guideFocus = null;
  const GUIDE_SEC_KEYS = { rites: "guideSecRites", life: "guideSecLife", society: "guideSecSociety", arch: "guideSecArch", epochs: "guideSecEpochs", legends: "guideSecLegends" };
  function loadGuideIndex() {
    if (guideIndex) return Promise.resolve(guideIndex);
    if (!guideIndexP) guideIndexP = getJSON("data/guide_index.json").then((d) => (guideIndex = d)).catch(() => { guideIndexP = null; return null; });
    return guideIndexP;
  }
  function loadGuideArticle(slug) {
    if (guideCache.has(slug)) return Promise.resolve(guideCache.get(slug));
    return getJSON(`data/guide/${encodeURIComponent(slug)}.json`).then((d) => { guideCache.set(slug, d); return d; }).catch(() => null);
  }
  function guideTitleOf(item) { return (item && item.t && (item.t[lang] || item.t.en || item.t.ru)) || (item && item.id) || ""; }
  function renderWikiText(el, rawText) {
    const re = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g;
    let last = 0, m;
    while ((m = re.exec(rawText || "")) !== null) {
      if (m.index > last) el.appendChild(document.createTextNode(rawText.slice(last, m.index)));
      const target = m[1].trim(), label = (m[2] || target).trim();
      const btn = document.createElement("button");
      btn.type = "button";
      if (target.startsWith("map:")) {
        const ref = target.slice(4).trim();
        btn.className = "wlink wlink-map";
        btn.textContent = "\uD83D\uDCCD\u00A0" + label;
        btn.addEventListener("click", () => { closeGuide(); openLinked(ref); });
      } else if (target.startsWith("year:")) {
        const yr = parseInt(target.slice(5).trim(), 10);
        btn.className = "wlink wlink-year";
        btn.textContent = "\u23F3\u00A0" + label;
        btn.addEventListener("click", () => { closeGuide(); if (yr >= MIN && yr <= MAX) { year = yr; update(); } });
      } else if (target.startsWith("arch:")) {
        const an = target.slice(5).trim().toLowerCase();
        btn.className = "wlink wlink-map";
        btn.textContent = "\uD83C\uDFDB\u00A0" + label;
        btn.addEventListener("click", () => {
          closeGuide();
          loadCrosslinks().then((cl) => {
            const ar = (cl && cl.architects || []).find((a) => Object.values(a.n || {}).some((v) => String(v).toLowerCase().includes(an)));
            if (ar) openArchitectModal(ar);
          });
        });
      } else {
        btn.className = "wlink";
        btn.textContent = label;
        btn.addEventListener("click", () => openGuide(target, true));
      }
      el.appendChild(btn);
      last = re.lastIndex;
    }
    if (last < (rawText || "").length) el.appendChild(document.createTextNode(rawText.slice(last)));
  }
  function renderGuideCrumbs() {
    const cr = $("gmCrumbs");
    cr.textContent = "";
    if (!guideCur || !guideHist.length) { cr.hidden = true; return; }
    cr.hidden = false;
    const trail = [...guideHist.slice(-4), guideCur];
    trail.forEach((sl, i) => {
      if (i) cr.appendChild(document.createTextNode(" › "));
      const it = guideIndex && guideIndex.items.find((x) => x.id === sl);
      const lbl = guideTitleOf(it) || sl;
      if (i < trail.length - 1) {
        const b = document.createElement("button"); b.type = "button"; b.textContent = lbl;
        b.addEventListener("click", () => { guideHist = guideHist.slice(0, guideHist.indexOf(sl)); openGuide(sl, false); });
        cr.appendChild(b);
      } else {
        const s = document.createElement("span"); s.textContent = lbl; cr.appendChild(s);
      }
    });
  }
  function renderGuideDirectory() {
    guideCur = null;
    $("gmTitle").textContent = t().guideTitle;
    $("gmBack").hidden = true;
    $("gmHome").hidden = true;
    $("gmShare").hidden = true;
    $("gmToolbar").hidden = false;
    $("gmCrumbs").hidden = true;
    $("gmSearch").placeholder = t().guideSearchPh;
    $("gmSearch").value = guideQ;
    const secsEl = $("gmSecs"); secsEl.textContent = "";
    for (const sk of ["all", ...(guideIndex.sections || [])]) {
      const b = document.createElement("button"); b.type = "button"; b.className = "gmsec" + (guideSec === sk ? " on" : "");
      b.textContent = sk === "all" ? t().guideAll : (t()[GUIDE_SEC_KEYS[sk]] || sk);
      b.addEventListener("click", () => { guideSec = sk; renderGuideDirectory(); });
      secsEl.appendChild(b);
    }
    const body = $("gmBody"); body.textContent = ""; body.scrollTop = 0;
    const q = guideQ.trim().toLowerCase();
    const filtered = (guideIndex.items || []).filter((it) => {
      if (guideSec !== "all" && it.sec !== guideSec) return false;
      if (!q) return true;
      const hay = [it.id, ...(Object.values(it.t || {})), ...(Object.values(it.lead || {})), ...((it.aliases && Object.values(it.aliases).flat()) || [])].join(" ").toLowerCase();
      return hay.includes(q);
    });
    if (!filtered.length) {
      const p = document.createElement("p"); p.className = "small"; p.textContent = t().guideEmpty; body.appendChild(p); return;
    }
    const secOrder = guideSec === "all" ? (guideIndex.sections || []) : [guideSec];
    for (const sk of secOrder) {
      const grp = filtered.filter((x) => x.sec === sk);
      if (!grp.length) continue;
      const h = document.createElement("div"); h.className = "gm-sec-h"; h.textContent = (t()[GUIDE_SEC_KEYS[sk]] || sk) + ` (${grp.length})`;
      body.appendChild(h);
      for (const it of grp) {
        const card = document.createElement("button"); card.type = "button"; card.className = "gm-card";
        const tt = document.createElement("div"); tt.className = "gm-card-t";
        tt.appendChild(document.createTextNode(guideTitleOf(it)));
        if (it.badge === "legend") {
          const bg = document.createElement("span"); bg.className = "gm-badge"; bg.textContent = t().guideLegendBadge; tt.appendChild(bg);
        }
        const ld = document.createElement("div"); ld.className = "gm-card-l";
        ld.textContent = ((it.lead && (it.lead[lang] || it.lead.en || it.lead.ru)) || "").replace(/\[\[[^\]|]+\|([^\]]+)\]\]/g, "$1").replace(/\[\[([^\]]+)\]\]/g, "$1");
        card.appendChild(tt); card.appendChild(ld);
        card.addEventListener("click", () => openGuide(it.id, true));
        body.appendChild(card);
      }
    }
  }
  async function renderGuideArticle(slug) {
    const art = await loadGuideArticle(slug);
    if (!art) { renderGuideDirectory(); return; }
    guideCur = slug;
    $("gmTitle").textContent = guideTitleOf(art);
    $("gmBack").hidden = !guideHist.length;
    $("gmHome").hidden = false;
    $("gmShare").hidden = false;
    $("gmToolbar").hidden = true;
    renderGuideCrumbs();
    const body = $("gmBody"); body.textContent = ""; body.scrollTop = 0;
    const wrap = document.createElement("article"); wrap.className = "gm-art";
    if (art.badge === "legend") {
      const bg = document.createElement("div"); bg.style.marginBottom = "6px";
      const sp = document.createElement("span"); sp.className = "gm-badge"; sp.textContent = t().guideLegendBadge;
      bg.appendChild(sp); wrap.appendChild(bg);
    }
    const leadEl = document.createElement("div"); leadEl.className = "gm-lead";
    renderWikiText(leadEl, (art.lead && (art.lead[lang] || art.lead.en || art.lead.ru)) || "");
    wrap.appendChild(leadEl);
    const secs = art.sections || [];
    if (secs.length > 1) {
      const toc = document.createElement("div"); toc.className = "gm-toc";
      const tt = document.createElement("div"); tt.className = "gm-toc-t"; tt.textContent = t().guideToc; toc.appendChild(tt);
      secs.forEach((sc, i) => {
        const a = document.createElement("a"); a.href = "#";
        a.textContent = `${i + 1}. ${(sc.h && (sc.h[lang] || sc.h.en || sc.h.ru)) || ""}`;
        a.addEventListener("click", (ev) => { ev.preventDefault(); const el = wrap.querySelector(`#gm-s-${i}`); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); });
        toc.appendChild(a);
      });
      wrap.appendChild(toc);
    }
    secs.forEach((sc, i) => {
      const h = document.createElement("h3"); h.id = `gm-s-${i}`;
      h.textContent = (sc.h && (sc.h[lang] || sc.h.en || sc.h.ru)) || "";
      wrap.appendChild(h);
      const txt = (sc.body && (sc.body[lang] || sc.body.en || sc.body.ru)) || "";
      for (const para of txt.split(/\n{2,}/)) {
        const p = document.createElement("p"); renderWikiText(p, para); wrap.appendChild(p);
      }
    });
    const relSlugs = [...new Set([...(art.see_also || [])])].filter((s) => s !== slug);
    const backSlugs = (art.backlinks || []).filter((s) => s !== slug && !relSlugs.includes(s));
    if (relSlugs.length || backSlugs.length || (art.map_refs && art.map_refs.length)) {
      const rel = document.createElement("div"); rel.className = "gm-rel";
      const addChips = (title, list, fn) => {
        if (!list.length) return;
        const h = document.createElement("div"); h.className = "gm-rel-h"; h.textContent = title; rel.appendChild(h);
        const row = document.createElement("div"); row.className = "xlink-list";
        for (const item of list) row.appendChild(fn(item));
        rel.appendChild(row);
      };
      addChips(t().guideSeeAlso, relSlugs, (sl) => {
        const it = guideIndex && guideIndex.items.find((x) => x.id === sl);
        const a = document.createElement("button"); a.type = "button"; a.className = "xlink-btn";
        a.textContent = guideTitleOf(it) || sl;
        a.addEventListener("click", () => openGuide(sl, true));
        return a;
      });
      addChips(t().guideBacklinks, backSlugs, (sl) => {
        const it = guideIndex && guideIndex.items.find((x) => x.id === sl);
        const a = document.createElement("button"); a.type = "button"; a.className = "xlink-btn";
        a.textContent = guideTitleOf(it) || sl;
        a.addEventListener("click", () => openGuide(sl, true));
        return a;
      });
      addChips(t().guideMapRefs, art.map_refs || [], (mr) => {
        const a = document.createElement("button"); a.type = "button"; a.className = "xlink-btn";
        a.textContent = "\uD83D\uDCCD " + mr;
        a.addEventListener("click", () => { closeGuide(); openLinked(mr); });
        return a;
      });
      wrap.appendChild(rel);
    }
    if (art.sources && art.sources.length) {
      const sbox = document.createElement("div"); sbox.className = "gm-srcs";
      const det = document.createElement("details"); det.open = true;
      const sum = document.createElement("summary"); sum.style.cursor = "pointer"; sum.style.fontWeight = "700"; sum.textContent = `${t().guideSources} (${art.sources.length})`;
      det.appendChild(sum);
      for (const sc of art.sources) {
        const row = document.createElement("div"); row.className = "gm-src-item";
        const head = document.createElement("div"); head.textContent = `${sc.doc}${sc.page ? `, ${lang === "ru" ? "с." : lang === "ka" ? "გვ." : "p."} ${sc.page}` : ""}`;
        row.appendChild(head);
        if (sc.aq) {
          const q = document.createElement("div"); q.className = "gm-src-q"; q.textContent = `«${sc.aq}»`; row.appendChild(q);
        }
        det.appendChild(row);
      }
      sbox.appendChild(det); wrap.appendChild(sbox);
    }
    body.appendChild(wrap);
  }
  async function openGuide(slug = null, pushHist = false) {
    if ($("guideModal").hidden) guideFocus = document.activeElement;
    if (pushHist && guideCur && guideCur !== slug) guideHist.push(guideCur);
    if (!slug) guideHist = [];
    $("guideModal").hidden = false;
    if ($("moreMenu")) $("moreMenu").hidden = true;
    const idx = await loadGuideIndex();
    if (!idx) { $("gmBody").textContent = "Failed to load encyclopedia."; return; }
    if (slug) {
      try { history.replaceState(null, "", location.pathname + location.search + "#guide=" + encodeURIComponent(slug)); } catch (e) {}
      await renderGuideArticle(slug);
    } else {
      try { if (location.hash.startsWith("#guide=")) history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
      renderGuideDirectory();
    }
  }
  function closeGuide() {
    const was = !$("guideModal").hidden;
    $("guideModal").hidden = true;
    try { if (location.hash.startsWith("#guide=")) history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
    try { window.scrollTo(0, 0); } catch (e) {}
    if (was) { giveFocusBack(guideFocus, "#btnGuide", "#btnMore"); guideFocus = null; }
  }
  if ($("btnGuide")) $("btnGuide").addEventListener("click", () => openGuide(null));
  if ($("btnGuideMenu")) $("btnGuideMenu").addEventListener("click", () => openGuide(null));
  if ($("gmClose")) $("gmClose").addEventListener("click", closeGuide);
  if ($("gmHome")) $("gmHome").addEventListener("click", () => openGuide(null, false));
  if ($("gmBack")) $("gmBack").addEventListener("click", () => { const prev = guideHist.pop(); openGuide(prev || null, false); });
  if ($("gmSearch")) $("gmSearch").addEventListener("input", (e) => { guideQ = e.target.value; renderGuideDirectory(); });
  if ($("gmShare")) $("gmShare").addEventListener("click", () => {
    if (!guideCur) return;
    const url = location.origin + location.pathname + "?lang=" + lang + "#guide=" + encodeURIComponent(guideCur);
    if (navigator.clipboard) navigator.clipboard.writeText(url).catch(() => {});
    $("gmShare").textContent = "\u2713"; setTimeout(() => { $("gmShare").textContent = "\uD83D\uDD17"; }, 1200);
  });
  if ($("guideModal")) {
    $("guideModal").addEventListener("click", (e) => { if (e.target === $("guideModal")) closeGuide(); });
    trapModalTab($("guideModal"));
  }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("guideModal") && !$("guideModal").hidden) closeGuide(); });
  $("imReport").addEventListener("click", () => { const obj = lastInfoFbObj || { id: "info", name: $("imTitle").textContent.slice(0, 80), reg: "-" }; closeInfo(); openFeedback(obj); });
  $("infoModal").addEventListener("click", (e) => { if (e.target === $("infoModal")) closeInfo(); });
  function trapModalTab(modal) {
    modal.addEventListener("keydown", (e) => {
      if (e.key !== "Tab" || modal.classList.contains("sheet")) return;
      const f = [...modal.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (!f.length) return;
      const k = f.indexOf(document.activeElement);
      e.preventDefault();
      f[(k + (e.shiftKey ? f.length - 1 : 1) + f.length) % f.length].focus();
    });
  }
  for (const id of ["infoModal", "viewModal", "fbModal", "aboutModal", "photoModal"]) trapModalTab($(id));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("infoModal").hidden) closeInfo(); });
  // Esc closes the open card of the map; an open window (the info, the picture viewer, the form, the search, the menu) takes the key first (the capture phase runs before their own handlers)
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !openPop) return;
    if (!$("infoModal").hidden || !$("viewModal").hidden || !$("fbModal").hidden || document.querySelector(".modal:not([hidden])") || !$("search").hidden || !$("moreMenu").hidden) return;
    openPop.remove();
  }, true);
  // the guided tour (site/tour.js, data/tour.json): two dedicated guides (Simple mode on entry, Expert mode on first switch)
  async function runTour(forceMode) {
    if ($("moreMenu") && !$("moreMenu").hidden) { $("moreMenu").hidden = true; $("btnMore").setAttribute("aria-expanded", "false"); }
    // on a phone the panel Info covers the map: close it before the tour starts
    if (window.matchMedia("(max-width:640px)").matches && $("side") && !$("side").hidden && window.TT_panels) window.TT_panels.set("info", false);
    if (!rulersData) await ensureRulers();
    try { (await import("./js/tour.js?v=8a5fd491")).startTour({ lang, mode: forceMode || uiMode, url: await verUrl("data/tour.json"), free: freeRect, panel: window.TT_panels }); } catch (e) { console.error("tour", e && e.message); }
  }
  $("btnTour").addEventListener("click", () => runTour());
  if ($("btnTourMenu")) $("btnTourMenu").addEventListener("click", () => runTour());
  // Auto-start the interactive tour on a clean first visit (Simple mode on entry; Expert mode on first switch to Expert).
  // ?welcome=1 opens the classic Welcome window; ?tour=simple|expert forces a specific tour.
  const hasReportParam = new URLSearchParams(location.search).has("report");
  function maybeWelcome() {
    const sp = new URLSearchParams(location.search), force = sp.get("welcome") === "1", tourParam = sp.get("tour");
    if (tourParam === "simple" || tourParam === "expert") { runTour(tourParam); return; }
    let never = false;
    try { never = localStorage.getItem("welcome") === "1"; } catch (e) {}
    if (!force && (sp.has("e2e") || sp.has("o") || sp.has("report") || hasReportParam || !$("fbModal").hidden || hadInitHash || never)) return;
    if (!force) {
      if (uiMode === "simple" && !uiGet("tour_simple")) { runTour("simple"); return; }
      if (uiMode === "expert" && !uiGet("tour_expert")) { runTour("expert"); return; }
      return;
    }
    try { sessionStorage.setItem("welcome", "1"); } catch (e) {}
    const L = t(), n = (x) => String(x).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
    const streets = stNames.filter((x) => x.iv.some((v) => v[2]) || (x.undated && x.undated.length)).length;
    const fill = (txt) => txt.replace("{objects}", n(monuments ? monuments.features.length : 0)).replace("{events}", n(histEvents.length)).replace("{streets}", n(streets));
    openInfo((body) => {
      infoLine(body, L.welIntro, "");
      for (const k of ["welI1", "welI2", "welI3"]) infoLine(body, "• " + fill(L[k]), "small");
      infoLine(body, L.welStart, "k");
      const scBox = document.createElement("div");
      scBox.className = "wel-sc";
      const addSc = (lbl, fn) => { const b = document.createElement("button"); b.type = "button"; b.className = "chip mini"; b.textContent = lbl; b.addEventListener("click", () => { closeInfo(); fn(); }); scBox.appendChild(b); };
      addSc(L.welSc1, () => { year = 1913; $("showPlan").checked = true; $("topoSel").value = "plan"; update(); map.jumpTo({ center: [44.805, 41.693], zoom: 15.5 }); $("showSwipe").checked = true; $("showSwipe").dispatchEvent(new Event("change")); });
      addSc(L.welSc2, () => { const st = stNames.find((x) => /Aghmashenebeli/i.test(x.now.en)); if (st) showStreetCard(st, true); });
      addSc(L.welSc3, () => openLinked("cat:reg:3564"));
      addSc(L.welSc4, () => { location.href = "mtskheta/?lang=" + lang; });
      body.appendChild(scBox);
      infoLine(body, L.welHonest, "small");
      infoLine(body, L.welReport, "small");
      const row = document.createElement("div");
      row.className = "row";
      row.style.cssText = "display:flex;flex-wrap:wrap;gap:8px";
      const tour = document.createElement("button"), ok = document.createElement("button"), no = document.createElement("button");
      tour.type = ok.type = no.type = "button";
      tour.className = "chip primary";
      ok.className = no.className = "chip";
      tour.textContent = L.tourBtn;
      ok.textContent = L.welOk;
      no.textContent = L.welNever;
      tour.addEventListener("click", () => { closeInfo(); runTour(); });
      ok.addEventListener("click", closeInfo);
      no.addEventListener("click", () => { try { localStorage.setItem("welcome", "1"); } catch (e) {} closeInfo(); });
      row.append(tour, ok, no);
      body.appendChild(row);
    }, false, L.welTitle);
  }
  function infoLine(body, text, cls) { const d = document.createElement("div"); d.className = cls || "small"; d.textContent = text; body.appendChild(d); return d; }
  // "photo hunt": the ring layer and the list of the nearest objects without a photo (only where the photo form is switched on with ?club=1)
  const photoOn = () => !!(window.TT_PHOTO && window.TT_PHOTO.enabled());
  function updateNoPhoto() {
    if (!map.getLayer("nophoto")) return;
    const on = photoOn() && $("showNoPhoto").checked;
    map.setLayoutProperty("nophoto", "visibility", on ? "visible" : "none");
    if (on) map.setFilter("nophoto", ["all", filterExpr(), ["!", ["has", "ph"]]]);
  }
  function updatePhotoUi() {
    const on = photoOn();
    $("rowNoPhoto").hidden = !on; $("rowNear").hidden = !on;
    if (on) { const S = window.TT_PHOTO.s(lang); $("noPhotoL").textContent = S.noPhotoL; $("btnNear").textContent = S.nearBtn; }
  }
  let lastPos = null, picker = null, pickerRestore = null;
  const restorePickerBoxes = () => {
    if (!pickerRestore) return;
    for (const [id, v] of pickerRestore) $(id).checked = v;
    pickerRestore = null;
    syncFilterUi();
    update();
  };
  window.TT_APP = {
    pickObject: (cb) => {
      picker = cb;
      if (cb) {
        const ids = ["showResid", "showPublic", "showDef", "showOtherB"];
        if (ids.every((id) => !$(id).checked)) {
          pickerRestore = ids.map((id) => [id, $(id).checked]);
          $("showResid").checked = true;
          $("showPublic").checked = true;
          syncFilterUi();
          update();
        }
      } else {
        restorePickerBoxes();
      }
    },
    info: (title, lines) => openInfo((body) => { $("imTitle").textContent = title; for (const l of lines) infoLine(body, l); }),
  };
  function showNearby(pos) {
    const S = window.TT_PHOTO.s(lang);
    reopenInfo = () => showNearby(pos);
    const k = Math.cos(pos.lat * Math.PI / 180), list = [];
    for (const f of monuments.features) {
      const p = f.properties;
      if (p.ph) continue;
      const [lng, lat] = f.geometry.coordinates;
      list.push({ p, lng, lat, d: Math.hypot((lng - pos.lng) * k * 111320, (lat - pos.lat) * 111320) });
    }
    list.sort((a, b) => a.d - b.d);
    openInfo((body) => {
      $("imTitle").textContent = S.nearTitle;
      infoLine(body, S.nearHint, "small");
      if (!list.length) { infoLine(body, S.nearNone); return; }
      for (const it of list.slice(0, 15)) {
        let nm = it.p.name || "", ad = it.p.address || "";
        try { if (window.GeoTr) { nm = window.GeoTr.nameInfo(it.p.name, lang, it.p.wp).text || nm; ad = window.GeoTr.address(it.p.address, lang) || ad; } } catch (e) {}
        const b = document.createElement("button");
        b.type = "button"; b.className = "chip"; b.style.cssText = "display:block;width:100%;text-align:left;margin:4px 0";
        b.textContent = (it.d < 1000 ? Math.round(it.d) + " m" : (it.d / 1000).toFixed(1) + " km") + " \u00B7 " + nm + (ad ? " \u00B7 " + ad : "");
        b.addEventListener("click", () => { closeInfo(); map.flyTo({ center: [it.lng, it.lat], zoom: 17, duration: 1000 }); popup(it.p, { lng: it.lng, lat: it.lat }); });
        body.appendChild(b);
      }
    });
  }
  // "Where am I" and "what is near me" (phone, also in the installed PWA): the blue dot of the browser position and a list of the nearest objects and events.
  // The position stays in the browser: nothing is sent anywhere. The list is built from the data that are already on the page.
  let lastGeo = null;
  const geoCtl = new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true, timeout: 15000 }, trackUserLocation: true, showUserHeading: true, showAccuracyCircle: true });
  map.addControl(geoCtl, "top-right");
  geoCtl.on("geolocate", (e) => { lastGeo = { lat: e.coords.latitude, lng: e.coords.longitude, acc: e.coords.accuracy, t: Date.now() }; });
  let nearBtn = null;
  map.addControl({
    onAdd() {
      const box = document.createElement("div"); box.className = "maplibregl-ctrl maplibregl-ctrl-group";
      nearBtn = document.createElement("button"); nearBtn.type = "button"; nearBtn.id = "nearBtn"; nearBtn.className = "nearctl"; nearBtn.appendChild(mkIco("walk"));
      nearBtn.addEventListener("click", askNear); box.appendChild(nearBtn); updateLocTitles(); return box;
    },
    onRemove() {},
  }, "top-right");
  function updateLocTitles() {
    const g = document.querySelector(".maplibregl-ctrl-geolocate");
    if (g) { g.title = t().lcTitle; g.setAttribute("aria-label", t().lcTitle); }
    if (nearBtn) { nearBtn.title = t().nrBtnT; nearBtn.setAttribute("aria-label", t().nrBtnT); }
  }
  updateLocTitles();
  function askNear() {
    if (lastGeo && Date.now() - lastGeo.t < 30000) { showNear(lastGeo); return; }
    const denied = () => openInfo((body) => { $("imTitle").textContent = t().nrTitle; infoLine(body, t().nrDenied); });
    if (!navigator.geolocation) { denied(); return; }
    navigator.geolocation.getCurrentPosition((g) => { lastGeo = { lat: g.coords.latitude, lng: g.coords.longitude, acc: g.coords.accuracy, t: Date.now() }; showNear(lastGeo); }, denied, { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 });
  }
  function showNear(pos) {
    const L = t(), k = Math.cos(pos.lat * Math.PI / 180), list = [];
    reopenInfo = () => showNear(pos);
    const fns = activeFns();
    const dist = (lng, lat) => { const dx = (lng - pos.lng) * k * 111320, dy = (lat - pos.lat) * 111320; return { d: Math.hypot(dx, dy), br: (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360 }; };
    for (const f of (monuments ? monuments.features : [])) {
      const p = f.properties;
      if (!regVisible(p, fns)) continue;
      const [lng, lat] = f.geometry.coordinates;
      list.push({ p, lng, lat, ...dist(lng, lat) });
    }
    for (const ev of histEvents) if (ev.place) list.push({ ev, lng: ev.place.lng, lat: ev.place.lat, ...dist(ev.place.lng, ev.place.lat) });
    list.sort((a, b) => a.d - b.d);
    const ARROWS = ["\u2191", "\u2197", "\u2192", "\u2198", "\u2193", "\u2199", "\u2190", "\u2196"];
    const fmt = (d) => d < 1000 ? Math.round(d / 10) * 10 + " " + L.unitM : (d / 1000).toFixed(1) + " " + L.unitKm;
    openInfo((body) => {
      $("imTitle").textContent = L.nrTitle;
      infoLine(body, L.nrHint + (pos.acc ? " (" + L.nrAcc + " " + Math.round(pos.acc) + " " + L.unitM + ")" : ""), "small");
      if (!list.length) { infoLine(body, L.nrNone); return; }
      if (list[0].d > 30000) infoLine(body, L.nrFar);
      for (const it of list.slice(0, 15)) {
        const b = document.createElement("button");
        b.type = "button"; b.className = "chip"; b.style.cssText = "display:block;width:100%;text-align:left;margin:4px 0";
        const head = ARROWS[Math.round(it.br / 45) % 8] + " " + fmt(it.d) + " \u00B7 ";
        if (it.ev) {
          const nm = it.ev.place[lang] || it.ev.place.en;
          b.textContent = head + "\uD83D\uDCC5 " + it.ev.date + " \u00B7 " + nm;
          b.addEventListener("click", () => { year = it.ev.year; update(); showHistEvent(it.ev); });
        } else {
          let nm = it.p.name || "", ad = it.p.address || "";
          try { if (window.GeoTr) { nm = window.GeoTr.nameInfo(it.p.name, lang, it.p.wp).text || nm; ad = window.GeoTr.address(it.p.address, lang) || ad; } } catch (e) {}
          b.textContent = head + nm + (ad ? " \u00B7 " + ad : "");
          b.addEventListener("click", () => { closeInfo(); map.flyTo({ center: [it.lng, it.lat], zoom: 17, duration: 1000 }); popup(it.p, { lng: it.lng, lat: it.lat }); });
        }
        body.appendChild(b);
      }
    });
  }
  $("btnNear").addEventListener("click", () => {
    const S = window.TT_PHOTO.s(lang);
    if (!navigator.geolocation) { openInfo((body) => { $("imTitle").textContent = S.nearTitle; infoLine(body, S.nearDenied); }); return; }
    navigator.geolocation.getCurrentPosition((g) => { lastPos = { lat: g.coords.latitude, lng: g.coords.longitude }; showNearby(lastPos); },
      () => openInfo((body) => { $("imTitle").textContent = S.nearTitle; infoLine(body, S.nearDenied); }), { enableHighAccuracy: true, timeout: 15000 });
  });
  // the link "send a photo of this object" (photo.js): only in a browser where the form was switched on with ?club=1
  function addPhotoLink(el, obj, need) {
    if (!window.TT_PHOTO || !window.TT_PHOTO.enabled()) return;
    if (need) { const n = document.createElement("div"); n.className = "small"; n.style.cssText = "margin-top:8px;color:#f76707"; n.textContent = window.TT_PHOTO.s(lang).need; el.appendChild(n); }
    const h = el.querySelector("h3"), d = document.createElement("div"), a = document.createElement("a");
    d.className = "actions"; a.href = "#"; a.className = "fb"; a.textContent = window.TT_PHOTO.text(lang);
    a.addEventListener("click", (ev) => {
      ev.preventDefault();
      let lat = NaN, lon = NaN;
      if (obj.startsWith("mon:") && monuments) { const f = monuments.features.find((x) => String(x.properties.id) === obj.slice(4)); if (f) { lon = f.geometry.coordinates[0]; lat = f.geometry.coordinates[1]; } }
      window.TT_PHOTO.open({ obj, name: h ? h.textContent : obj, lang, lat, lon });
    });
    d.appendChild(a); el.appendChild(d);
  }
  const fbRef = (kind, id, el) => ({ id: kind + ":" + (id == null ? "-" : id), name: ((el.querySelector("h3") || {}).textContent || "").slice(0, 80), reg: "-", link: OBJ_PREFIX[kind] && id != null ? OBJ_PREFIX[kind] + ":" + id : "" });
  const OBJ_PREFIX = { REL: "rl", SCI: "sc", EDU: "ed", MUS: "mu", MT: "mt" };
  function objLink(id) { const u = new URL(location.href); u.searchParams.set("o", id); return u.toString(); }
  async function shareObject(id, a) {                                         // a phone: the share window; elsewhere: the clipboard
    const url = objLink(id);
    try {
      if (navigator.share && window.matchMedia("(max-width:900px)").matches) await navigator.share({ url });
      else { await navigator.clipboard.writeText(url); a.textContent = "\u2713"; setTimeout(() => { a.textContent = "\uD83D\uDD17"; }, 1600); }
    } catch (e) { if (e && e.name !== "AbortError") window.prompt(t().linkTitle, url); }
  }
  let crosslinks = null, crosslinksLoading = null;
  function loadCrosslinks() {
    if (crosslinks) return Promise.resolve(crosslinks);
    if (!crosslinksLoading) crosslinksLoading = getJSON("data/crosslinks.json").then((d) => { crosslinks = d; return d; }).catch(() => null);
    return crosslinksLoading;
  }
  function showArchOnMap(arch) {
    const pts = (arch.works || []).filter((w) => w.lon && w.lat);
    if (!pts.length) return;
    const fc = { type: "FeatureCollection", features: pts.map((w) => ({ type: "Feature", geometry: { type: "Point", coordinates: [w.lon, w.lat] }, properties: { n: w.n[lang] || w.n.en, t: w.t } })) };
    if (map.getSource("arch-hl")) map.getSource("arch-hl").setData(fc);
    else {
      map.addSource("arch-hl", { type: "geojson", data: fc });
      map.addLayer({ id: "arch-hl-pt", type: "circle", source: "arch-hl", paint: { "circle-radius": 8, "circle-color": "#d9480f", "circle-stroke-color": "#fff", "circle-stroke-width": 2 } });
      map.on("click", "arch-hl-pt", (e) => { const f = e.features && e.features[0]; if (f && f.properties && f.properties.t) openLinked(f.properties.t); });
    }
    const b = new maplibregl.LngLatBounds();
    pts.forEach((w) => b.extend([w.lon, w.lat]));
    map.fitBounds(b, { padding: 60, maxZoom: 16, duration: 700 });
  }
  function openArchitectModal(arch) {
    openInfo((body) => {
      const top = document.createElement("div");
      const btn = document.createElement("button");
      btn.type = "button"; btn.className = "chip mini"; btn.textContent = "\uD83D\uDCCD " + (t().archShowAll || "Show on map");
      btn.addEventListener("click", () => { closeInfo(); showArchOnMap(arch); });
      top.appendChild(btn);
      body.appendChild(top);
      for (const w of arch.works || []) {
        const row = document.createElement("div"); row.className = "small"; row.style.marginTop = "6px";
        const a = document.createElement("a"); a.href = "#"; a.textContent = (w.n[lang] || w.n.en) + (w.y ? " (" + w.y + ")" : "");
        a.addEventListener("click", (ev) => { ev.preventDefault(); closeInfo(); openLinked(w.t); });
        row.appendChild(a);
        body.appendChild(row);
      }
    }, false, (t().archLabel || "Architect") + ": " + (arch.n[lang] || arch.n.en));
  }
  const CL_TO_APP = { rel: "rl", sci: "sc", edu: "ed", mus: "mu", ru: "u" };
  const APP_TO_CL = { rl: "rel", sc: "sci", ed: "edu", mu: "mus", u: "ru" };
  const normObjLink = (o, mp) => String(o || "").replace(/^([^:]+):/, (_, p) => (mp[p] || p) + ":");
  function appendCrosslinks(container, objLink) {
    if (!objLink) return;
    const fullObj = objLink.includes(":") ? objLink : "o:" + objLink;
    const clKey = normObjLink(fullObj, APP_TO_CL);
    Promise.all([loadCrosslinks(), loadGuideIndex()]).then(([cl, gi]) => {
      if (!container.isConnected) return;
      const pids = (cl && cl.byObj && (cl.byObj[objLink] || cl.byObj[fullObj] || cl.byObj[clKey])) || [];
      const archs = (cl && cl.architects || []).filter((a) => (a.works || []).some((w) => normObjLink(w.t, CL_TO_APP) === fullObj));
      const gSlugs = (gi && gi.map_to_guide && (gi.map_to_guide[objLink] || gi.map_to_guide[fullObj] || gi.map_to_guide[clKey])) || [];
      if (!pids.length && !archs.length && !gSlugs.length) return;
      const box = document.createElement("div"); box.className = "xlink-box";
      if (gSlugs.length) {
        const gt = document.createElement("div"); gt.className = "xlink-title"; gt.textContent = "\uD83D\uDCD6 " + (t().guideInCard || "In Encyclopedia");
        box.appendChild(gt);
        const glist = document.createElement("div"); glist.className = "xlink-list"; glist.style.marginBottom = (pids.length || archs.length) ? "6px" : "0";
        for (const sl of gSlugs) {
          const it = gi.items.find((x) => x.id === sl);
          const a = document.createElement("a"); a.href = "#guide=" + encodeURIComponent(sl); a.className = "xlink-btn";
          a.textContent = guideTitleOf(it) || sl;
          a.addEventListener("click", (ev) => { ev.preventDefault(); openGuide(sl, false); });
          glist.appendChild(a);
        }
        box.appendChild(glist);
      }
      if (pids.length) {
        const ttl = document.createElement("div"); ttl.className = "xlink-title"; ttl.textContent = t().linkedOnMap || "Linked on the map";
        box.appendChild(ttl);
        for (const pi of pids.slice(0, 3)) {
          const pr = cl.persons[pi]; if (!pr) continue;
          const pSub = document.createElement("div"); pSub.className = "small"; pSub.style.fontWeight = "600"; pSub.textContent = pr.n[lang] || pr.n.en;
          box.appendChild(pSub);
          const list = document.createElement("div"); list.className = "xlink-list";
          for (const rf of (pr.refs || []).filter((r) => normObjLink(r.t, CL_TO_APP) !== fullObj).slice(0, 6)) {
            const a = document.createElement("a"); a.href = "#"; a.className = "xlink-btn";
            a.textContent = (rf.n[lang] || rf.n.en) + (rf.y ? " · " + rf.y : "");
            a.addEventListener("click", (ev) => { ev.preventDefault(); closeInfo(); openLinked(rf.t); });
            list.appendChild(a);
          }
          box.appendChild(list);
        }
      }
      if (archs.length) {
        const list = document.createElement("div"); list.className = "xlink-list"; list.style.marginTop = "4px";
        for (const ar of archs) {
          const a = document.createElement("a"); a.href = "#"; a.className = "xlink-btn";
          a.textContent = "\uD83C\uDFDB " + (t().archLabel || "Architect") + ": " + (ar.n[lang] || ar.n.en) + " (" + ar.works.length + ")";
          a.addEventListener("click", (ev) => { ev.preventDefault(); openArchitectModal(ar); });
          list.appendChild(a);
        }
        box.appendChild(list);
      }
      container.appendChild(box);
    });
  }

  function actions(el, openDetails, fbObj) {
    const box = document.createElement("div");
    box.className = "actions";
    const a1 = document.createElement("a");
    a1.href = "#"; a1.className = "fb"; a1.textContent = t().infoBtn;
    a1.addEventListener("click", (ev) => {
      ev.preventDefault();
      const rp = reopenPopup;
      const curFb = fbObj;
      openDetails();
      lastInfoFbObj = curFb || null;
      reopenInfo = rp ? async () => { if (openPop) openPop.remove(); await rp(); const b = document.querySelector(".maplibregl-popup .actions a.fb"); if (b) b.click(); } : null;
    });
    const a2 = document.createElement("a");
    a2.href = "#"; a2.className = "fb"; a2.textContent = t().fbPopup;
    a2.addEventListener("click", (ev) => { ev.preventDefault(); openFeedback(fbObj); });
    if (openDetails) box.appendChild(a1);                          // a card without details has the report link only
    box.appendChild(a2);
    if (fbObj && fbObj.link) {                                                  // the link to THIS object (not to the year and the view of the map)
      const a3 = document.createElement("a");
      a3.href = "#"; a3.className = "fb"; a3.textContent = "\uD83D\uDD17"; a3.title = t().linkObjTitle || t().linkTitle; a3.setAttribute("aria-label", a3.title); a3.id = "objShare";
      a3.addEventListener("click", (ev) => { ev.preventDefault(); shareObject(fbObj.link, a3); });
      box.appendChild(a3);
      el.dataset.obj = fbObj.link;                                              // showPopup puts it into the address bar while the card is open
      appendCrosslinks(el, fbObj.link);
    }
    el.appendChild(box);
  }

  const { openPhotoBox, zoomable } = initPhotoBox({ $, t, attachSwipe, bigSrc });

  async function addPhotos(el, p) {
    if (!p.ph) return;
    const box = document.createElement("div");
    box.className = "photos";
    el.appendChild(box);
    try {
      await ensurePhotoInfo();
    } catch (e) { return; }
    const titles = String(p.ph).split("|").filter((x) => photoInfo[x] && photoInfo[x].thumb).slice(0, MAX_PHOTOS);
    if (!titles.length) return;
    if (titles.length > 3) box.classList.add("n4");                              // one large and three small: the small ones in a row of three
    titles.forEach((ti, i) => {
      const f = photoInfo[ti];
      const fig = document.createElement("figure");
      fig.className = i === 0 ? "ph main" : "ph small";
      const a = document.createElement("a");
      a.href = f.page; a.target = "_blank"; a.rel = "noopener";
      const img = document.createElement("img");
      img.src = f.thumb; img.loading = "lazy"; img.alt = p.name || "";
      if (f.w && f.h) { img.width = f.w; img.height = f.h; }                    // the size from the data: the card does not jump when the picture arrives (CLS)
      a.appendChild(img);
      fig.appendChild(a);
      a.title = [f.author || "", f.license || ""].filter(Boolean).join(" · ");
      zoomable(a, titles.map((x) => photoInfo[x]), i, p.name || "");
      box.appendChild(fig);
    });
  }
  // the line under the photographs of a card: author, licence and the page of the file on Commons
  async function fillPhotoCredits(box, p) {
    try { await ensurePhotoInfo(); } catch (e) { return; }
    const titles = String(p.ph).split("|").filter((x) => photoInfo[x] && photoInfo[x].thumb).slice(0, MAX_PHOTOS);
    if (!titles.length) return;
    box.appendChild(document.createTextNode(t().infoPhotos + ": "));
    titles.forEach((ti, i) => {
      const f = photoInfo[ti];
      if (i) box.appendChild(document.createTextNode("; "));
      box.appendChild(document.createTextNode([f.author || "?", f.license || ""].filter(Boolean).join(" · ") + " · "));
      const a = document.createElement("a");
      a.href = f.page; a.target = "_blank"; a.rel = "noopener"; a.textContent = photoSrc(f);
      box.appendChild(a);
    });
  }
  // photographs of Wikimedia Commons (data/photos.json) under the title of a card of a layer (religious buildings, science and culture, education), with the author and the licence
  function cardPhotos(el, c) {
    if (!c.ph) return;
    const pp = { ph: c.ph, name: c.name[lang] || c.name.en };
    addPhotos(el, pp);
    const cr = document.createElement("div");
    cr.className = "small phcred";
    el.appendChild(cr);
    fillPhotoCredits(cr, pp);
  }
  async function photoCredits(body, p) {
    if (!p.ph) return;
    const tok = infoToken;
    try { await ensurePhotoInfo(); } catch (e) { return; }
    if (tok !== infoToken || $("infoModal").hidden) return;
    const titles = String(p.ph).split("|").filter((x) => photoInfo[x] && photoInfo[x].thumb).slice(0, MAX_PHOTOS);
    if (!titles.length) return;
    const h = document.createElement("h4");
    h.textContent = t().infoPhotos;
    body.appendChild(h);
    titles.forEach((ti) => {
      const f = photoInfo[ti];
      const d = document.createElement("div");
      d.className = "small";
      d.appendChild(document.createTextNode([f.author || "?", f.license || ""].filter(Boolean).join(" · ") + " · "));
      const a = document.createElement("a");
      a.href = f.page; a.target = "_blank"; a.rel = "noopener"; a.textContent = photoSrc(f, true);
      d.appendChild(a);
      body.appendChild(d);
    });
    infoLine(body, t().photo);
  }

  // Wikipedia link in the interface language; if there is no article in it: English, then Georgian, Russian only as the last resort
  function wikiLink(p) {
    if (!p.wp) return null;
    const links = {};
    String(p.wp).split("|").forEach((x) => { const i = x.indexOf(":"); if (i > 0) links[x.slice(0, i)] = x.slice(i + 1); });
    const l = [lang, "en", "ka", "ru"].find((c) => links[c]);
    if (!l) return null;
    const a = document.createElement("a");
    a.href = "https://" + l + ".wikipedia.org/wiki/" + encodeURIComponent(links[l].replace(/ /g, "_"));
    a.target = "_blank"; a.rel = "noopener";
    a.textContent = t().wiki + " (" + l + ")";
    return a;
  }

  function addWiki(el, p) {
    const a = wikiLink(p);
    if (!a) return;
    const d = document.createElement("div");
    d.appendChild(a);
    el.appendChild(d);
  }

  function settlePopup(p, lngLat) {
    reopenPopup = () => settlePopup(p, lngLat);
    const L = t();
    const { el, addBlock } = createCard({ category: L.showSettle, catColor: CAT_COLOR.hq, title: p["name_" + lang] || p.name_en });
    const j = p.joined === null || p.joined === undefined || p.joined === "null" ? null : Number(p.joined);
    addBlock(j ? L.settleJoined(j, p.from && p.from !== "null" ? (L.settleFrom[p.from] || p.from) : "") : L.settleUnknown, "card-body");
    addBlock(L.settleNow(year, j ? j <= year : null), "small");
    if (p.note && p.note !== "null") addBlock(p.note, "k small");
    addBlock(L.settleGeom[p.geom] || "", "k small");
    if (p.conflict === true || p.conflict === "true") addBlock(L.settleConflict, "k small");
    addBlock(L.settleSrc, "src");
    actions(el, null, fbRef("SET", p.id ?? p.name, el));
    showPopup(CARD_WIDTH, lngLat, el);
  }

  let lostFeats = [];
  // state of a lost building in the selected year: early (before construction is certain), stand, unc (loss date imprecise), gone
  function lostState(p) {
    const n = (v) => (v === null || v === undefined || v === "null" ? null : Number(v));
    const b0 = n(p.b0), b1 = n(p.b1) ?? b0, l0 = n(p.l0), l1 = n(p.l1) ?? l0;
    if (b0 !== null && year < b0) return null;                       // certainly not built yet: not shown
    if (l1 !== null && year >= l1) return "gone";
    if (l0 !== null && year >= l0) return "unc";
    if (b1 !== null && year < b1) return "early";
    return "stand";
  }
  function updateLost() {
    if (!map.getLayer("lost-dot")) return;
    const on = layerOn("showLost"), ghost = layerOn("showGhost") || (uiMode !== "expert" && simpleLost);
    map.setLayoutProperty("lost-dot", "visibility", on ? "visible" : "none");
    if (!on) return;
    const feats = lostFeats;
    const ids = { stand: [], unc: [], early: [], gone: [] };
    feats.forEach((f, i) => { const s = lostState(f.properties); if (s) ids[s].push(i); });
    const idx = (a) => ["literal", a];
    map.setFilter("lost-dot", ["any", ["in", ["get", "_idx"], idx(ids.stand)], ["in", ["get", "_idx"], idx(ids.unc)], ["in", ["get", "_idx"], idx(ids.early)], ...(ghost ? [["in", ["get", "_idx"], idx(ids.gone)]] : [])]);
    map.setLayoutProperty("lost-dot", "icon-image", ["case", ["in", ["get", "_idx"], idx(ids.gone)], "lost-gone", "lost-stand"]);
    map.setPaintProperty("lost-dot", "icon-opacity", ["case", ["in", ["get", "_idx"], idx(ids.stand)], 1, ["in", ["get", "_idx"], idx(ids.gone)], 0.4, 0.7]);
  }

  function lostPopup(p, lngLat) {
    reopenPopup = () => lostPopup(p, lngLat);
    const L = t();
    const rng = (a, b) => (a === null || a === undefined || a === "null" ? "?" : (b === null || b === undefined || b === "null" || b === a ? String(a) : a + "–" + b));
    const { el, addRow, addBlock } = createCard({
      category: (L.lostKinds[p.kind] || p.kind) + " · " + (L.lostWhy[p.why] || p.why),
      catColor: CAT_COLOR.lost,
      title: p["name_" + lang] || p.name_ru || p.name_en || "—",
    });
    addRow(L.lostBuilt, rng(p.b0, p.b1));
    addRow(L.lostLost, rng(p.l0, p.l1));
    if (p.repl && p.repl !== "null") addRow(L.lostRepl, p["repl_" + lang] || p.repl);
    const st = lostState(p);
    if (st) addBlock(year + ": " + L.lostState[st], "k small");
    const note = p["note_" + lang] || p.note_ru || p.note_en;
    if (note && note !== "null") addBlock(note, "card-body small");
    let srcs = [];
    if (Array.isArray(p.src)) srcs = p.src;
    else { try { srcs = JSON.parse(p.src || "[]"); } catch (e) {} }
    addWiki(el, p);
    if (p.ph && p.ph !== "null") cardPhotos(el, { ph: p.ph, name: { [lang]: p["name_" + lang] || p.name_ru || p.name_en || "" } });
    actions(el, () => openInfo((body) => {
      infoLine(body, L.lostAcc(p.acc, p.pos));
      infoLine(body, p.chk === true || p.chk === "true" ? L.lostChk : L.lostNoChk);
      infoLine(body, L.lostSrc);
      const wl = wikiLink(p);
      if (wl || srcs.length) {
        const d = infoLine(body, L.lostSources + ": ");
        if (wl) d.appendChild(wl);
        srcs.slice(0, 4).forEach((u, i) => { const a = document.createElement("a"); a.href = u; a.target = "_blank"; a.rel = "noopener"; a.textContent = (i || wl ? ", " : "") + decodeURIComponent(u.split("/")[2].replace("www.", "")); d.appendChild(a); });
      }
    }), { id: p._lid != null ? "LOST:" + p._lid : "lost", name: p["name_" + lang] || p.name_ru || p.name_en, reg: "-", link: p._lid != null ? "ls:" + p._lid : "" });
    showPopup(CARD_WIDTH, lngLat, el);
  }

  function updateWater() {
    if (!map.getLayer("res-cover")) return;
    const on = $("showWater").checked;
    const early = year < 1951, mid = year >= 1951 && year < 1953, late = year >= 1953;
    const vis = (id, v) => map.setLayoutProperty(id, "visibility", on && v ? "visible" : "none");
    vis("res-cover", early || mid);                      // the area of the future sea: land-coloured before filling
    vis("res-line", late || mid);
    vis("lake54-fill", early || mid);                    // the old salt lakes
    map.setPaintProperty("res-cover", "fill-opacity", mid ? 0.4 : 0.95);
    map.setPaintProperty("lake54-fill", "fill-opacity", mid ? 0.4 : 0.85);
  }

  function waterPopup(p, lngLat) {
    reopenPopup = () => waterPopup(p, lngLat);
    const L = t();
    const isRes = p.t === "res";
    const { el, addBlock } = createCard({ category: L.showWater, catColor: CAT_COLOR.transport, title: isRes ? L.waterRes : L.waterLake });
    addBlock(isRes ? L.waterTxtRes(year) : L.waterTxtLake(year), "card-body");
    addBlock(L.waterSrc, "src");
    actions(el, null, fbRef("WATER", p.id ?? (isRes ? "res" : "lake"), el));
    showPopup(CARD_WIDTH, lngLat, el);
  }

  let views = [];
  let viewsSig = "";
  let shownViews = [];                           // the photos offered now (the arrows of the viewer go through them)
  let curView = null;
  const viewTiles = new Map();
  const VIEW_WINDOW = 150;                       // a view is offered for 150 years after its date

  // the tiles of the grid are 130-180 px wide: they load a small copy (site/data/views/thumb/, made by tools/make_view_thumbs.py); the viewer loads the whole picture.
  // Three pictures from Wikimedia have a checked thumbnail address (500 px); the others keep their address.
  const VIEW_THUMB_OK = new Set(["viceroy_palace_1865", "kennan_tiflis_1870s", "ermakov_nevsky"]);
  function viewThumb(v) {
    const u = v.image;
    if (!/^https?:/.test(u)) return u.replace(/^data\/views\/([^/]+?)\.\w+$/, "data/views/thumb/$1.webp");
    if (!VIEW_THUMB_OK.has(v.id)) return u;
    const t = u.replace(/\?.*$/, "");
    let m = t.match(/^(https:\/\/thumb\.wikimedia\.org\/wikipedia\/commons\/thumb\/.+)\/\d+px-([^/]+)$/);
    if (m) return m[1] + "/500px-" + m[2];
    m = t.match(/^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/(\w\/\w\w)\/([^/]+)$/);
    return m ? "https://upload.wikimedia.org/wikipedia/commons/thumb/" + m[1] + "/" + m[2] + "/500px-" + m[2] : u;
  }

  function updateViews() {
    const box = $("vgrid");
    if (!box || $("views").hidden) return;                       // tiles (and their images) are built only while the panel is open
    const all = $("viewsAll").checked;
    const list = all ? views : views.filter((v) => year >= (v.from !== undefined ? v.from : v.year) && year < v.year + (v.window || VIEW_WINDOW));   // "from": the start of the five-year period of the later photographs
    shownViews = list;
    const sig = lang + "|" + (list.length ? list.map((v) => v.id).join(",") : "-");
    if (sig === viewsSig && box.childNodes.length) return;       // the same set of tiles: leave the DOM alone, so the pictures do not flicker while the slider moves
    viewsSig = sig;
    if (!list.length) {
      const m = document.createElement("div");
      m.className = "vnone";
      m.textContent = t().viewsNone;
      box.replaceChildren(m);
      return;
    }
    const tiles = [];
    for (const v of list) {
      let tile = viewTiles.get(v.id);                              // a tile (with its loaded image) is built once and then reused
      if (!tile) {
        const b = document.createElement("button");
        b.type = "button";
        const im = document.createElement("img");
        im.src = viewThumb(v); im.loading = "lazy"; im.alt = "";
        const cap = document.createElement("span");
        cap.className = "vcap";
        const yr = document.createElement("span");
        yr.className = "vyear";
        yr.textContent = v.year + " · ";
        const txt = document.createTextNode("");
        cap.appendChild(yr); cap.appendChild(txt);
        b.appendChild(im); b.appendChild(cap);
        b.addEventListener("click", () => openView(v));
        tile = { b, txt };
        viewTiles.set(v.id, tile);
      }
      tile.txt.nodeValue = v.title[lang] || v.title.en;
      tiles.push(tile.b);
    }
    box.replaceChildren(...tiles);
  }
  $("viewsAll").addEventListener("change", updateViews);

  function openView(v) {
    const L = t();
    if ($("viewModal").hidden) viewFocus = document.activeElement;
    curView = v;
    const idx = shownViews.indexOf(v), many = idx >= 0 && shownViews.length > 1;
    $("vmPrev").hidden = $("vmNext").hidden = !many;
    $("vmPrev").setAttribute("aria-label", L.viewPrev); $("vmPrev").title = L.viewPrev;
    $("vmNext").setAttribute("aria-label", L.viewNext); $("vmNext").title = L.viewNext;
    $("vmCount").textContent = many ? (idx + 1) + " / " + shownViews.length : "";
    $("vmTitle").textContent = v.title[lang] || v.title.en;
    const img = $("vmImg");
    img.src = v.image;
    img.alt = v.title[lang] || v.title.en;
    $("vmAuthor").textContent = v.author ? (v.author[lang] || v.author.en || "") : "";
    $("vmNote").textContent = v.note ? (v.note[lang] || v.note.en || "") : "";      // a view without a note or an author must still open
    const src = $("vmSrc");
    const lic = (v.license && typeof v.license === "object") ? (v.license[lang] || v.license.en || "") : (v.license || "");      // a view without a licence must not stop the opening: the old caption of the previous photo would stay
    src.textContent = (lic ? L.viewLicense + ": " + lic : "") + (lic && v.page ? " · " : "") + (v.page ? L.viewSource + ": " : "");
    if (v.page) {
      const a = document.createElement("a");
      a.href = v.page; a.target = "_blank"; a.rel = "noopener"; a.textContent = v.page_label ? (v.page_label[lang] || v.page_label.en) : "Wikimedia Commons";
      src.appendChild(a);
    } else src.textContent = lic ? L.viewLicense + ": " + lic : "";
    $("vmReport").textContent = L.fbPopup;
    $("viewModal").hidden = false;
    $("vmClose").focus();
  }
  function closeView() { const was = !$("viewModal").hidden; $("viewModal").hidden = true; if (was) { giveFocusBack(viewFocus, "#vgrid button", "#btnViews"); viewFocus = null; } }
  $("vmReport").addEventListener("click", () => { const v = curView; closeView(); openFeedback({ id: "view:" + ((v && (v.id || v.image)) || "-"), name: ((v && v.title && (v.title[lang] || v.title.en)) || "").slice(0, 80), reg: "-" }); });
  $("vmClose").addEventListener("click", closeView);
  $("viewModal").addEventListener("click", (e) => { if (e.target === $("viewModal")) closeView(); });
  function stepView(d) {
    const n = shownViews.length, i = shownViews.indexOf(curView);
    if (n < 2 || i < 0) return;
    openView(shownViews[(i + d + n) % n]);
  }
  $("vmPrev").addEventListener("click", () => stepView(-1));
  $("vmNext").addEventListener("click", () => stepView(1));
  document.addEventListener("keydown", (e) => {
    if ($("viewModal").hidden) return;
    if (e.key === "Escape") closeView();
    else if (e.key === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); stepView(-1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); stepView(1); }
  }, true);
  // a horizontal swipe turns the picture on a touch screen or with a pen (not with a mouse: dragging must not flip it).
  // The listener sits on the whole frame, so a swipe may start on the arrows too; a mostly vertical move is not a swipe;
  // the click that follows a swipe on an arrow is swallowed, otherwise the picture would turn twice.
  attachSwipe($("vmImg").parentNode, stepView);

  // building density today (OSM footprints, 74 KB picture): off by default and drawn only from 2015, so it is fetched when it is first wanted,
  // not with the first screen; it goes in under the transport lines, where it always was
  let densityState = 0;                                 // 0 not asked, 1 loading, 2 done (or no such layer)
  async function ensureDensity() {
    if (densityState) return;
    densityState = 1;
    try {
      const dm = await getJSON("data/density.json", 1);
      map.addSource("density", { type: "image", url: "data/density.png", coordinates: dm.coordinates });
      map.addLayer({ id: "density-img", type: "raster", source: "density", layout: { visibility: "none" }, paint: { "raster-opacity": 0.45, "raster-fade-duration": 0 } }, map.getLayer("tr-casing") ? "tr-casing" : undefined);
    } catch (e) { /* no density layer */ }
    densityState = 2;
    updateDensity();
  }
  function updateDensity() {
    const want = layerOn("showDensity") && year >= 2015;
    if (want && !densityState) { ensureDensity(); return; }
    if (map.getLayer("density-img")) map.setLayoutProperty("density-img", "visibility", want ? "visible" : "none");
  }

  let trEvents = [];
  function trFilter() {
    return ["any", ["all", [">=", year, ["get", "y0"]], ["<", year, ["get", "y1"]]], ["all", [">=", year, ["get", "y2"]], ["<", year, ["get", "y3"]]]];
  }
  // the years for which the map has no tram lines, though there was a tram (found out 2026-11-19): a note instead of silence
  // lengths of the network by year (ru.wikipedia "Tbilisi tram": single-track count with depots); electric tram from 25 December 1904, the lines of the plan of 1913 are drawn from 1913
  const TRAM_KM = { 1930: 65, 1940: 84, 1952: 98, 1961: 101 };
  function trGapNote() {
    const L = t();
    if (year >= 1905 && year <= 1912) return L.trGapEarly;
    if (year >= 1923 && year <= 1961) {                         // the lines of the plan of 1913 are drawn up to 1922, from 1923 there are none
      const a = Object.keys(TRAM_KM).map(Number).reduce((best, k) => (Math.abs(k - year) < Math.abs(best - year) ? k : best));
      return L.trGapMid(TRAM_KM[a], a);
    }
    return "";
  }
  function updateTransport() {
    const KINDS = { showTrMetro: ["metro_line", "metro_station"], showTrTram: ["tram"], showTrRail: ["railway"], showTrRoad: ["avenue", "road", "bridge"], showTrCable: ["funicular", "cablecar"] };      // the boxes of the group "Transport" and what they switch
    const allowed = Object.keys(KINDS).filter((id) => layerOn(id)).flatMap((id) => KINDS[id]);
    const on = allowed.length > 0;
    const LINE = ["!=", ["geometry-type"], "Point"], kind = (...k) => ["match", ["get", "kind"], k, true, false];
    const BASE = { "tr-casing": ["all", LINE, kind("avenue")], "tr-line": ["all", LINE, ["!", kind("funicular", "cablecar")]], "tr-ticks": ["all", LINE, kind("tram")],
      "tr-pt": ["==", ["geometry-type"], "Point"], "tr-pt-m": ["==", ["geometry-type"], "Point"], "tr-funic": ["all", LINE, kind("funicular")], "tr-cable": ["all", LINE, kind("cablecar")] };
    for (const id of TR_IDS) {
      if (!map.getLayer(id)) continue;
      map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
      map.setFilter(id, ["all", BASE[id], trFilter(), on ? kind(...allowed) : ["==", 1, 0]]);
    }
    const box = $("trevents");
    if (!box) return;
    const list = on ? trEvents.filter((x) => x.year <= year && x.year > year - 12).slice(-4).reverse() : [];
    box.textContent = "";
    const gap = on ? trGapNote() : "";
    box.hidden = !list.length && !gap;
    if (box.hidden) return;
    const h = document.createElement("div");
    h.textContent = t().trEvents;
    box.appendChild(h);
    if (gap) { const g = document.createElement("div"); g.className = "small"; g.textContent = gap; box.appendChild(g); }
    for (const x of list) {
      const d = document.createElement("div");
      const b = document.createElement("b");
      b.textContent = x.date + " · ";
      d.appendChild(b);
      d.appendChild(document.createTextNode(x[lang] || x.en || x.ru));
      box.appendChild(d);
    }
  }

  // the former names of the stations of the metro (data/metro_names.json, loaded when the card of a station is opened)
  let metroNames = null;
  async function loadMetroNames() {
    if (!metroNames) { try { metroNames = await getJSON("data/metro_names.json", 1); } catch (e) { return { stations: {}, ui: {} }; } }
    return metroNames;
  }
  // the stations of the metro that were planned and not built: no position on the map, a list with the place, the state and the source
  function openPlannedStations() {
    const M = metroNames || { planned: [], ui: {} }, U = (k) => (M.ui[k] && (M.ui[k][lang] || M.ui[k].en)) || "";
    openInfo((body) => {
      infoLine(body, U("planned_intro"));
      let g = "";
      for (const s of M.planned) {
        if (s.g !== g) { g = s.g; infoLine(body, U("g_" + g), "").style.fontWeight = "600"; }
        const st = s.y ? U("s_stopped").replace("{y}", s.y) : U("s_none");
        infoLine(body, "• " + (s.n[lang] || s.n.en) + " · " + st + " · " + U("place") + ": " + (s.pl[lang] || s.pl.en), "small");
        const d = infoLine(body, U("source") + ": ", "small"), a = document.createElement("a");
        a.href = s.src.u; a.target = "_blank"; a.rel = "noopener"; a.textContent = decodeURI(s.src.u).replace(/^https?:\/\//, "").slice(0, 70); d.appendChild(a);
      }
    }, false, U("planned_title"));
  }
  let transportTok = 0;
  async function transportPopup(p, lngLat, fromResult = false) {
    ++stCardSeq;
    const tok = ++transportTok;
    const myReopen = () => transportPopup(p, lngLat);
    reopenPopup = myReopen;
    const L = t();
    const nowName = p["name_" + lang] || p.name_en || p.name_ru || "—";
    let former = [], MU = {};
    if (p.kind === "metro_station") {                              // the name of the selected year first, the list of the former names below
      const M = await loadMetroNames();
      if (tok !== transportTok || reopenPopup !== myReopen) return;
      former = M.stations[p.id] || [];
      MU = M.ui || {};
    }
    const old = former.find((f) => f.to.length && year < Math.min(...f.to) && (f.from == null || year >= f.from));
    const st = (p.kind === "avenue" || p.kind === "road") && stNames ? stNames.find((s) => (s.geom || s.now.en) === p.name_en) : null;
    const stNow = st ? (st.now[lang] || st.now.en) : nowName;
    const stIv = st && st.iv.find((x) => year >= x[0] && year < x[1] && x[2]);
    let title = st ? stNow : nowName;
    let subtitle = "";
    if (old) {
      title = old.n[lang] || old.n.en;
      subtitle = (MU.now ? MU.now[lang] || MU.now.en : "now") + ": " + nowName;
    } else if (stIv) {
      title = pickName(stIv[2]);
      subtitle = (lang === "ru" ? "сейчас" : lang === "ka" ? "ახლა" : "now") + ": " + stNow;
    }
    const { el, addRow, addBlock } = createCard({ category: L.trKinds[p.kind] || p.kind, catColor: CAT_COLOR.transport, title, subtitle });
    const add = (txt, cls) => addBlock(txt, cls || "");
    addRow(L.date || "Period", L.trPeriod(+p.y0, +p.y1, +p.y2, +p.y3));
    if (p.r62) addRow(L.trRoutes62, p.r62);                       // the numbers of the routes that name the street in the list of 1962 / 1986
    if (p.r86) addRow(L.trRoutes86, p.r86);
    if (st) {
      for (const iv of st.iv) if (iv[2]) add("• " + iv[0] + "–" + (iv[1] >= 9999 ? "" : iv[1]) + " · " + pickName(iv[2]), "small");
      if (st.undated && st.undated.length) add(L.stUndated + ": " + st.undated.map((u) => pickName(u)).join("; "), "small");
    }
    let srcs = [];
    try { srcs = JSON.parse(p.src || "[]"); } catch (e) {}
    const U = (k) => (MU[k] && (MU[k][lang] || MU[k].en)) || "";
    if (former.length) {
      add(U("former") + ":", "small");
      for (const f of former) {
        const upto = U("until").replace(/:$/, ""), ty = f.to.join(" / ");
        const yrs = f.from != null ? f.from + "–" + ty : lang === "ka" ? ty + " " + upto : upto + " " + ty;      // Georgian: "1992 წლამდე" (the word after the number)
        add("• " + (f.n[lang] || f.n.en) + " · " + yrs + (f.to.length > 1 ? " (" + U("differ") + ")" : ""), "small");
      }
    }
    const projRows = (p.kind === "metro_station" && (metroNames.project || {})[p.id]) || [];     // the names of the station at the design stage / during construction (Wikipedia, quote checked)
    for (const f of projRows) add("• " + U(f.k) + ": " + (f.n[lang] || f.n.en), "small");
    if (p.kind === "metro_station" && (metroNames.planned || []).length) {                  // the list of the stations that were planned and not built
      const d = document.createElement("div"), a = document.createElement("a");
      d.className = "small"; a.href = "#"; a.className = "cbtn"; a.textContent = U("planned_btn");
      a.addEventListener("click", (ev) => { ev.preventDefault(); openPlannedStations(); });
      d.appendChild(a); el.appendChild(d);
    }
    const linkLine = (body, u) => { const d = infoLine(body, "", "small"), a = document.createElement("a"); a.href = u; a.target = "_blank"; a.rel = "noopener"; a.textContent = decodeURI(u); d.appendChild(a); };
    const openMore = st ? () => showStreetCard(st) : () => openInfo((body) => {
      if (p["note_" + lang] || p.note) infoLine(body, p["note_" + lang] || p.note);
      for (const f of projRows) { infoLine(body, (f.n[lang] || f.n.en) + ":"); if (f.src.u) linkLine(body, f.src.u); else infoLine(body, U("enc") + " " + f.src.p, "small"); }
      for (const f of former) {                                    // the sources of the former names: the encyclopedia with the page (text) or the page of a site (link)
        infoLine(body, (f.n[lang] || f.n.en) + ":");
        for (const x of f.src) {
          if (x.t === "enc") infoLine(body, U("enc") + " " + x.p, "small");
          else { const d = infoLine(body, "", "small"), a = document.createElement("a"); a.href = x.u; a.target = "_blank"; a.rel = "noopener"; a.textContent = decodeURI(x.u); d.appendChild(a); }
        }
      }
      if (srcs.length) infoLine(body, "Wikipedia:");
      srcs.forEach((u) => { const d = document.createElement("div"); d.className = "small"; const a = document.createElement("a"); a.href = u; a.target = "_blank"; a.rel = "noopener"; a.textContent = decodeURIComponent(u); d.appendChild(a); body.appendChild(d); });
      infoLine(body, "OpenStreetMap contributors (ODbL): geometry");
    });
    actions(el, openMore, { id: p.id, name: p.name_en, reg: "-", link: st ? "st:" + (st.geom || st.now.en) : p.kind === "metro_station" ? "ms:" + p.id : "" });
    withSearchBack(fromResult, () => showPopup(CARD_WIDTH, lngLat, el));
  }

  let streetsLoaded = false;
  async function updateStreets() {
    const isOn = () => layerOn("showStreets") && year >= 1913 && year <= 1953;
    if (isOn() && !streetsLoaded && map.isStyleLoaded()) {
      streetsLoaded = true;
      try {
        const d = await getJSON("data/streets_1913.json", 2);
        if (!map.getSource("streets1913")) {
          map.addSource("streets1913", { type: "geojson", data: d });
          map.addLayer({ id: "streets1913-line", type: "line", source: "streets1913", layout: { visibility: "none" }, paint: { "line-color": "#a0522d", "line-width": 1.4, "line-opacity": 0.85 } });
        }
      } catch (e) { streetsLoaded = false; }
    }
    if (map.getLayer("streets1913-line")) map.setLayoutProperty("streets1913-line", "visibility", isOn() ? "visible" : "none");
  }

  function updateSettle() {
    if (!map.getLayer("settle-dot")) return;
    const vis = layerOn("showSettle") ? "visible" : "none";
    for (const id of ["settle-dot", "settle-label"]) map.setLayoutProperty(id, "visibility", vis);
    map.setLayoutProperty("settle-label", "text-field", ["get", "name_" + lang]);
    map.setPaintProperty("settle-dot", "circle-color", ["case",
      ["==", ["to-number", ["get", "joined"], -1], -1], "#6a7f99",
      ["<=", ["to-number", ["get", "joined"], -1], year], getCss("--accent"),
      "#b8b8b8"]);
  }

  // ---------- feedback ----------
  let fbObject = null;       // object the user clicked "report" for
  const cfg = window.TT_CONFIG || {};
  function feedbackContext() {
    const c = map.getCenter();
    const parts = [`year=${year}`, `lang=${lang}`, `view=${c.lng.toFixed(4)},${c.lat.toFixed(4)} z${map.getZoom().toFixed(1)}`];
    if (fbObject) parts.push(`object=${fbObject.name || "?"} (reg ${fbObject.reg || "-"}, id ${fbObject.id})`);
    return parts.join("; ");
  }
  function feedbackRefreshCtx() { if ($("fbCtx")) $("fbCtx").value = feedbackContext(); }
  function openFeedback(obj) {
    if ($("fbModal").hidden) fbFocus = document.activeElement;
    fbObject = obj || null;
    $("fbStatus").textContent = "";
    $("fbMsg").value = "";
    feedbackRefreshCtx();
    fbOpenedAt = Date.now(); $("fbStatus").textContent = ""; fbTsReset();
    $("fbModal").hidden = false;
    $("fbMsg").focus();
  }
  function closeFeedback() { const was = !$("fbModal").hidden; $("fbModal").hidden = true; if (was) { giveFocusBack(fbFocus, "#fbOpen", "#btnMore"); fbFocus = null; } }

  // the form sends the message to the private queue of the author (Worker /feedback): Turnstile, the time the form was open and a hidden field protect it; GitHub is the reserve
  let fbToken = "", fbTsId = null, fbOpenedAt = 0;
  function fbTsLoad() {
    return new Promise((res) => {
      if (window.turnstile) return res();
      if (!document.querySelector('script[src^="https://challenges.cloudflare.com/turnstile"]')) {
        const s = document.createElement("script");
        s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"; s.async = true; s.onerror = () => res();
        document.head.appendChild(s);
      }
      let n = 0;
      const w = setInterval(() => { if (window.turnstile || ++n > 50) { clearInterval(w); res(); } }, 100);
    });
  }
  async function fbTsReset() {
    fbToken = "";
    if (!cfg.feedbackEndpoint || !cfg.turnstileSitekey) return;
    await fbTsLoad();
    if (!window.turnstile) return;
    if (fbTsId !== null) { try { window.turnstile.remove(fbTsId); } catch (e) {} fbTsId = null; }
    $("fbTs").textContent = "";
    fbTsId = window.turnstile.render($("fbTs"), { sitekey: cfg.turnstileSitekey, theme: "auto", callback: (tk) => { fbToken = tk; }, "expired-callback": () => { fbToken = ""; }, "error-callback": () => { fbToken = ""; } });
  }
  $("fbOpen").addEventListener("click", () => openFeedback(null));
  {                                                                  // ?report=entrances | run : the other pages of the site have no form of their own, the visitor comes here with the name of the page
    const rp = new URLSearchParams(location.search).get("report");
    if (rp && /^[a-z]{2,12}$/.test(rp)) {
      history.replaceState(null, "", location.pathname + location.search.replace(/([?&])report=[^&]*&?/, "$1").replace(/[?&]$/, "") + location.hash);
      setTimeout(() => { closeInfo(); openFeedback({ id: "page:" + rp, name: "page " + rp, reg: "-" }); }, 700);
    }
  }
  $("fbCancel").addEventListener("click", closeFeedback);
  $("fbModal").addEventListener("click", (e) => { if (e.target === $("fbModal")) closeFeedback(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("fbModal").hidden) closeFeedback(); });
  $("fbForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if ($("fbTrap").value) return;                                   // honeypot: bots fill the hidden field
    const kindLabel = $("fbKind").selectedOptions[0].textContent;
    const body = $("fbMsg").value.trim();
    const contact = $("fbContactInput").value.trim();
    const ctx = feedbackContext();
    const payload = { kind: $("fbKind").value, kindLabel, message: body, contact, context: ctx, page: location.href.split("#")[0] };
    const ghIssueUrl = () => {
      const title = `[${payload.kind}] ${body.slice(0, 70).replace(/\s+/g, " ")}`;
      const text = `${body}\n\n---\nType: ${kindLabel}\nContext: ${ctx}\nPage: ${payload.page}${contact ? "\nContact: " + contact : ""}`;
      return `https://github.com/${cfg.repo}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(text)}`;
    };
    if (cfg.feedbackEndpoint) {
      if (cfg.turnstileSitekey && !fbToken) { $("fbStatus").textContent = t().fbCaptcha; return; }
      $("fbSend").disabled = true;
      try {
        const r = await fetch(cfg.feedbackEndpoint, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ ...payload, t: fbOpenedAt, hp: $("fbTrap").value, "cf-turnstile-response": fbToken }) });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok) { $("fbStatus").textContent = t().fbSent; fbToken = ""; setTimeout(closeFeedback, 1800); return; }
        if (!r.ok && r.status >= 500 && cfg.repo) {
          const st = $("fbStatus"), a = document.createElement("a");
          st.textContent = t().fbFail + " ";
          a.href = ghIssueUrl(); a.target = "_blank"; a.rel = "noopener"; a.textContent = "GitHub Issues";
          st.appendChild(a);
          fbTsReset();
          return;
        }
        // the service answered but refused: say why (the reserve with GitHub is for the case when the service cannot be reached at all)
        $("fbStatus").textContent = j.error === "captcha" ? t().fbCaptcha : (j.error === "limit" || j.error === "busy") ? t().fbLimit : j.error === "time" ? t().fbWait : t().fbFail;
        fbTsReset();
        return;
      } catch (err) { /* the service cannot be reached: fall through to GitHub */ }
      finally { $("fbSend").disabled = false; }
    }
    if (cfg.repo) {
      window.open(ghIssueUrl(), "_blank", "noopener");
      $("fbStatus").textContent = t().fbOpened;
    }
  });
  // two panels (history info, filters), each can be hidden; the choice is remembered on wide screens; on a phone only one is open at a time
  {
    const mq = window.matchMedia("(max-width:640px)");
    const KEYS = ["info", "filters", "views"];
    const tight = window.matchMedia("(min-width:641px) and (max-width:899px)");     // a tablet: the views panel would lie over the info panel
    const els = { info: $("side"), filters: $("filters"), views: $("views") }, btns = { info: $("btnInfo"), filters: $("btnFilters"), views: $("btnViews") };
    const spP = new URLSearchParams(location.search);
    let st = { info: !mq.matches, filters: !mq.matches && spP.has("e2e") && !spP.has("groups"), views: false };
    try { const s = JSON.parse(localStorage.getItem("panels") || "null"); if (s && !mq.matches) st = { info: s.info !== false, filters: s.filters === true, views: s.views === true }; } catch (e) {}
    const apply = () => {
      for (const k of KEYS) { els[k].hidden = !st[k]; btns[k].setAttribute("aria-pressed", st[k] ? "true" : "false"); }
      document.body.classList.toggle("nofilters", !st.filters);
      if (!mq.matches) { try { localStorage.setItem("panels", JSON.stringify(st)); } catch (e) {} }
      updateViews();
    };
    const toggle = (k, on) => {
      st[k] = on === undefined ? !st[k] : on;
      if (mq.matches && st[k]) for (const o of KEYS) if (o !== k) st[o] = false;
      if (tight.matches && st[k] && (k === "views" || k === "info")) st[k === "views" ? "info" : "views"] = false;
      apply();
    };
    btns.info.addEventListener("click", () => toggle("info"));
    btns.filters.addEventListener("click", () => toggle("filters"));
    btns.views.addEventListener("click", () => toggle("views"));
    if (tight.matches && st.info && st.views) st.views = false;
    tight.addEventListener("change", () => { if (tight.matches && st.info && st.views) { st.views = false; apply(); } });
    for (const b of document.querySelectorAll(".pclose")) b.addEventListener("click", () => toggle(b.dataset.panel, false));
    window.TT_panels = { get: (k) => !!st[k], set: (k, on) => toggle(k, on) };       // the tour opens the panel of the filters for its steps about them and closes it again
    window.TT_closePanels = () => { if (!mq.matches) return; let any = false; for (const k of KEYS) if (st[k]) { st[k] = false; any = true; } if (any) apply(); };
    // on a phone a tap on the map beside an open panel or the search window closes it (the windows of the modal kind close by a tap on their backdrop)
    document.addEventListener("pointerdown", (e) => {
      if (!mq.matches || !e.target.closest || e.target.closest("#side, #filters, #views, #top, #simpleBar, #btnMode, #timebar, #powerBar, #rcShow, #search, .modal, .maplibregl-popup, .maplibregl-ctrl, #tour, button, a, input, select, label, summary")) return;      // a tap on an empty place (the map), not on a panel, a control or a window
      window.TT_closePanels();
      if (!$("search").hidden) closeSearch();
    }, true);
    apply();
  }

  // A card must lie inside the free part of the screen: not under the top bar, the slider, or an open side panel. The map is moved a little if needed,
  // and a tall card gets its own scrollbar.
  function freeRect() {
    const W = window.innerWidth, H = window.innerHeight, m = 8;
    const sb = (uiMode === "simple" && $("simpleBar")) ? $("simpleBar").getBoundingClientRect().bottom : 0;
    const topB = Math.max(($("top") ? $("top").getBoundingClientRect().bottom : 52), sb) + 4;
    const tb = $("timebar") ? $("timebar").getBoundingClientRect().top : H;
    const pb = ($("powerBar") && !$("powerBar").hidden) ? $("powerBar").getBoundingClientRect().top : H;
    const r = { left: m, right: W - m, top: topB, bottom: Math.min(tb, pb) - m };
    const mobile = window.matchMedia("(max-width:640px)").matches;
    for (const id of ["side", "filters", "views"]) {
      const el = $(id);
      if (!el || el.hidden) continue;
      const b = el.getBoundingClientRect();
      if (mobile) r.top = Math.max(r.top, b.bottom + m);
      else if (b.left < W / 2) r.left = Math.max(r.left, b.right + m);
      else r.right = Math.min(r.right, b.left - m);
    }
    return r;
  }
  let catalogData = null, catalogById = null, catalogLoading = null;
  function ensureCatalog() {
    if (catalogData) return Promise.resolve(catalogData);
    return catalogLoading ||= getJSON("data/catalog.json", 1).then((d) => {
      catalogData = d;
      catalogById = new Map((d?.items || []).map((x) => [x.id, x]));
      return d;
    }).catch(() => { catalogLoading = null; return null; });
  }
  const toCatalogRef = (key) => (!key ? "" : (/^\d+$/.test(key) ? "o:" + key : key));
  function catRefLabel(ref) {
    const [pfx, ...rest] = ref.split(":"), id = rest.join(":");
    if (pfx === "o") {
      const f = monAllById && monAllById.get(id);
      let nm = f ? f.properties.name : id;
      try { if (f && window.GeoTr) nm = window.GeoTr.nameInfo(nm, lang, f.properties.wp).text || nm; } catch (e) {}
      return nm;
    }
    if (pfx === "rl") { const c = religious.find((x) => x.id === id); return c ? relTitle(c) : id; }
    if (pfx === "sc") { const c = science.find((x) => x.id === id); return c ? (c.name[lang] || c.name.en) : id; }
    if (pfx === "ed") { const c = education.find((x) => x.id === id); return c ? (c.name[lang] || c.name.en) : id; }
    if (pfx === "mu") { const c = museums.find((x) => x.id === id); return c ? (c.name[lang] || c.name.en) : id; }
    return ref;
  }

  // a link ?o=<kind>:<id> opens the card of that object (rl religious, sc science and culture, ed education, pl local names, mn monuments, pq plaques, ms metro station, st street, cat unified catalog)
  // the year to open an institution in (science, education, museum): not earlier than its start; an object without a date is on the map only at the end of the scale (the layer hides it before)
  const fromYear = (c) => navFromYear(year, c, MAX);
  // the year to open an object in: not earlier than its start y0 and, if the object has an end y1 (the first year WITHOUT it), not later than the last year it stood (y1 - 1)
  const fitYear = (y0, y1) => navFitYear(year, y0, y1);
  // a stable id of an event for links and the search index: the year and a hash of the English text (tools/build_search_index.py makes the same one); a plain number is the old link (position in the file)
  const eventById = (id) => navEventById(histEvents, id);
  async function openLinked(o, fromResult = false) {
    o = normObjLink(objectRef(o), CL_TO_APP);
    const [kind, ...r] = o.split(":"), id = r.join(":");
    if (!fromResult && uiMode === "simple" && ["pq", "mn", "md", "sc", "ed", "mu", "ms", "pl", "st", "cat"].includes(kind) && typeof applyUiMode === "function") applyUiMode("expert", false);
    const enable = (box, reveal = true) => {
      $(box).checked = true;
      if (fromResult && reveal && uiMode === "simple") searchRevealed.add(box);
    };
    const move = (center, zoom = 17) => {
      if (fromResult) map.flyTo({ center, zoom: Math.max(map.getZoom(), zoom), duration: 1200 });
      else map.jumpTo({ center, zoom });
    };
    const show = (open) => withSearchBack(fromResult, open);
    const go = (c, pop, start, end, zoom) => {
      year = fitYear(start, end);
      update();
      move([c.lon, c.lat], zoom);
      show(() => pop(c, { lng: c.lon, lat: c.lat }));
    };
    try {
      if (kind === "cat") {
        await ensureCatalog();
        const it = catalogById && catalogById.get(o);
        if (it) {
          const pref = it.primary.startsWith("o:") ? (["rl:", "mu:", "ed:", "sc:"].map((p) => it.refs.find((r) => r.startsWith(p))).find(Boolean) || it.primary) : it.primary;
          return openLinked(pref, fromResult);
        }
      }
      else if (kind === "o") {
        const f = monAllById.get(id);
        if (f) {
          const p = f.properties;
          const boxes = Object.entries(FN_BOXES).filter(([, fns]) => fns.includes(p.fn)).map(([bid]) => bid);
          if (boxes.length && !boxes.some((bid) => $(bid).checked)) enable(boxes[0]);
          go({ lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }, (_, ll) => popup(p, ll), p.ye);
        }
      }
      else if (kind === "rl") {
        if (relOsmLoading) await relOsmLoading;
        const c = religious.find((x) => x.id === id);
        if (c) { enable("showRel", false); go(c, popupRel, c.undated ? MAX : c.from, c.undated ? null : c.to, 16.5); }
      }
      else if (kind === "sc" || kind === "ed" || kind === "mu") {
        const [items, box, popup] = kind === "sc" ? [science, "showSci", popupSci]
          : kind === "ed" ? [education, "showEdu", popupEdu] : [museums, "showMus", popupMus];
        const c = items.find((item) => item.id === id);
        if (c) { enable(box); go(c, popup, fromYear(c), null, 16.5); }
      }
      else if (kind === "pl") { await ensurePlaces(); const c = places && places.items.find((x) => x.id === id); if (c) { enable("showPlaces"); const pf = c.from != null ? c.from : (PL_NATURAL && PL_NATURAL.has(c.k) ? -99999 : MAX); go(c, popupPlace, pf, null, 15.5); } }
      else if (kind === "ls") {
        const f = lostFeats.find((x) => x.properties._lid === id || String(x.id) === id);
        if (f) {
          const p = f.properties;
          enable("showLost");
          if (uiMode !== "expert") simpleLost = true;
          else enable("showGhost");
          const n = (v) => (v == null || v === "null" ? null : Number(v));
          const b0 = n(p.b0), b1 = n(p.b1) ?? b0, l0 = n(p.l0), l1 = n(p.l1) ?? l0;
          go({ lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }, (_, ll) => lostPopup(p, ll), b1 ?? b0, l0 ?? l1, 16.5);
        }
      }
      else if (kind === "mt") { await ensureMtskheta(); const c = mtskhetaById && mtskhetaById.get(id); if (c) go(c, popupMtskheta, MT_FROM[c.id] || 100, null, 16); }
      else if (kind === "mn" || kind === "pq" || kind === "md") {
        const key = kind === "mn" ? "mon" : kind === "md" ? "mod" : "plq", m = MP[key];
        await mpLoad(key);
        const c = m.byId && m.byId.get(id);
        if (c) { enable(m.chk); if (c.y == null && m.sub) $(m.sub).checked = true; updateMP(key); go(c, (cc, ll) => popupMP(key, cc, ll), c.y, c.y1); }
      } else if (kind === "e") {                                     // the link of an event of the search (e:<number in history_events.json>)
        const ev = eventById(id);
        if (ev) { year = Math.min(MAX, Math.max(MIN, Math.round(ev.year))); update(); show(() => showHistEvent(ev)); }
      } else if (kind === "ms") {
        const f = trStations.find((x) => x.properties.id === id);
        if (f) {
          enable("showTrMetro");
          year = Math.max(year, f.properties.y0);
          update();
          move(f.geometry.coordinates, 16);
          await transportPopup({ ...f.properties, src: JSON.stringify(f.properties.src || []) }, { lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }, fromResult);
        }
      } else if (kind === "st") {
        const st = stNames.find((x) => (x.geom || x.now.en) === id);
        if (st) {
          const active = st.iv.some(([start, end, name]) => name && year >= start && year < end);
          if (!active) { year = (st.iv.find((iv) => iv[2]) || [year])[0]; update(); }
          await showStreetCard(st, true, fromResult);
        }
      } else if (kind === "u") {
        await ensureRulers();
        const u = rulersData && rulersData.rulers.concat(rulersData.states).find((x) => x.id === id);
        if (u) {
          powerBarDismissed = false; uiSet("ui_pb", "on");
          year = (year >= u.from && year < u.to) ? year : Math.floor(u.from);
          update(); updateRuleLine(); show(() => showRulerCard(u));
        }
      }
    } catch (e) { console.error("link", o, e && e.message); }
  }
  // The cards under one click: a building of the register, a place, a monument, a plaque, a building of modernism, a religious building ... lie on one point. One card is opened (the others are not), and it gets a row
  // "Also here" with the other objects of the layers that are switched on within 14 px; a tap on a name opens that card in the same place (and the row stays, to come back).
  const NEAR_PX = 14;
  function nearCandidates(pt) {
    const box = [[pt.x - NEAR_PX, pt.y - NEAR_PX], [pt.x + NEAR_PX, pt.y + NEAR_PX]], out = [], seen = new Set();
    const q = (layer) => (map.getLayer(layer) && map.getLayoutProperty(layer, "visibility") !== "none") ? visibleFeatures(pt, box, [layer]) : [];
    const add = (key, label, open) => { if (key && label && !seen.has(key)) { seen.add(key); out.push({ key, label, open }); } };
    for (const f of [...q("mon"), ...q("mon-ico")]) { const p = f.properties; let nm = p.name || ""; try { if (window.GeoTr) nm = window.GeoTr.nameInfo(p.name, lang, p.wp).text || nm; } catch (er) {} add(String(p.id), nm, (ll) => popup(p, ll)); }
    for (const f of q("rel-pt")) { const r = religious.find((x) => x.id === f.properties.id); if (r) add("rl:" + r.id, relTitle(r), (ll) => popupRel(r, ll)); }
    for (const f of q("sci-pt")) { const c = science.find((x) => x.id === f.properties.id); if (c) add("sc:" + c.id, c.name[lang] || c.name.en, (ll) => popupSci(c, ll)); }
    for (const f of q("edu-pt")) { const c = education.find((x) => x.id === f.properties.id); if (c) add("ed:" + c.id, c.name[lang] || c.name.en, (ll) => popupEdu(c, ll)); }
    for (const f of q("mus-pt")) { const c = museums.find((x) => x.id === f.properties.id); if (c) add("mu:" + c.id, c.name[lang] || c.name.en, (ll) => popupMus(c, ll)); }
    for (const f of q("places-pt")) { const c = places && places.items.find((x) => x.id === f.properties.id); if (c) add("pl:" + c.id, placeName(c), (ll) => popupPlace(c, ll)); }
    for (const f of q("mt-pt")) { const c = mtskhetaById && mtskhetaById.get(f.properties.id); if (c) add("mt:" + c.id, c.name[lang] || c.name.en, (ll) => popupMtskheta(c, ll)); }
    for (const f of q("lost-dot")) { const p = f.properties; add("ls:" + p._lid, p["name_" + lang] || p.name_ru || p.name_en, (ll) => lostPopup(p, ll)); }
    for (const [key, pre] of [["mon", "mn:"], ["plq", "pq:"], ["mod", "md:"]]) for (const f of q(key + "-pt")) { const c = MP[key].byId && MP[key].byId.get(f.properties.id); if (c) add(pre + c.id, mpName(key, c), (ll) => popupMP(key, c, ll)); }
    return out;
  }
  let nearCarry = null;                                              // the list of the objects of the point, kept for the card that a tap on a name opens (the map may have moved: the point of the click no longer says what lies there)
  function addNearby(pop, el, lngLat) {
    const now = Date.now();
    let all;
    if (nearCarry && now - nearCarry.t < 700) all = nearCarry.all;
    else if (lastClick && now - lastClick.t < 700) all = nearCandidates(lastClick.point);
    nearCarry = null;
    if (!all) return;
    const cur = el.dataset && el.dataset.obj;
    const curRef = toCatalogRef(cur), catId = curRef && catalogData?.by_ref?.[curRef];
    const sameCat = new Set(catId && catalogById?.get(catId)?.refs || []);
    const others = all.filter((c) => c.key !== cur && !sameCat.has(toCatalogRef(c.key))).slice(0, 6);
    if (!others.length || !all.some((c) => c.key === cur)) return;     // only a card that is one of the objects found under the click gets the row
    const row = document.createElement("div");
    row.className = "nearby small";
    row.appendChild(document.createTextNode(t().nearHere + ": "));
    others.forEach((c, i) => {
      if (i) row.appendChild(document.createTextNode(" · "));
      const a = document.createElement("a");
      a.href = "#"; a.textContent = c.label; a.dataset.key = c.key;
      a.addEventListener("click", (ev) => { ev.preventDefault(); nearCarry = { t: Date.now(), all }; pop.remove(); c.open(lngLat); });
      row.appendChild(a);
    });
    el.appendChild(row);
  }
  function addCatalogLinks(pop, el) {
    const curRef = toCatalogRef(el.dataset && el.dataset.obj);
    if (!curRef) return;
    const render = () => {
      if (!pop.isOpen() || el.querySelector(".catlinks")) return;
      const catId = catalogData?.by_ref?.[curRef];
      const item = catId && catalogById?.get(catId);
      if (!item) return;
      if (Array.isArray(item.phases) && item.phases.length) {
        const phBox = document.createElement("div");
        phBox.className = "catphases nearby small";
        const h = document.createElement("div");
        h.className = "k";
        h.textContent = t().catPhases + ":";
        phBox.appendChild(h);
        for (const ph of item.phases) {
          const line = document.createElement("div");
          line.textContent = "• " + (ph[lang] || ph.en || ph.ru || ph.ka || "");
          phBox.appendChild(line);
        }
        el.appendChild(phBox);
      }
      if (item.refs.length < 2) return;
      const normSame = (s) => catRefLabel(s).replace(/\s*\([^)]*\)/g, "").replace(/\s+of\s+Tbilisi$/i, "").trim().toLowerCase();
      const curName = normSame(curRef);
      const others = item.refs.filter((r) => r !== curRef && normSame(r) !== curName);
      if (others.length) {
        const row = document.createElement("div");
        row.className = "catlinks nearby small";
        const lbl = document.createElement("span");
        lbl.textContent = t().catAlso + ": ";
        row.appendChild(lbl);
        others.forEach((ref) => {
          const a = document.createElement("a");
          a.className = "catlink-chip";
          a.href = "?o=" + encodeURIComponent(ref);
          a.textContent = "\u2197 " + catRefLabel(ref);
          a.addEventListener("click", (ev) => { ev.preventDefault(); pop.remove(); openLinked(ref); });
          row.appendChild(a);
        });
        el.appendChild(row);
      }
      const nb = el.querySelector(".nearby:not(.catlinks):not(.catphases)");
      if (nb) {
        const sameSet = new Set(item.refs);
        const kept = [...nb.querySelectorAll("a")].filter((a) => !sameSet.has(toCatalogRef(a.dataset?.key || "")));
        if (!kept.length) nb.remove();
      }
    };
    if (catalogData) render();
    else ensureCatalog().then(render);
  }
  function withSearchBack(fromResult, open) {
    fromSearch = fromResult;
    try { open(); } finally { fromSearch = false; }
  }
  function makeBackSearchBtn(onBack) {
    if (!fromSearch) return null;
    fromSearch = false;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip mini backsearch";
    b.textContent = t().backSearch;
    b.addEventListener("click", (ev) => { ev.preventDefault(); if (onBack) onBack(); openSearch(); });
    return b;
  }
  const claimClick = (e) => {
    const oe = e && e.originalEvent;
    if (oe && oe._ttHit) return false;
    if (oe) oe._ttHit = true;
    return true;
  };
  function showPopup(maxWidth, lngLat, el) {
    ++stCardSeq;
    if (openPop) openPop.remove();
    if (!el.querySelector(".pop-grab")) {
      const grab = document.createElement("div");
      grab.className = "pop-grab";
      grab.setAttribute("aria-hidden", "true");
      el.insertBefore(grab, el.firstChild);
    }
    const pop = new maplibregl.Popup({ maxWidth, closeButton: false, focusAfterOpen: false }).setLngLat(lngLat).setDOMContent(el).addTo(map);
    const bs = makeBackSearchBtn(() => pop.remove());
    if (bs) el.insertBefore(bs, el.querySelector(".pop-grab")?.nextSibling || el.firstChild);
    pop.getElement().style.zIndex = "6"; // keep the card above side/filters panels and map controls, below top bar/search/modals
    addCatalogLinks(pop, el);
    addNearby(pop, el, lngLat);
    openPop = pop;
    const contentEl = pop.getElement().querySelector(".maplibregl-popup-content");
    if (contentEl && !contentEl.querySelector(".pop-foot")) {
      const foot = document.createElement("div");
      foot.className = "pop-foot";
      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "chip pop-close";
      closeBtn.textContent = t().viewClose;
      closeBtn.addEventListener("click", () => pop.remove());
      foot.appendChild(closeBtn);
      contentEl.appendChild(foot);
    }
    if (contentEl && innerWidth <= 640) {
      let sy = 0, dy = 0, dragging = false;
      contentEl.addEventListener("touchstart", (e) => {
        if (e.touches.length !== 1 || (contentEl.scrollTop > 2 && !e.target.closest(".pop-grab"))) return;
        sy = e.touches[0].clientY; dy = 0; dragging = true;
      }, { passive: true });
      contentEl.addEventListener("touchmove", (e) => {
        if (!dragging || e.touches.length !== 1) return;
        dy = e.touches[0].clientY - sy;
        if (dy > 0) contentEl.style.transform = `translateY(${Math.min(dy, 140)}px)`;
      }, { passive: true });
      contentEl.addEventListener("touchend", () => {
        if (!dragging) return;
        dragging = false;
        if (dy > 65) { pop.remove(); haptic(); }
        else contentEl.style.transform = "";
      });
    }
    if (el.dataset && el.dataset.obj && !/^\d+$/.test(el.dataset.obj)) setObjParam(el.dataset.obj, pop);      // ?o=<kind>:<id> while the card is open (the register sets its own plain number)
    pop.on("close", () => { if (openPop === pop) { openPop = null; reopenPopup = null; } });
    const fit = () => {
      const node = pop.getElement();
      if (!node) return;
      const f = freeRect(), content = node.querySelector(".maplibregl-popup-content");
      if (content) { content.style.maxHeight = Math.max(160, f.bottom - f.top - 24) + "px"; content.style.overflowY = "auto"; }
      const r = node.getBoundingClientRect();
      let dx = 0, dy = 0;
      if (r.left < f.left) dx = r.left - f.left; else if (r.right > f.right) dx = r.right - f.right;
      if (r.top < f.top) dy = r.top - f.top; else if (r.bottom > f.bottom) dy = r.bottom - f.bottom;
      if (dx || dy) map.panBy([dx, dy], { duration: 250 });
    };
    // the card is fitted into the free area (between the bars) when the camera is still: during a flight (a card opened from the search) a pan would stop the flight,
    // and a fit made on the way would be wrong at the end of it
    const fitWhenStill = () => {
      if (map.isMoving()) map.once("moveend", () => { if (openPop === pop) setTimeout(fit, 30); });
      else fit();
    };
    requestAnimationFrame(() => requestAnimationFrame(fitWhenStill));
    if (window.ResizeObserver) {                      // photos load later and make the card taller: fit again
      const content = pop.getElement().querySelector(".maplibregl-popup-content");
      let t = null;
      const ro = new ResizeObserver(() => { clearTimeout(t); t = setTimeout(fitWhenStill, 60); });
      if (content) ro.observe(content);
      pop.on("close", () => ro.disconnect());
    }
    return pop;
  }

  // the address bar follows the open object card (?o=<register id>): the link can be sent, and opens the same card
  function setObjParam(id, pop) {
    try {
      const u = new URL(location.href);
      u.searchParams.set("o", id);
      history.replaceState(null, "", u.pathname + u.search + u.hash);
      pop.on("close", () => {
        const v = new URL(location.href);
        if (v.searchParams.get("o") === String(id)) { v.searchParams.delete("o"); history.replaceState(null, "", v.pathname + v.search + v.hash); }
      });
    } catch (e) {}
  }

  const { loadMonDesc, getMonDesc, appendPassport, relatedPassport } = createPassports({ getJSON, infoLine, ensureCatalog, getLang: () => lang, t });

  function popup(p, lngLat) {
    if (window.TT_closePanels) window.TT_closePanels();          // a phone: the card takes the place of the open panel
    reopenPopup = () => popup(p, lngLat);
    const L = t();
    const nmInfo = window.GeoTr ? window.GeoTr.nameInfo(p.name, lang, p.wp) : { text: p.name, src: "orig" };
    const shownName = nmInfo.text;
    const { el, addRow } = createCard({
      category: p.national ? L.national : p.monument ? L.monument : L.object,
      catColor: CAT_COLOR.reg,
      title: shownName || "—",
      subtitle: p.name && shownName !== p.name ? L.trOrig + ": " + p.name : "",
    });
    addRow(L.address, window.GeoTr ? window.GeoTr.address(p.address, lang) : p.address);
    addRow(L.cls, (L.classes[p.cls] || p.cls) + " · " + (p.national ? L.national : p.monument ? L.monument : L.object));
    if (p.fo) { addRow(L.func, L.types[p.fn]); addRow(L.func0, L.types[p.fo]); }
    else addRow(L.func0, L.types[p.fn]);
    if (p.ruin === true || p.ruin === "true") addRow(L.ruinRow, L.ruinTxt);
    addRow(L.date, p.display_date || (window.GeoTr ? window.GeoTr.date(p.raw_date, lang) : p.raw_date));
    if (p.unc === true || p.unc === "true") addRow("⚠", L.unc);
    const descBox = document.createElement("div");
    el.appendChild(descBox);
    const fillMonDesc = (d) => {
      const rec = d && d[String(p.id)];
      const txt = rec && (rec[lang] || rec.en || rec.ru || rec.ka);
      if (txt && !descBox.hasChildNodes()) { const x = document.createElement("div"); x.className = "card-body small"; x.textContent = txt; descBox.appendChild(x); }
    };
    const curDesc = getMonDesc();
    if (curDesc) fillMonDesc(curDesc);
    else loadMonDesc().then((d) => { if (descBox.isConnected) fillMonDesc(d); });
    addWiki(el, p);
    addPhotos(el, p);
    actions(el, () => openInfo((body) => {
      infoLine(body, L.est + ": " + `${p.ye} (${L.range} ${p.y0}–${p.y1}, ${L.prec}: ${L.precision[p.prec] || p.prec}; ${L.src[p.src] || p.src || "—"})`);
      if (p.reg != null && String(p.reg).trim() !== "" && String(p.reg) !== "-" && String(p.reg) !== "undefined") {
        const regStr = String(p.reg).trim();
        infoLine(body, L.reg + ": " + regStr + (sharedCollisionRegs.has(regStr) && L.regShared ? " (" + L.regShared + ")" : ""));          // 779 objects have no register number: no line instead of "undefined"
      }
      const rec = getMonDesc()?.[String(p.id)];
      if (rec && rec.q && lang === "ka") infoLine(body, "“" + rec.q + "”", "small");          // the quotation of the register is Georgian: it is not shown in ru / en
      infoLine(body, L.infoRegister);
      if (lang !== "ka" && nmInfo.src === "ai" && L.trNote) infoLine(body, L.trNote);
      appendPassport(body, p.id);
      photoCredits(body, p);
    }), { id: p.id, name: shownName || p.name, reg: p.reg, link: String(p.id) });
    addPhotoLink(el, "mon:" + p.id, !p.ph);
    el.dataset.obj = String(p.id);
    setObjParam(p.id, showPopup(CARD_WIDTH, lngLat, el));
    addNamesakeTo(el, "M" + p.id);
  }

  function goOffline() {
    if (baseOffline) return;
    baseOffline = true;
    baseStyle = offlineStyle();
    map.setStyle(baseStyle);
    const n = document.createElement("div");
    n.id = "basenote";
    n.textContent = t().baseOff;
    document.getElementById("map").parentNode.appendChild(n);
  }
  setTimeout(() => { if (!mapLoaded && typeof baseStyle !== "object") goOffline(); }, 8000);
  map.on("error", (e) => { if (!mapLoaded && !e.sourceId && typeof baseStyle !== "object") goOffline(); });
  // loading plank: until the data and the first plan are drawn the screen says "loading"; a small one shows while a heavy plan comes in later
  let dataReady = false, loadKey = "loadMap", loadTimer = 0;
  function setLoading(key, mini) {
    const el = $("loading");
    if (!el) return;
    loadKey = key;
    el.className = mini ? "mini" : "";
    $("loadingTxt").textContent = t()[key];
    el.hidden = false;
    clearTimeout(loadTimer);
    loadTimer = setTimeout(() => {                    // safety: a small plank just goes away; the big one turns into a hint to reload
      if (mini) hideLoading();
      else { loadKey = "loadFail"; $("loadingTxt").textContent = t().loadFail; }
    }, 45000);
  }
  function hideLoading() {
    const el = $("loading");
    if (el) el.hidden = true;
    clearTimeout(loadTimer);
  }
  // version and the log of changes: the button shows the version from the small data/version.json (made by tools/build_version.py from the first entry of the log: the log itself is 180 KB and is
  // loaded only when the button is pressed, so it does not weigh on the first screen); the button opens the log in the modal window
  let changelog = null, curVersion = null;
  async function loadChangelog() {
    try { curVersion = (await getJSON("data/version.json", 1)).version; } catch (e) { curVersion = null; }
    updateVersionBtn();
  }
  function updateVersionBtn() {
    const b = $("btnVersion");
    if (!b) return;
    b.textContent = curVersion ? "v" + curVersion.replace(/\.0$/, "") : "v?";
    b.title = t().chgTitle;
    b.setAttribute("aria-label", t().chgTitle);
  }
  async function showChangelog() {
    if ($("aboutModal") && !$("aboutModal").hidden) $("aboutModal").hidden = true;
    reopenInfo = () => showChangelog();
    if (!changelog) { try { changelog = await getJSON("data/changelog.json", 1); } catch (e) { changelog = null; } }
    const L = t();
    openInfo((body) => {
      $("imTitle").textContent = L.chgTitle;
      if (!changelog || !changelog.length) { infoLine(body, L.chgFail); return; }
      for (const r of changelog) {
        infoLine(body, "v" + r.version + " \u00B7 " + r.date.split("-").reverse().join("."), "chg-h");
        if (r.note) infoLine(body, r.note[lang] || r.note.en);
        for (const [kind, label] of [["new", L.chgNew], ["fix", L.chgFix]]) {
          const its = r.items.filter((x) => x.t === kind);
          if (!its.length) continue;
          infoLine(body, label + ":", "small");
          for (const x of its) infoLine(body, "\u2022 " + (x[lang] || x.en), "small chg-i");
        }
      }
    });
  }
  $("btnVersion").addEventListener("click", showChangelog);
  $("pagesSel").addEventListener("change", (e) => {
    const val = e.target.value;
    if (val === "./") return;
    const dest = val + "?lang=" + lang;
    let moved = false;
    const go = () => { if (!moved) { moved = true; location.href = dest; } };
    try {
      const done = setTimeout(go, 150);
      map.once("render", () => {
        clearTimeout(done);
        try {
          const c = map.getCanvas();
          if (c) sessionStorage.setItem("map-handoff", JSON.stringify({ img: c.toDataURL("image/jpeg", 0.55), ts: Date.now() }));
        } catch (err) {}
        go();
      });
      if (map.triggerRepaint) map.triggerRepaint();
    } catch (err) { go(); }
  });

  // the labels of the page at once, before the data are there (applyLang does the whole job later)
  try {
    document.title = t().title;
    $("title").textContent = t().title;
    syncLangUi();
    document.querySelectorAll("[data-i]").forEach((el) => { if (typeof t()[el.dataset.i] === "string") el.textContent = t()[el.dataset.i]; });
  } catch (e) { /* applyLang will do it */ }
  setLoading("loadMap");
  prefetchJSON(["education", "plans", "monuments", "city_area", "views", "names_i18n", "urban", "water", "transport", "transport_events", "history_events", "population", "science", "religious", "street_names", "street_geom", "admin", "admin_old", "districts", "district_history", "settlements", "lost"].map((n) => "data/" + n + ".json"));

  // the lazy layers (places, monuments, plaques, modernism) are loaded when their box is ticked or the search is opened; here they are loaded quietly when the first screen is drawn and the browser is idle (not on a slow
  // connection or with the data saver), so that the search finds their objects at once. The tests (?e2e) keep them lazy, ?idleload=1 switches this on for the test of this very thing.
  map.once("idle", () => {
    const hs = $("handoffShot");
    if (hs) { hs.classList.add("fade"); setTimeout(() => hs.remove(), 260); }
    const q = new URLSearchParams(location.search), cn = navigator.connection || {};
    const fast = !(q.has("noidle") || cn.saveData || /^(slow-2g|2g|3g)$/.test(cn.effectiveType || ""));
    ensureRulers();
    if ((q.has("e2e") && !q.has("idleload")) || !fast) return;
    const go = () => { ensureCatalog(); ensurePlaces(); ensureMtskheta(); mpLoad("mon"); mpLoad("plq"); mpLoad("mod"); };
    if (window.requestIdleCallback) requestIdleCallback(go, { timeout: 6000 }); else setTimeout(go, 3000);
  });
  function hideModernBasemap() {
    const layers = (map.getStyle && map.getStyle() && map.getStyle().layers) || [];
    for (const l of layers) {
      const sl = l["source-layer"] || "";
      if (sl === "building" || sl === "poi" || /^(building|poi_)/.test(l.id)) {
        try { if (map.getLayoutProperty(l.id, "visibility") !== "none") map.setLayoutProperty(l.id, "visibility", "none"); } catch (e) {}
      }
    }
  }
  map.on("styledata", hideModernBasemap);
  map.on("load", async () => {
    mapLoaded = true;
    baseSources = new Set(Object.keys(map.getStyle().sources));
    hideModernBasemap();
    if (baseOffline && !document.getElementById("basenote")) {
      const n = document.createElement("div");
      n.id = "basenote";
      n.textContent = t().baseOff;
      document.getElementById("map").parentNode.appendChild(n);
    }
    // one failed file (after the retries of getJSON) must not stop the whole start: the plans or the 1894 objects stay empty, the rest of the map comes up
    const [plR, monR] = await Promise.allSettled([
      getJSON("data/plans.json"),
      getJSON("data/monuments.json"),
    ]);
    if (plR.status === "rejected") console.error("plans", plR.reason && plR.reason.message);
    if (monR.status === "rejected") console.error("monuments", monR.reason && monR.reason.message);
    const pl = plR.status === "fulfilled" ? plR.value : [], mon = monR.status === "fulfilled" ? monR.value : { type: "FeatureCollection", features: [] };
    plans = pl;
    fillPlanSelectors();
    // one automatic second try for a file that failed after the retries of getJSON: the plans come back through buildTicks/update (their layers are made on demand, never twice), the 1894 objects through the source
    const retryLater = (file, apply) => setTimeout(() => getJSON(file, 2).then(apply).catch((e) => console.error("retry", file, e && e.message)), 8000);
    if (plR.status === "rejected") retryLater("data/plans.json", (p) => { plans = p; fillPlanSelectors(); buildTicks(); update(); });
    try { areas = (await getJSON("data/city_area.json")).areas; } catch (e) { areas = []; }
    try { views = await getJSON("data/views.json"); } catch (e) { views = []; }
    try { if (window.GeoTr) window.GeoTr.setDict(await getJSON("data/names_i18n.json", 1)); } catch (e) { /* not produced yet: names stay Georgian */ }
    const setMonuments = (m) => {
      const feats = [];
      monAllById = new Map(); undated = 0;
      for (const f of m.features) {
        const p = f.properties;
        monAllById.set(String(p.id), f);
        if (typeof p.ye !== "number") { undated++; continue; }
        p.coarse = COARSE.has(p.prec);
        feats.push(f);
      }
      monuments = { type: "FeatureCollection", features: feats };
      const regCounts = new Map();
      const ENSEMBLE_REGS = new Set(["1564; 1565", "2446", "2520", "3878", "4135", "4176", "4955"]);
      for (const f of feats) {
        const r = f.properties && f.properties.reg != null ? String(f.properties.reg).trim() : "";
        if (r && !f.properties.dup && !ENSEMBLE_REGS.has(r)) regCounts.set(r, (regCounts.get(r) || 0) + 1);
      }
      sharedCollisionRegs = new Set([...regCounts.entries()].filter(([, n]) => n > 1).map(([r]) => r));
    };
    setMonuments(mon);
    if (monR.status === "rejected") retryLater("data/monuments.json", (m) => {
      setMonuments(m);
      searchIndex = null;
      const src = map.getSource("mon");
      if (src) setOverlayData(src, monuments);
      update();
      if (!$("search").hidden) renderSearch();
      const oid = new URLSearchParams(location.search).get("o");
      if (dataReady && !openPop && $("infoModal").hidden && oid && objectRef(oid).startsWith("o:")) openLinked(objectRef(oid));
    });

    let urban = { type: "FeatureCollection", features: [] };
    try { urban = await getJSON("data/urban.json"); } catch (e) {}
    for (const f of urban.features) {
      const s = f.properties.snap;
      if (!urbanMeta[s]) urbanMeta[s] = { src: f.properties.src, partial: false, acc: 0 };
      if (f.properties.partial) urbanMeta[s].partial = true;
      if (f.properties.acc) urbanMeta[s].acc = Math.max(urbanMeta[s].acc, f.properties.acc);
    }
    urbanSnaps = Object.keys(urbanMeta).map(Number).sort((a, b) => a - b);
    let water = { type: "FeatureCollection", features: [] };
    try { water = await getJSON("data/water.json"); } catch (e) {}
    map.addSource("water", { type: "geojson", data: water });
    // before the reservoir: a land-coloured cover over its modern outline (the basemap draws today's water)
    map.addLayer({ id: "res-cover", type: "fill", source: "water", filter: ["==", ["get", "t"], "res"], layout: { visibility: "none" },
                   paint: { "fill-color": "#e6e4da", "fill-opacity": 0.95 } });
    map.addLayer({ id: "res-line", type: "line", source: "water", filter: ["==", ["get", "t"], "res"], layout: { visibility: "none" },
                   paint: { "line-color": "#4a86c8", "line-width": 1.5 } });
    map.addLayer({ id: "lake54-fill", type: "fill", source: "water", filter: ["==", ["get", "t"], "lake54"], layout: { visibility: "none" },
                   paint: { "fill-color": "#7db0ea", "fill-opacity": 0.85, "fill-outline-color": "#3b78bd" } });
    const POINT_LAYERS = ["mon", "mon-ico", "rel-pt", "sci-pt", "edu-pt", "mus-pt", "c94-pt", "lost-dot", "settle-dot", "mod-pt", "mon-pt", "plq-pt", "places-pt", "battle-pt", "mt-pt"];
    for (const id of ["res-cover", "lake54-fill"]) {
      onLayerClick(id, (e) => {
        const exact = POINT_LAYERS.filter((lid) => map.getLayer(lid));
        if (exact.length && visibleFeatures(e.point, e.point, exact).length) return;
        if (!claimClick(e)) return;
        if (e.features && e.features[0]) waterPopup(e.features[0].properties, e.lngLat);
      });
      map.on("mouseenter", id, () => { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", id, () => { map.getCanvas().style.cursor = ""; });
    }
    /* the density layer is added on demand (ensureDensity), the first time the box is ticked in a year from 2015 */
    try {                                            // transport: metro, railway, funicular, avenues, bridges (dates from Wikipedia, see sources)
      const tr = await getJSON("data/transport.json", 2);
      trStations = tr.features.filter((f) => f.properties.kind === "metro_station");
      map.addSource("transport", { type: "geojson", data: tr });
      const metroColor = ["match", ["get", "line"], "2", "#2f9e44", "#e03131"];     // line 1 (Akhmeteli-Varketili) red, line 2 (Saburtalo) green
      const kindColor = ["match", ["get", "kind"], "metro_line", metroColor, "railway", "#343a40", "avenue", "#f08c00", "road", "#e8a33d", "bridge", "#1c7ed6", "tram", "#5a2d0c", "#495057"];
      // the signs follow the topographic maps (conditional signs for the maps 1:25000-1:100000, 1983, tables 14 and 15): the avenue is a road with a dark casing and an orange fill (sign 106),
      // the railway a solid dark line (90), the tram the thinnest line with cross ticks (94), the funicular a thin line of long dashes (95.2), the cable car dashes and dots (95.1),
      // the metro station a circle with the letter M (103). The tram drawn from the route lists (street along its whole length) is paler than the lines read from the plan of 1913 ("prec").
      const trAlpha = ["case", ["all", ["==", ["get", "kind"], "tram"], ["!", ["has", "prec"]]], 0.5, 0.92];
      const LINE = ["!=", ["geometry-type"], "Point"], POINT = ["==", ["geometry-type"], "Point"];
      const add = (id, type, filter, layout, paint) => map.addLayer({ id, type, source: "transport", filter, layout: { visibility: "none", ...layout }, paint });
      add("tr-casing", "line", LINE, { "line-cap": "round" }, { "line-color": "#3d2b10", "line-width": 5.5 });
      add("tr-line", "line", LINE, { "line-cap": "round" }, { "line-color": kindColor, "line-width": ["match", ["get", "kind"], "railway", 2, "avenue", 3, "road", 2.2, "tram", 1.3, 3.5], "line-offset": ["match", ["get", "kind"], "tram", 4, 0], "line-opacity": trAlpha });
      add("tr-ticks", "line", LINE, { "line-cap": "butt" }, { "line-color": "#5a2d0c", "line-width": 5, "line-offset": 4, "line-dasharray": [0.25, 1.1], "line-opacity": trAlpha });
      add("tr-pt", "circle", POINT, {}, { "circle-radius": 7, "circle-color": "#fff", "circle-stroke-color": ["match", ["get", "kind"], "railway", "#343a40", metroColor], "circle-stroke-width": 2 });
      add("tr-pt-m", "symbol", POINT, { "text-field": ["match", ["get", "kind"], "railway", "", "M"], "text-font": ["Noto Sans Bold"], "text-size": 10, "text-allow-overlap": true, "text-ignore-placement": true }, { "text-color": metroColor });
      add("tr-funic", "line", LINE, { "line-cap": "butt" }, { "line-color": "#7048e8", "line-width": 2.2, "line-dasharray": [5, 1.2] });
      add("tr-cable", "line", LINE, { "line-cap": "butt" }, { "line-color": "#7048e8", "line-width": 2.4, "line-dasharray": [3, 1.2, 0.5, 1.2] });
      for (const id of TR_IDS.filter((x) => x !== "tr-casing" && x !== "tr-ticks" && x !== "tr-pt-m")) {
        map.on("mouseenter", id, () => { map.getCanvas().style.cursor = "pointer"; });
        map.on("mouseleave", id, () => { map.getCanvas().style.cursor = ""; });
      }
      // one click handler for all transport: the lines lie on one another (the tram is drawn 4 px beside the street, an avenue, a bridge and a railway can run along it), so
      // the object of the highest rank within a few pixels is taken: a tram before a metro line, a bridge before an avenue (found out 2026-11-19: on Chavchavadze Avenue the avenue took the click)
      const TR_PRIO = ["tram", "metro_station", "metro_line", "funicular", "cablecar", "railway", "bridge", "avenue", "road"];
      map.on("click", (e) => {
        if (e.originalEvent && e.originalEvent._ttHit) return;
        const near = (r) => [[e.point.x - r, e.point.y - r], [e.point.x + r, e.point.y + r]];
        const trIds = ["tr-line", "tr-pt", "tr-funic", "tr-cable"].filter((id) => map.getLayer(id));
        const hits = visibleFeatures(e.point, near(5), trIds);
        if (!hits.length) return;
        const exact = POINT_LAYERS.filter((id) => map.getLayer(id));
        if (exact.length && visibleFeatures(e.point, e.point, exact).length) return;      // a point object right under the click has its own card
        if (!visibleFeatures(e.point, e.point, trIds).length && visibleFeatures(e.point, e.point, ["hist-quarters-fill"]).length) return;
        if (!claimClick(e)) return;
        const rank = (f) => { const i = TR_PRIO.indexOf(f.properties.kind); return i < 0 ? 99 : i; };
        hits.sort((x, y) => (((y.geometry && y.geometry.type) === "Point") - ((x.geometry && x.geometry.type) === "Point")) || (rank(x) - rank(y)));
        if (e.originalEvent) e.originalEvent.__trHit = true;
        transportPopup(hits[0].properties, e.lngLat);
      });
    } catch (e) { /* no transport layer */ }
    try { trEvents = (await getJSON("data/transport_events.json", 2)).events; } catch (e) { trEvents = []; }
    try { histEvents = (await getJSON("data/history_events.json", 2)).events; buildEvMarks(); addBattleMap(); } catch (e) { histEvents = []; }
    try { popData = await getJSON("data/population.json", 2); updatePop(); } catch (e) { popData = null; }
    try { science = await getJSON("data/science.json", 1); addScience(); } catch (e) { console.error("science", e && e.message); science = []; }
    try { education = await getJSON("data/education.json", 1); addEducation(); } catch (e) { console.error("education", e && e.message); education = []; }
    try {
      museums = await getJSON("data/museums.json", 1);
      searchIndex = null;
      addMuseums();
      if (!$("search").hidden) renderSearch();
    } catch (e) { console.error("museums", e && e.message); museums = []; }
    try { religious = await getJSON("data/religious.json", 1); addReligious(); loadReligiousOsm(); } catch (e) { console.error("religious", e && e.message); religious = []; }
    if (layerOn("showThmTravelers")) ensureC94();
    try { stNames = (await getJSON("data/street_names.json", 2)).streets; stGeom = await getJSON("data/street_geom.json", 2); addStLabelsLayer(); updateStNames(); } catch (e) { stNames = []; }
    let admin = { type: "FeatureCollection", features: [] };
    try { admin = await getJSON("data/admin.json"); } catch (e) {}
    map.addSource("admin", { type: "geojson", data: admin });
    map.addLayer({ id: "admin-line", type: "line", source: "admin",
                   paint: { "line-color": "#2b2b2b", "line-width": 1.6, "line-dasharray": [6, 3], "line-opacity": 0.8 } });
    let adminOld = { type: "FeatureCollection", features: [] };
    try { adminOld = await getJSON("data/admin_old.json"); } catch (e) {}
    map.addSource("admin-old", { type: "geojson", data: adminOld });
    map.addLayer({ id: "admin-old-line", type: "line", source: "admin-old", layout: { visibility: "none" },
                   paint: { "line-color": "#777777", "line-width": 1.6, "line-dasharray": [2, 2] } });
    let districts = { type: "FeatureCollection", features: [] };
    try { districts = await getJSON("data/districts.json"); } catch (e) {}
    distModern = districts.features.filter((f) => f.geometry.type === "Point").map((f) => f.properties);
    try { distHist = await getJSON("data/district_history.json"); } catch (e) {}
    map.addSource("districts", { type: "geojson", data: districts });
    map.addLayer({ id: "districts-line", type: "line", source: "districts", filter: ["!=", ["geometry-type"], "Point"],
                   paint: { "line-color": "#555555", "line-width": 1, "line-opacity": 0.7 } });
    map.addLayer({ id: "districts-label", type: "symbol", source: "districts", filter: ["==", ["geometry-type"], "Point"],
                   layout: { "text-field": ["get", "name_" + lang], "text-font": ["Noto Sans Regular"], "text-size": 13 },
                   paint: { "text-color": "#333333", "text-halo-color": "#ffffffcc", "text-halo-width": 1.5 } });
    let hqLoaded = false, hqLoading = false;
    window.ensureHistQuarters = async () => {
      if (hqLoaded || hqLoading) return;
      hqLoading = true;
      try {
        const hq = await getJSON("data/historical_districts.json");
        if (!map.getSource("hist-quarters")) {
          map.addSource("hist-quarters", { type: "geojson", data: hq });
          map.addLayer({ id: "hist-quarters-fill", type: "fill", source: "hist-quarters", filter: ["all", ["==", ["geometry-type"], "Polygon"], ["<=", ["coalesce", ["get", "y0"], -10000], year]],
                         layout: { visibility: layerOn("showHistQuarters") ? "visible" : "none" },
                         paint: { "fill-color": "#b45309", "fill-opacity": 0.12 } });
          map.addLayer({ id: "hist-quarters-line", type: "line", source: "hist-quarters", filter: ["all", ["==", ["geometry-type"], "Polygon"], ["<=", ["coalesce", ["get", "y0"], -10000], year]],
                         layout: { visibility: layerOn("showHistQuarters") ? "visible" : "none" },
                         paint: { "line-color": "#92400e", "line-width": 1.6, "line-dasharray": [3, 2] } });
          map.addLayer({ id: "hist-quarters-label", type: "symbol", source: "hist-quarters", filter: ["all", ["==", ["geometry-type"], "Point"], ["<=", ["coalesce", ["get", "y0"], -10000], year]],
                         layout: { "text-field": ["get", "name_" + lang], "text-font": ["Noto Sans Regular"], "text-size": 13, visibility: layerOn("showHistQuarters") ? "visible" : "none" },
                         paint: { "text-color": "#78350f", "text-halo-color": "#ffffffdd", "text-halo-width": 1.6 } });
          map.on("mouseenter", "hist-quarters-fill", () => { map.getCanvas().style.cursor = "pointer"; });
          map.on("mouseleave", "hist-quarters-fill", () => { map.getCanvas().style.cursor = ""; });
          map.on("click", "hist-quarters-fill", (e) => {
            const ptL = POINT_LAYERS.filter((id) => map.getLayer(id));
            if ((ptL.length && visibleFeatures(e.point, e.point, ptL).length) || !claimClick(e)) return;
            const f = e.features && e.features[0];
            if (!f) return;
            const p = f.properties || {};
            let phases = [];
            try { phases = typeof p.phases === "string" ? JSON.parse(p.phases) : (p.phases || []); } catch (err) {}
            const renderHq = () => {
              reopenPopup = renderHq;
              const nm = p["name_" + lang] || p.name_ru || p.name_en || "";
              const desc = p["desc_" + lang] || p.desc_ru || p.desc_en || "";
              const per = p["period_" + lang] || p.period;
              const { el: popEl, addBlock, addPhases } = createCard({
                category: t().showHistQuarters,
                catColor: CAT_COLOR.hq,
                title: nm,
                subtitle: per || "",
              });
              if (desc) addBlock(desc);
              addPhases(phases, lang, t().hqPhases || "Chronology");
              if (p.source) {
                const s = addBlock("", "src");
                const b = document.createElement("b"); b.textContent = p.source;
                s.append(b, p.quote ? ": «" + p.quote + "»" : "");
              }
              addBlock(t().histQuartersNote, "small k");
              if (phases.length) {
                const showPh = () => {
                  reopenInfo = showPh;
                  const nmL = p["name_" + lang] || p.name_ru || p.name_en || "";
                  const descL = p["desc_" + lang] || p.desc_ru || p.desc_en || "";
                  openInfo((body) => {
                    infoLine(body, descL);
                    infoLine(body, (t().hqPhases || "Chronology") + ":", "small");
                    for (const ph of phases) {
                      const txt = (ph.y ? ph.y + " · " : "") + (ph[lang] || ph.ru || ph.en || "");
                      infoLine(body, "• " + txt + (ph.src ? " (" + ph.src + ")" : ""));
                    }
                  }, false, nmL);
                };
                const ab = document.createElement("div"); ab.className = "actions";
                const a = document.createElement("a"); a.href = "#"; a.className = "fb"; a.textContent = t().infoBtn;
                a.addEventListener("click", (ev) => { ev.preventDefault(); showPh(); });
                ab.appendChild(a);
                popEl.appendChild(ab);
              }
              showPopup(CARD_WIDTH, e.lngLat, popEl);
            };
            renderHq();
          });
        }
        hqLoaded = true;
      } catch (e) {} finally { hqLoading = false; }
    };
    let settle = { type: "FeatureCollection", features: [] };
    try { settle = await getJSON("data/settlements.json"); } catch (e) {}
    map.addSource("settle", { type: "geojson", data: settle });
    map.addLayer({ id: "settle-dot", type: "circle", source: "settle",
                   paint: { "circle-radius": 5, "circle-stroke-width": 1.5, "circle-stroke-color": "#ffffff",
                            "circle-color": "#888888" } });
    map.addLayer({ id: "settle-label", type: "symbol", source: "settle",
                   layout: { "text-field": ["get", "name_" + lang], "text-font": ["Noto Sans Regular"], "text-size": 12, "text-offset": [0, 1.1], "text-anchor": "top", "text-optional": true },
                   paint: { "text-color": "#222222", "text-halo-color": "#ffffffdd", "text-halo-width": 1.4 } });
    onLayerClick("settle-dot", (e) => { if (!claimClick(e)) return; if (e.features && e.features[0]) settlePopup(e.features[0].properties, e.lngLat); });
    map.on("mouseenter", "settle-dot", () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "settle-dot", () => { map.getCanvas().style.cursor = ""; });
    let lost = { type: "FeatureCollection", features: [] };
    try { lost = await getJSON("data/lost.json"); } catch (e) {}
    lostFeats = (lost.features || []).map((f, i) => ({ ...f, properties: { ...f.properties, _idx: i, _lid: String(f.id) } }));
    if (!map.hasImage("lost-stand")) map.addImage("lost-stand", makeMapIcon("lost", "#8b5a2b"), { pixelRatio: 2 });
    if (!map.hasImage("lost-gone")) map.addImage("lost-gone", makeMapIcon("lost", "#999999"), { pixelRatio: 2 });
    map.addSource("lost", { type: "geojson", data: { type: "FeatureCollection", features: lostFeats } });
    map.addLayer({ id: "lost-dot", type: "symbol", source: "lost",
                   layout: { "icon-image": "lost-stand", "icon-size": ["interpolate", ["linear"], ["zoom"], 10, 0.85, 15, 1.15, 18, 1.4], "icon-allow-overlap": true },
                   paint: { "icon-opacity": 0.9 } });
    onLayerClick("lost-dot", (e) => { if (!claimClick(e)) return; if (e.features && e.features[0]) lostPopup(e.features[0].properties, e.lngLat); });
    map.on("mouseenter", "lost-dot", () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "lost-dot", () => { map.getCanvas().style.cursor = ""; });
    map.addSource("urban", { type: "geojson", data: urban });
    map.addLayer({ id: "urban-fill", type: "fill", source: "urban",
                   paint: { "fill-color": "#b4412c", "fill-opacity": ["case", ["==", ["get", "kind"], "other"], 0.05, ["==", ["get", "src"], "approx"], 0.08, 0.12] } });
    map.addLayer({ id: "urban-line", type: "line", source: "urban",
                   paint: { "line-color": "#b4412c", "line-width": 2, "line-opacity": ["case", ["==", ["get", "kind"], "other"], 0.5, 1] } });
    map.addLayer({ id: "urban-line-approx", type: "line", source: "urban",
                   paint: { "line-color": "#b4412c", "line-width": 2.5, "line-dasharray": [3, 2] } });

    for (const f of monuments.features) {
      const p = f.properties;
      if (p.cls === "archaeology") p.ico = /სამაროვანი|ყორღანი/.test(p.name || "") ? "reg-cem" : "reg-arch";
      else if (p.cls === "garden") p.ico = "reg-garden";
      else if (/საფლავ/.test(p.name || "")) p.ico = "reg-cem";
      else if (p.fn === "religious") {
        const nm = p.name || "";
        if (/ჯამე|მეჩეთ/i.test(nm)) p.ico = "reg-mus";
        else if (/სინაგოგ/i.test(nm)) p.ico = "reg-jew";
        else if (/კათოლიკ/i.test(nm)) p.ico = "reg-cath";
        else if (/ლუთერ/i.test(nm)) p.ico = "reg-luth";
        else p.ico = "reg-rel";
      }
      else if (p.fn === "memorial") p.ico = "reg-mem";
    }
    if (!map.hasImage("reg-cem")) map.addImage("reg-cem", makeMapIcon("cem", "#6c4a2e"), { pixelRatio: 2 });
    if (!map.hasImage("reg-arch")) map.addImage("reg-arch", makeMapIcon("arch", "#9c4221"), { pixelRatio: 2 });
    if (!map.hasImage("reg-garden")) map.addImage("reg-garden", makeMapIcon("leaf", "#2b8a3e"), { pixelRatio: 2 });
    if (!map.hasImage("reg-rel")) map.addImage("reg-rel", makeMapIcon("ortho", "#b8860b"), { pixelRatio: 2 });
    if (!map.hasImage("reg-mus")) map.addImage("reg-mus", makeMapIcon("mus", "#087f5b"), { pixelRatio: 2 });
    if (!map.hasImage("reg-jew")) map.addImage("reg-jew", makeMapIcon("jew", "#2f9e44"), { pixelRatio: 2 });
    if (!map.hasImage("reg-cath")) map.addImage("reg-cath", makeMapIcon("cath", "#1971c2"), { pixelRatio: 2 });
    if (!map.hasImage("reg-luth")) map.addImage("reg-luth", makeMapIcon("cross", "#868e96"), { pixelRatio: 2 });
    if (!map.hasImage("reg-mem")) map.addImage("reg-mem", makeMapIcon("mon", "#1864ab"), { pixelRatio: 2 });
    map.addSource("mon", { type: "geojson", data: monuments });
    map.addLayer({
      id: "mon", type: "circle", source: "mon", filter: ["!", ["has", "ico"]],
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, ["case", ["get", "national"], 4, 2], 15, ["case", ["get", "national"], 8, 5], 18, ["case", ["get", "national"], 11, 8]],
        "circle-color": getCss("--old"),
        "circle-opacity": ["case", ["get", "coarse"], 0.45, 0.9],
        "circle-stroke-width": ["case", ["get", "coarse"], 1.2, 0.8],
        "circle-stroke-color": ["case", ["get", "coarse"], getCss("--old"), "#ffffff"],
      },
    });
    map.addLayer({
      id: "mon-ico", type: "symbol", source: "mon", filter: ["has", "ico"],
      layout: { "icon-image": ["get", "ico"], "icon-size": ["interpolate", ["linear"], ["zoom"], 11, 0.85, 17, 1.25], "icon-allow-overlap": true },
      paint: { "icon-opacity": ["case", ["get", "coarse"], 0.6, 0.95] },
    });
    map.addLayer({
      id: "mon-ruin", type: "circle", source: "mon", filter: ["==", ["get", "ruin"], true],
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 4, 15, 9, 18, 13],
        "circle-color": "rgba(0,0,0,0)", "circle-stroke-width": 2, "circle-stroke-color": "#555555",
      },
    }, "mon");
    map.addLayer({                                               // "photo hunt": a ring around every register object that has no photo (only where the photo form is on)
      id: "nophoto", type: "circle", source: "mon", layout: { visibility: "none" }, filter: ["!", ["has", "ph"]],
      paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 6, 15, 12, 18, 17], "circle-color": "rgba(0,0,0,0)", "circle-stroke-width": 2.5, "circle-stroke-color": "#f76707", "circle-stroke-opacity": 0.95 },
    }, "mon-ruin");
    const onMonClick = (e) => {
      if (!e.features || !e.features[0]) return;
      if (picker) {                                                              // "tap the object" after a photo was shared from the phone (pwa.js)
        const p = e.features[0].properties, g = e.features[0].geometry.coordinates;
        let nm = p.name || "";
        try { if (window.GeoTr) nm = window.GeoTr.nameInfo(p.name, lang, p.wp).text || nm; } catch (er) {}
        const cb = picker; picker = null; restorePickerBoxes(); cb({ obj: "mon:" + p.id, name: nm, lang, lat: g[1], lon: g[0] });
        return;
      }
      const own = ["mod-pt", "places-pt", "mon-pt", "plq-pt", "edu-pt", "sci-pt", "mus-pt", "rel-pt", "battle-pt", "mt-pt"].filter((id) => map.getLayer(id) && map.getLayoutProperty(id, "visibility") === "visible");
      if (own.length && visibleFeatures(e.point, e.point, own).length) return;      // a point of a layer that is switched on (modernism, local names, monuments, plaques) under the click has its own card (two cards at one place are not opened)
      if (!claimClick(e)) return;
      const box = [[e.point.x - 10, e.point.y - 10], [e.point.x + 10, e.point.y + 10]];
      const raw = visibleFeatures(e.point, box, ["mon", "mon-ico"].filter((id) => map.getLayer(id)));
      const seen = new Set(), hits = [];
      for (const f of (raw.length ? raw : (e.features || []))) {
        const pr = f.properties;
        if (!pr || seen.has(pr.id)) continue;
        seen.add(pr.id);
        hits.push(pr);
      }
      if (hits.length <= 1) return popup((hits[0] || e.features[0].properties), e.lngLat);
      const renderMonPick = () => {
        reopenPopup = renderMonPick;
        const L = t(), el = document.createElement("div"); el.className = "pop";
        const h3 = document.createElement("h3"); h3.textContent = `${L.monument || "Objects"} (${hits.length})`;
        el.appendChild(h3);
        for (const pr of hits) {
          const nm = window.GeoTr ? (window.GeoTr.nameInfo(pr.name, lang, pr.wp).text || pr.name) : pr.name;
          const label = (nm || pr.id) + (pr.address ? " — " + (window.GeoTr ? window.GeoTr.address(pr.address, lang) : pr.address) : "") + (pr.ye ? ` (${pr.ye})` : "");
          el.appendChild(makePickItem(label, () => popup(pr, e.lngLat)));
        }
        actions(el, null, { id: hits[0].id, name: hits[0].name, reg: hits[0].reg, link: String(hits[0].id) });
        showPopup(PICK_WIDTH, e.lngLat, el);
      };
      renderMonPick();
    };
    for (const lid of ["mon", "mon-ico"]) {
      onLayerClick(lid, onMonClick);
      map.on("mouseenter", lid, () => { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", lid, () => { map.getCanvas().style.cursor = ""; });
    }

    for (const id of ["stl-line", "stl-pt", "c94-pt", "c94-lb"]) if (map.getLayer(id)) map.moveLayer(id);   // overlays (old street names, 1894 objects) above the old plans
    buildTicks(); buildEpochBand();
    applyLang();
    try {                                              // a link with ?o=<id> opens that object card
      const u = new URL(location.href);
      const oid = u.searchParams.get("o");
      if (oid && /^(?:\d+$|[a-z]{1,3}:)/.test(oid)) openLinked(objectRef(oid));
      if (initGuideSlug) openGuide(initGuideSlug, false);
    } catch (e) {}
    dataReady = true;
    loadChangelog();
    maybeWelcome();
    if (map.loaded()) hideLoading(); else map.once("idle", hideLoading);
  });

  window.addEventListener("hashchange", () => {
    if ((location.hash || "").startsWith("#guide=")) {
      openGuide(decodeURIComponent(location.hash.slice(7)), false);
      return;
    }
    const hy = parseInt((location.hash || "").slice(1), 10);
    if (hy >= MIN && hy <= MAX && hy !== year) { year = hy; update(); }
  });
  $("slider").addEventListener("input", (e) => { const y = v2y(+e.target.value); if (y !== year) { year = y; sliding = true; try { update(); } finally { sliding = false; } } });
  for (const id of ["showPlan", "showStLabels", "roadLabels", "showRel", "showSci", "showEdu", "showMus", "showBattleMap", "showBnd", "showAdmin", "showDistricts", "showHistQuarters", "showSettle", "showWater", "showDensity", "showTrMetro", "showTrTram", "showTrRail", "showTrRoad", "showTrCable", "showStreets", "showSwipe", "showHere", "showLost", "showGhost", "showResid", "showPublic", "showDef", "showOtherB", "showNoPhoto"]) $(id).addEventListener("change", update);
  $("op").addEventListener("input", (e) => {
    $("opv").textContent = e.target.value + "%";
    if ($("sbOp")) $("sbOp").value = e.target.value;
    if ($("sbOpv")) $("sbOpv").textContent = e.target.value + "%";
    for (const p of plans) if (map.getLayer("plan-" + p.id)) map.setPaintProperty("plan-" + p.id, "raster-opacity", planOpacity());
    if (map.getLayer("topo")) map.setPaintProperty("topo", "raster-opacity", topoOpacity());
  });
  // ---- the panel "Filters and layers": all / none of the types, a hint for an empty choice, "Reset filters"
  // The defaults are those of the markup (checked, value, selected), except the band of rulers: the script turns it on for a wide screen (see below).
  function filterDefaults() {
    const d = {};
    for (const el of document.querySelectorAll("#filters input[type=checkbox][id]")) d[el.id] = el.defaultChecked;
    return d;
  }
  function filtersAtDefault() {
    const d = filterDefaults();
    for (const el of document.querySelectorAll("#filters input[type=checkbox][id]")) if (el.checked !== d[el.id]) return false;
    for (const el of document.querySelectorAll("#filters input[type=range]")) if (el.value !== el.defaultValue) return false;
    const sel = $("topoSel");
    if (sel && !sel.options[sel.selectedIndex].defaultSelected) return false;
    return true;
  }
  const PRESETS = {
    hist: null,
    arch: { showPlan: false, showResid: true, showPublic: true, showDef: true, showOtherB: true, showRel: true, showSci: true, showEdu: false, showMus: true, showMon: true, showPlq: true, showMod: true, showLost: false, showGhost: false, showBnd: false, showAdmin: false, showDistricts: false, showSettle: false, showWater: true, showDensity: false, roadLabels: true, showStLabels: true, showStreets: false, showPlaces: false, showBattles: false, showBattleMap: false, showTrMetro: false, showTrTram: false, showTrRail: false, showTrRoad: false, showTrCable: false },
    lost: { showPlan: true, showResid: false, showPublic: false, showDef: false, showOtherB: false, showRel: false, showSci: false, showEdu: false, showMus: false, showMon: false, showPlq: false, showMod: false, showLost: true, showGhost: true, showBnd: true, showAdmin: false, showDistricts: false, showSettle: false, showWater: true, showDensity: false, roadLabels: false, showStLabels: false, showStreets: false, showPlaces: false, showBattles: false, showBattleMap: false, showTrMetro: false, showTrTram: false, showTrRail: false, showTrRoad: false, showTrCable: false },
    trans: { showPlan: false, showResid: false, showPublic: false, showDef: false, showOtherB: false, showRel: false, showSci: false, showEdu: false, showMus: false, showMon: false, showPlq: false, showMod: false, showLost: false, showGhost: false, showBnd: false, showAdmin: true, showDistricts: true, showSettle: false, showWater: true, showDensity: false, roadLabels: true, showStLabels: true, showStreets: false, showPlaces: false, showBattles: false, showBattleMap: false, showTrMetro: true, showTrTram: true, showTrRail: true, showTrRoad: true, showTrCable: true },
    people: { showPlan: false, showResid: false, showPublic: false, showDef: false, showOtherB: false, showRel: false, showSci: false, showEdu: false, showMus: false, showMon: true, showPlq: true, showMod: false, showLost: false, showGhost: false, showBnd: false, showAdmin: false, showDistricts: false, showSettle: false, showWater: true, showDensity: false, roadLabels: true, showStLabels: true, showStreets: false, showPlaces: false, showBattles: false, showBattleMap: false, showTrMetro: false, showTrTram: false, showTrRail: false, showTrRoad: false, showTrCable: false },
  };
  function syncPresets() {
    const atDef = filtersAtDefault();
    const swOn = $("showSwipe") && $("showSwipe").checked;
    const opVal = +($("op") ? $("op").value : 65);
    for (const b of document.querySelectorAll("#fpresets button[data-preset]")) {
      const p = PRESETS[b.dataset.preset];
      const active = p === null
        ? atDef && !swOn
        : !swOn && (!p.showPlan || opVal > 0) && !$("showHistQuarters")?.checked && !activeThemes().length && Object.entries(p).every(([id, val]) => { const e = $(id); return !e || e.checked === val; });
      b.setAttribute("aria-pressed", active ? "true" : "false");
    }
  }
  function applyPreset(name) {
    const p = PRESETS[name];
    if ($("showSwipe") && $("showSwipe").checked) {
      $("showSwipe").checked = false;
      $("showSwipe").dispatchEvent(new Event("change", { bubbles: true }));
    }
    if (!p) { resetFilters(); return; }
    if (p.showPlan && $("op") && +$("op").value === 0) {
      $("op").value = $("op").defaultValue;
      $("op").dispatchEvent(new Event("input", { bubbles: true }));
    }
    for (const [id, val] of Object.entries(p)) {
      const el = $(id);
      if (!el || el.checked === val) continue;
      el.checked = val;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    for (const el of document.querySelectorAll('#filters input[type=checkbox][id="showHistQuarters"], #filters input[type=checkbox][id^="showThm"]')) {
      if (!el.checked) continue;
      el.checked = false;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    syncFilterUi();
  }
  const groupSyncs = [];
  function syncLegend(chkId, boxId) { const b = $(boxId); if (b) b.hidden = !$(chkId).checked; syncFilterUi(); }
  function syncFilterUi() {
    for (const fn of groupSyncs) fn();
    syncPresets();
    if (typeof syncSimpleBar === "function") syncSimpleBar();
    const cbAll = $("filtersClear");
    if (cbAll) cbAll.disabled = !Array.from(document.querySelectorAll("#filters input[type=checkbox][id]")).some((el) => el.checked);
    for (const sec of document.querySelectorAll("#filters details.fsec")) {
      const cnt = sec.querySelector(".cnt");
      if (!cnt) continue;
      let on = 0, all = 0;
      for (const cb of sec.querySelectorAll("input[type=checkbox]:not(.gmaster)")) {
        let off = false;
        for (let e = cb; e && e !== sec; e = e.parentElement) if (e.hidden && !e.classList.contains("gmkids")) { off = true; break; }
        if (off) continue;
        all++;
        if (cb.checked || cb.indeterminate) on++;
      }
      cnt.textContent = on + "/" + all;
    }
  }
  function resetFilters() {
    const d = filterDefaults();
    for (const el of document.querySelectorAll("#filters input[type=checkbox][id]")) {
      if (el.checked === d[el.id]) continue;
      el.checked = d[el.id];
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    for (const el of document.querySelectorAll("#filters input[type=range]")) {
      if (el.value === el.defaultValue) continue;
      el.value = el.defaultValue;
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
    const sel = $("topoSel");
    if (sel) {
      const i = Array.from(sel.options).findIndex((o) => o.defaultSelected);
      if (i >= 0 && sel.selectedIndex !== i) { sel.selectedIndex = i; sel.dispatchEvent(new Event("input", { bubbles: true })); sel.dispatchEvent(new Event("change", { bubbles: true })); }
    }
  }
  for (const b of document.querySelectorAll("#fpresets button[data-preset]")) {
    b.addEventListener("click", () => applyPreset(b.dataset.preset));
  }
  // Groups of boxes in the panel ("Register buildings by use", "Science, culture and education", "Monuments and plaques"): a master box (no id: the reset and the counters do not see it) switches all the
  // boxes of the group, is half-ticked when only some are on and follows them; the arrow opens the list. The boxes keep their ids, so nothing else in the code or in the links changes.
  for (const g of document.querySelectorAll("#filters .gm")) {
    const master = g.querySelector(".gmaster"), kids = [...g.querySelectorAll(".gmkids input[type=checkbox][id]")].filter((k) => !k.closest(".sub2"));
    const sync = () => { const n = kids.filter((k) => k.checked).length; master.checked = n === kids.length; master.indeterminate = n > 0 && n < kids.length; };
    master.addEventListener("change", () => {
      const on = master.checked;                                      // taken once: every box that is switched makes the master half-ticked again (sync), the next box must still get the same state
      for (const k of kids) if (k.checked !== on) { k.checked = on; k.dispatchEvent(new Event("change", { bubbles: true })); }
      sync();
    });
    for (const k of kids) k.addEventListener("change", sync);
    const tg = g.querySelector(".gmtoggle"), box = g.querySelector(".gmkids");
    tg.addEventListener("click", () => { box.hidden = !box.hidden; tg.setAttribute("aria-expanded", String(!box.hidden)); tg.textContent = box.hidden ? "▸" : "▾"; });
    groupSyncs.push(sync);
    sync();
    if (new URLSearchParams(location.search).has("e2e") && !new URLSearchParams(location.search).has("groups")) tg.click();       // the tests of the layers work with the boxes: the groups are open there (?groups=1 keeps them closed, as for a visitor)
  }
  function clearAllFilters() {
    for (const el of document.querySelectorAll("#filters input[type=checkbox][id]")) {
      if (!el.checked) continue;
      el.checked = false;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    syncFilterUi();
  }
  $("filtersClear").addEventListener("click", clearAllFilters);
  for (const sec of document.querySelectorAll("#filters details.fsec")) {
    const id = sec.dataset.sec;
    if (id in secState) sec.open = !!secState[id];
    else if (window.innerWidth <= 900) sec.open = id === "f-base";
    if (id !== "f-base" && new URLSearchParams(location.search).has("e2e") && !new URLSearchParams(location.search).has("groups")) sec.open = true;
    sec.querySelector("summary").addEventListener("click", () => {
      const next = !sec.open;
      // on a phone one block is open at a time (the panel would be a long strip); the counters in the titles still tell what is on inside the closed ones. Only a click of the visitor does it: the tour opens blocks itself
      if (next && window.matchMedia("(max-width:640px)").matches) for (const o of document.querySelectorAll("#filters details.fsec")) if (o !== sec && o.open) { o.open = false; secState[o.dataset.sec] = false; }
      secState[id] = next; try { localStorage.setItem("sec", JSON.stringify(secState)); } catch (e) {}
    });      // saved on a click of the visitor only
  }
  $("filters").addEventListener("input", (e) => { if (e.target && e.target.type === "range") syncFilterUi(); });
  $("filters").addEventListener("change", syncFilterUi);
  function refreshCard() {
    try {
      if (!$("infoModal").hidden && reopenInfo) { reopenInfo(); return; }
      if (openPop && reopenPopup) { const rp = reopenPopup; openPop.remove(); rp(); }
    } catch (e) { console.error("card", e && e.message); }
  }
  // the language switcher lives in the top bar at every width: RU / EN / KA in a row, on a phone one button with the current code that opens the list
  function syncLangUi() {
    const seg = $("langSeg");
    if (!seg) return;
    seg.setAttribute("aria-label", t().ariaLang);
    for (const b of seg.querySelectorAll(".lg")) b.setAttribute("aria-pressed", String(b.dataset.lang === lang));
    $("langCurTxt").textContent = lang.toUpperCase();
    $("langCur").setAttribute("aria-label", t().ariaLang + ": " + lang.toUpperCase());
  }
  function setLang(l) {
    if (!l || l === lang || !T[l]) return;
    lang = l;
    try { localStorage.setItem("lang", lang); } catch (e) {}
    applyLang();
    buildEvMarks();
    layoutSwipe();
    refreshCard();
  }
  {
    const seg = $("langSeg"), cur = $("langCur");
    const shut = (ret) => { seg.classList.remove("open"); cur.setAttribute("aria-expanded", "false"); if (ret) cur.focus(); };
    cur.addEventListener("click", (e) => { e.stopPropagation(); const o = !seg.classList.contains("open"); seg.classList.toggle("open", o); cur.setAttribute("aria-expanded", String(o)); });
    for (const b of seg.querySelectorAll(".lg")) b.addEventListener("click", () => { const was = seg.classList.contains("open"); setLang(b.dataset.lang); shut(was); });
    document.addEventListener("click", (e) => { if (seg.classList.contains("open") && !seg.contains(e.target)) shut(false); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && seg.classList.contains("open")) { e.stopPropagation(); shut(true); } }, true);
  }

  let timer = null;
  const SPEEDS = [[1, 240], [2, 120], [3, 80]];          // playback speed: x1 (4 years/s after 1700), x2 (8), x3 (12, the original speed)
  let speedIx = 1;
  try { const k = parseInt(localStorage.getItem("speed"), 10); if (k >= 0 && k < SPEEDS.length) speedIx = k; } catch (e) {}
  $("speed").textContent = "×" + SPEEDS[speedIx][0];
  function stopPlay() { clearInterval(timer); timer = null; setIco($("play"), "play"); playing = false; document.body.classList.remove("playing"); flushPanels(); }
  function startPlay() {
    clearInterval(timer);
    playing = true; document.body.classList.add("playing");
    timer = setInterval(() => {
      year = Math.min(MAX, year + (year < 1000 ? 15 : year < 1700 ? 8 : 1));   // about the same distance of the thumb per step in each part of the scale
      update();
      if (year >= MAX) stopPlay();
    }, SPEEDS[speedIx][1]);
  }
  $("play").addEventListener("click", () => {
    if (timer) { stopPlay(); return; }
    if (year >= MAX) year = MIN;
    setIco($("play"), "pause");
    startPlay();
  });
  $("speed").addEventListener("click", () => {
    speedIx = (speedIx + 1) % SPEEDS.length;
    $("speed").textContent = "×" + SPEEDS[speedIx][0];
    try { localStorage.setItem("speed", String(speedIx)); } catch (e) {}
    if (timer) startPlay();
  });

  // zoom of the time scale: the slider shows a window of years (ZOOM_W[zoomIx] wide) around the chosen year, so that a decade can be set exactly;
  // the window is moved with the arrow buttons or Shift+wheel, and follows the year when it leaves the window (playback, search, a click on an event)
  function applyWindow(lo) {
    const win = computeZoomWindow(lo, zoomIx === 0 ? 0 : ZOOM_W[zoomIx], MIN, MAX, FULL_KNOTS);
    zoomLo = win.lo; zoomHi = win.hi; KNOTS = win.knots;
    $("slider").value = Math.round(y2v(year));
    buildTicks(); buildEpochBand(); buildEvMarks(); updateZoomUi();
  }
  // The window of a zoomed scale stays where it is while the year is inside it (a click on the scale, the slider, an event mark change only the year).
  // It moves when the year leaves it (playback, search, a jump: the window is centred on the year at once) and when the scale itself is dragged or the
  // arrows are used (winCenter: the mark stays in the middle and the scale slides under it).
  let winCenter = false;
  function ensureInWindow() {
    if (zoomIx === 0) { winCenter = false; return; }
    if (!winCenter && year >= zoomLo && year <= zoomHi) return;
    winCenter = false;
    const w = ZOOM_W[zoomIx], lo = centeredZoomWindow(year, w, MIN, MAX);
    if (lo !== zoomLo || zoomHi !== lo + w) applyWindow(lo);
  }
  function updateZoomUi() {
    $("zoomLbl").textContent = zoomIx === 0 ? t().zoomAll : zoomLo + "\u2013" + zoomHi;
    $("zoomIn").setAttribute("aria-label", t().zoomIn); $("zoomIn").title = t().zoomIn;
    $("zoomOut").setAttribute("aria-label", t().zoomOut); $("zoomOut").title = t().zoomOut;
    $("zoomL").setAttribute("aria-label", t().zoomL); $("zoomL").title = t().zoomL;
    $("zoomR").setAttribute("aria-label", t().zoomR); $("zoomR").title = t().zoomR;
    $("zoomOut").disabled = zoomIx === 0;
    $("zoomIn").disabled = zoomIx === ZOOM_W.length - 1;
    $("zoomL").disabled = zoomIx === 0 || zoomLo <= MIN;
    $("zoomR").disabled = zoomIx === 0 || zoomHi >= MAX;
  }
  function setZoom(ix) {
    zoomIx = ix;
    applyWindow(year - (ZOOM_W[ix] || 0) / 2);
    update();
  }
  function zoomBy(d) {
    const ix = zoomIx + d;
    if (ix < 0 || ix >= ZOOM_W.length) return;
    setZoom(ix);
  }
  function panWindow(dir) {
    if (zoomIx === 0) return;
    year = Math.min(Math.max(Math.round(year + dir * ZOOM_W[zoomIx] / 2), MIN), MAX);
    winCenter = true;
    update();
  }
  $("zoomIn").addEventListener("click", () => zoomBy(1));
  $("zoomOut").addEventListener("click", () => zoomBy(-1));
  $("zoomL").addEventListener("click", () => panWindow(-1));
  $("zoomR").addEventListener("click", () => panWindow(1));
  $("sliderwrap").addEventListener("wheel", (e) => {
    e.preventDefault();
    if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) panWindow((e.deltaX || e.deltaY) > 0 ? 1 : -1);
    else zoomBy(e.deltaY < 0 ? 1 : -1);
  }, { passive: false });
  updateZoomUi();

  // A finger on the thumb of the slider (a phone): the marks of the events stop taking touches (body.sliding), and when the thumb is held near either end of the slider the window
  // of years moves by itself (the faster, the nearer to the end), the thumb stays under the finger and the year changes with the window: no stop at the end of the visible span.
  (function edgeScroll() {
    const sl = $("slider"), ZONE = 120, MAXSPEED = 120;          // ZONE: the part of the slider (of 1000) at each end that scrolls; MAXSPEED: years per second at the very end
    let on = false, raf = 0, last = 0, acc = 0, applied = 0;
    function stop() { on = false; cancelAnimationFrame(raf); document.body.classList.remove("sliding"); }
    function step(ts) {
      if (!on) return;
      raf = requestAnimationFrame(step);
      const dt = Math.min(0.1, (ts - last) / 1000); last = ts;
      if (zoomIx === 0) return;                                    // the whole history is on the slider: nothing is hidden
      const v = +sl.value;
      let depth = 0;
      if (v <= ZONE) depth = -(ZONE - v) / ZONE; else if (v >= 1000 - ZONE) depth = (v - (1000 - ZONE)) / ZONE;
      if (!depth) { acc = 0; return; }
      const sp = Math.min(MAXSPEED, zoomHi - zoomLo);
      acc += Math.sign(depth) * Math.pow(Math.abs(depth), 1.5) * sp * dt;
      if (Math.abs(acc) < 1 || ts - applied < 60) return;          // the window is rebuilt at most every 60 ms
      const d = Math.trunc(acc), lo = zoomLo + d;
      if ((d < 0 && zoomLo <= MIN) || (d > 0 && zoomHi >= MAX)) { acc = 0; return; }
      acc -= d; applied = ts;
      applyWindow(lo);
      sl.value = v;                                                // applyWindow puts the thumb to the old year: it must stay under the finger
      const y = Math.min(MAX, Math.max(MIN, v2y(v)));
      if (y !== year) { year = y; update(); }
    }
    sl.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "touch") return;
      on = true; acc = 0; applied = 0; last = performance.now();
      document.body.classList.add("sliding");
      cancelAnimationFrame(raf); raf = requestAnimationFrame(step);
    });
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  })();

  // forms of state and rulers over Tbilisi: a band under the time scale (two rows with up to two lanes each), a line "who ruled" in the side panel, a card on a click
  const dispYear = (v) => Math.floor(v + 0.0001);
  const rText = (o) => (o && (o[lang] || o.en)) || "";
  function syncPowerBarH() {
    const pb = $("powerBar");
    const pbh = (pb && !pb.hidden) ? Math.ceil(pb.getBoundingClientRect().height) : 0;
    document.documentElement.style.setProperty("--pb", pbh + "px");
  }
  // bottom clearance from viewport bottom to top edge of bottom #timebar
  function syncBars() {
    const tb = $("timebar"), root = document.documentElement.style;
    const tbRect = tb ? tb.getBoundingClientRect() : null;
    const clr = (tbRect && tbRect.height) ? Math.max(0, Math.round(window.innerHeight - tbRect.top)) : 0;
    root.setProperty("--tb", clr + "px");
    updatePowerBar();
    syncPowerBarH();
  }
  window.addEventListener("load", () => syncBars());
  if (window.ResizeObserver && $("timebar")) new ResizeObserver(() => syncBars()).observe($("timebar"));
  function showRulerCard(it) {
    reopenInfo = () => showRulerCard(it);
    const L = t(), isState = it.kind !== undefined, g = rulersData.groups[isState ? it.kind : it.grp];
    openInfo((body) => {
      infoLine(body, (rText(g) || "") + " \u00B7 " + dispYear(it.from) + "\u2013" + dispYear(it.to), "small");
      infoLine(body, rText(it.name), "");
      const pm = !isState && rulersMedia && rulersMedia.rulers && rulersMedia.rulers[it.id];
      if (pm) { const bi = mediaImg(pm.b || pm.i, 0, 0, rText(it.name)); bi.className = "rbig"; body.appendChild(bi); credit(body, pm, it.from < 1700); }
      if (isState && rulersMedia && rulersMedia.flags && rulersMedia.flags[it.id]) {
        for (const f of rulersMedia.flags[it.id].slice().sort((a, b) => a.from - b.from)) {
          const row = document.createElement("div"); row.className = "small";
          { const fi = mediaImg(f.b || f.i, 0, 0, (RN[lang] || RN.en).flag); fi.className = "rflag"; row.appendChild(fi); } row.appendChild(document.createTextNode(" " + dispYear(f.from) + "–" + dispYear(f.to) + (f.k && (RN[lang] || RN.en)[f.k] ? " \u00B7 " + (RN[lang] || RN.en)[f.k] : "")));
          body.appendChild(row); credit(body, f, false);
        }
      }
      if (isState && it.form) infoLine(body, L.ruleForm + ": " + rText(it.form));
      if (!isState && it.title) infoLine(body, rText(it.title));
      if (it.bio && rText(it.bio)) {
        infoLine(body, rText(it.bio));
        var bu = it.bio_src && (it.bio_src[lang] || it.bio_src.en || it.bio_src.ru);
        if (bu) {
          const d = document.createElement("div"); d.className = "small";
          d.appendChild(document.createTextNode((bu.indexOf("wikipedia.org") >= 0 ? t().wiki : L.evSrc) + ": "));
          const a = document.createElement("a"); a.href = bu; a.target = "_blank"; a.rel = "noopener";
          a.textContent = decodeURI(bu).replace(/^https?:\/\//, "");
          d.appendChild(a); body.appendChild(d);
        }
      }
      if (it.note && rText(it.note)) infoLine(body, rText(it.note));
      if (it.approx) infoLine(body, "\u2248");
      if (typeof histEvents !== "undefined" && histEvents.length) {
        const pick = rankRulerEvents(histEvents, it, lang, rText);
        if (pick.length) {
          infoLine(body, (L.rulerEvents || "Key events during rule") + ":");
          for (const ev of pick) {
            const d = document.createElement("div"); d.className = "small";
            const a = document.createElement("a"); a.href = "#";
            const txt = (ev[lang] || ev.en || "").slice(0, 95);
            a.textContent = ev.date + " \u00B7 " + txt + ((ev[lang] || ev.en || "").length > 95 ? "\u2026" : "");
            a.addEventListener("click", (e) => {
              e.preventDefault();
              year = Math.max(MIN, Math.min(MAX, ev.year));
              update();
              showHistEvent(ev);
            });
            d.appendChild(a); body.appendChild(d);
          }
        }
      }
      const extraSrc = (it.src || []).filter((u) => u && u !== bu);
      const primarySrc = extraSrc.filter((u) => u.indexOf("wikipedia.org") < 0);
      const wikiSrc = extraSrc.filter((u) => u.indexOf("wikipedia.org") >= 0);
      if (primarySrc.length) {
        infoLine(body, L.evSrc + ":");
        for (const u of primarySrc) {
          const d = document.createElement("div"), a = document.createElement("a");
          d.className = "small";
          a.href = u; a.target = "_blank"; a.rel = "noopener"; a.textContent = decodeURI(u).replace(/^https?:\/\//, "");
          d.appendChild(a);
          body.appendChild(d);
        }
      }
      if (wikiSrc.length) {
        const moreLbl = L.moreInfo || "Further reading";
        infoLine(body, moreLbl + ":");
        for (const u of wikiSrc) {
          const d = document.createElement("div"), a = document.createElement("a");
          d.className = "small";
          a.href = u; a.target = "_blank"; a.rel = "noopener"; a.textContent = decodeURI(u).replace(/^https?:\/\//, "");
          d.appendChild(a);
          body.appendChild(d);
        }
      }
    });
  }
  // the plate under the band: the flag of the period and up to two rulers with their portraits (Wikimedia Commons; the author and the licence are in the card)
  const RN = {
    ru: { suz: "флаг сюзерена, реконструкция", civil: "гражданский флаг, государственного флага не было", recon: "реконструкция", img: "Изображение", cond: "До XVIII века это условное изображение (роспись, миниатюра или памятник), а не прижизненный портрет.", flag: "Флаг", open: "Карточка", showCard: "Показать окно правителя", src: "файл на Commons" },
    en: { suz: "the flag of the suzerain, a reconstruction", civil: "civil ensign; there was no national flag", recon: "reconstruction", img: "Image", cond: "Before the 18th century this is a conventional image (a fresco, a miniature or a monument), not a portrait from life.", flag: "Flag", open: "Card", showCard: "Show ruler window", src: "file on Commons" },
    ka: { suz: "სუზერენის დროშა, რეკონსტრუქცია", civil: "სამოქალაქო დროშა; სახელმწიფო დროშა არ იყო", recon: "რეკონსტრუქცია", img: "გამოსახულება", cond: "XVIII საუკუნემდე ეს პირობითი გამოსახულებაა (ფრესკა, მინიატურა ან ძეგლი), და არა ცოცხალი პორტრეტი.", flag: "დროშა", open: "ბარათი", showCard: "მმართველის ფანჯრის ჩვენება", src: "ფაილი Commons-ზე" },
  };
  const RGROUP_ORDER = ["king", "emperor", "president", "ussr_leader", "secretary", "head", "viceroy", "wali", "emir"];
  const CITY_GROUPS = new Set(["mouravi", "city_head", "gorsovet", "mayor"]);
  const CITY_ORDER = ["mayor", "gorsovet", "city_head", "mouravi"];
  function mediaImg(rel, w, h, alt) {
    const i = document.createElement("img");
    i.src = "data/rulers/" + rel; i.alt = alt || ""; i.loading = "lazy"; i.decoding = "async";
    if (w) i.width = w;
    if (h) i.height = h;
    return i;
  }
  const flagFor = (stateId, yr) => { const l = rulersMedia && rulersMedia.flags && rulersMedia.flags[stateId]; return l ? l.find((f) => f.from <= yr && yr < f.to) : null; };
  function credit(body, m, withCond) {
    const d = document.createElement("div"), a = document.createElement("a"), R = RN[lang] || RN.en;
    d.className = "small";
    d.appendChild(document.createTextNode(R.img + ": " + (m.a ? m.a + ", " : "") + (m.l || "") + " · "));
    a.href = m.u; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = R.src;
    d.appendChild(a); body.appendChild(d);
    if (withCond) { const c = document.createElement("div"); c.className = "small"; c.textContent = R.cond; body.appendChild(c); }
  }
  let rulersLoading = null, powerBarDismissed = uiGet("ui_pb") === "off" || (uiGet("ui_pb") === null && window.innerWidth <= 640);
  if ($("rcShow")) $("rcShow").addEventListener("click", () => { powerBarDismissed = false; uiSet("ui_pb", "on"); ensureRulers().then(() => { updatePowerBar(); syncPowerBarH(); }); });
  function ensureRulers() {
    if (rulersData) return Promise.resolve(rulersData);
    return rulersLoading ||= Promise.all([
      getJSON("data/rulers.json", 1),
      getJSON("data/rulers_media.json", 1).catch(() => null),
    ]).then(([rd, rm]) => {
      rulersData = rd; rulersMedia = rm; searchIndex = null;
      updateRuleLine(); syncSections();
      if (!$("search").hidden) renderSearch();
      return rulersData;
    }).catch((e) => { console.error("rulers", e && e.message); rulersLoading = null; return null; });
  }
  const activePowerForYear = () => rulersForYear(rulersData, year, CITY_GROUPS, RGROUP_ORDER, CITY_ORDER);
  // compact power bar directly above bottom #timebar showing state, national ruler(s) and Tbilisi city head / mayor
  function updatePowerBar() {
    const pb = $("powerBar"), rcs = $("rcShow"), L = t();
    const active = !!rulersData;
    if (rcs) {
      rcs.hidden = !(active && powerBarDismissed);
      rcs.textContent = "";
      rcs.append(mkIco("crown"), " " + L.powerShow);
      rcs.title = L.powerShow;
      rcs.setAttribute("aria-label", L.powerShow);
    }
    if (!pb) return;
    if (!active || powerBarDismissed) { pb.hidden = true; pb.dataset.key = ""; syncPowerBarH(); return; }
    const p = activePowerForYear();
    const { st, nat, city } = p;
    const fl = st ? flagFor(st.id, year + 0.5) : null;
    const key = [st ? st.id : "", nat.map((r) => r.id).join(","), city.map((c) => c.id).join(","), fl ? fl.i : "", lang].join("|");
    if (pb.dataset.key !== key) {
      pb.dataset.key = key; pb.textContent = "";
      const closeBtn = document.createElement("button");
      closeBtn.type = "button"; closeBtn.className = "pb-close"; closeBtn.textContent = "\u00D7";
      closeBtn.title = L.powerHide; closeBtn.setAttribute("aria-label", L.powerHide);
      closeBtn.addEventListener("click", (e) => { e.stopPropagation(); powerBarDismissed = true; uiSet("ui_pb", "off"); updatePowerBar(); });
      pb.appendChild(closeBtn);
      const bindOpen = (el, target, label) => {
        el.classList.add("clickable");
        if (el.tagName !== "BUTTON") { el.setAttribute("role", "button"); el.tabIndex = 0; }
        if (label) el.title = label;
        const go = (e) => { e.stopPropagation(); showRulerCard(target); };
        el.addEventListener("click", go);
        if (el.tagName !== "BUTTON") el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(e); } });
      };
      const mkBtn = (target, cls) => {
        const b = document.createElement("button");
        b.type = "button"; b.className = "pb-item" + (cls ? " " + cls : "");
        b.textContent = rText(target.name);
        const role = target.title ? rText(target.title) : (target.form ? rText(target.form) : "");
        bindOpen(b, target, [role, dispYear(target.from) + "\u2013" + dispYear(target.to)].filter(Boolean).join(" \u00B7 "));
        return b;
      };
      const media = document.createElement("div"); media.className = "pb-media";
      if (fl) {
        const fi = mediaImg(fl.i, 0, 24, (RN[lang] || RN.en).flag); fi.className = "pb-flag";
        if (st) bindOpen(fi, st, rText(st.name));
        media.appendChild(fi);
      }
      for (const r of nat) {
        const m = rulersMedia && rulersMedia.rulers && rulersMedia.rulers[r.id];
        if (!m) continue;
        const pi = mediaImg(m.i, 34, 42, rText(r.name)); pi.className = "pb-port";
        bindOpen(pi, r, rText(r.name));
        media.appendChild(pi);
      }
      if (city.length) {
        const cm = rulersMedia && rulersMedia.rulers && rulersMedia.rulers[city[0].id];
        if (cm) {
          if (media.querySelector(".pb-port")) { const dv = document.createElement("span"); dv.className = "pb-div"; dv.setAttribute("aria-hidden", "true"); media.appendChild(dv); }
          const ci = mediaImg(cm.i, 34, 42, rText(city[0].name)); ci.className = "pb-port pb-mayor-port";
          bindOpen(ci, city[0], rText(city[0].name));
          media.appendChild(ci);
        }
      }
      if (media.children.length) pb.appendChild(media);
      const body = document.createElement("div"); body.className = "pb-body";
      if (st) {
        const row0 = document.createElement("div"); row0.className = "pb-row pb-state-row";
        row0.appendChild(mkBtn(st, "pb-state"));
        body.appendChild(row0);
      }
      if (nat.length) {
        const row1 = document.createElement("div"); row1.className = "pb-row pb-rulers-row";
        nat.forEach((r, idx) => {
          if (idx) row1.appendChild(document.createTextNode(", "));
          row1.appendChild(mkBtn(r, "pb-ruler"));
        });
        body.appendChild(row1);
      }
      if (city.length) {
        const row2 = document.createElement("div"); row2.className = "pb-row pb-mayor";
        const role = document.createElement("span"); role.className = "pb-role";
        role.textContent = (rText(city[0].title) || rText(rulersData.groups[city[0].grp]) || L.ruleMayor) + ":";
        row2.appendChild(role);
        city.forEach((c, idx) => {
          if (idx) row2.appendChild(document.createTextNode(", "));
          row2.appendChild(mkBtn(c, ""));
        });
        body.appendChild(row2);
      }
      pb.appendChild(body);
      pb.setAttribute("aria-label", [st ? rText(st.name) : "", nat.map((r) => rText(r.name)).join(", "), city.map((c) => rText(c.name)).join(", ")].filter(Boolean).join(" · "));
    }
    pb.hidden = !(st || nat.length || city.length);
    syncPowerBarH();
  }
  function updateRuleBar() {
    updatePowerBar();
  }
  function updateRuleLine() { updateRuleBar(); updateRuleBox(); syncPowerBarH(); }
  function updateRuleBox() {
    const box = $("ruleline");
    if (!box) return;
    box.textContent = "";
    if (!rulersData) return;
    const L = t(), within = (it) => it.from < year + 1 && it.to > year;
    const p = activePowerForYear();
    const sts = rulersData.states.filter((s) => within(s) && !s.lane);
    const head = document.createElement("div");
    head.className = "small";
    head.textContent = L.ruleNow + " (" + year + ")";
    box.appendChild(head);
    const addRow = (k, items) => {
      const d = document.createElement("div"); d.className = "rl-row";
      const kk = document.createElement("span"); kk.className = "k"; kk.textContent = k + ": ";
      d.appendChild(kk);
      if (!items.length) { d.appendChild(document.createTextNode(L.ruleNoData)); }
      else items.forEach((it, idx) => {
        if (idx) d.appendChild(document.createTextNode("; "));
        const b = document.createElement("button");
        b.type = "button"; b.className = "rl-link"; b.textContent = rText(it.name);
        b.addEventListener("click", () => showRulerCard(it));
        d.appendChild(b);
      });
      box.appendChild(d);
    };
    addRow(L.ruleState, sts);
    for (const s of p.ov) addRow(s.kind === "overlord" ? L.ruleOver : L.ruleAdmin, [s]);
    for (const r of rulersData.rulers.filter((r) => within(r) && !CITY_GROUPS.has(r.grp))) addRow(rText(r.title) || rText(rulersData.groups[r.grp]), [r]);
    for (const c of rulersData.rulers.filter((r) => within(r) && CITY_GROUPS.has(r.grp))) addRow(rText(c.title) || rText(rulersData.groups[c.grp]) || L.ruleMayor, [c]);
  }

  // Dragging the timeline with the mouse (or a finger). On the scale under the slider (years and events) the thumb follows the pointer; on the band of the rulers the band is grabbed
  // and pulled: dragging to the left brings later years to the line. A drag starts after 4 px, so a plain click on a year, an event or a ruler still works.
  (function dragTimeline() {
    const THRESHOLD = 4;
    function track(el, grabCls, onStart, onMove) {
      let st = null;
      el.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 || (e.target.closest && e.target.closest("input,select,textarea,a"))) return;
        st = { x: e.clientX, drag: false, id: e.pointerId, ctx: null, e0: e };          // the start of a drag is prepared only when the pointer really moves: a plain click (an event mark) must not change the scale
      });
      el.addEventListener("pointermove", (e) => {
        if (!st) return;
        const dx = e.clientX - st.x;
        if (!st.drag) {
          if (Math.abs(dx) < THRESHOLD) return;
          st.drag = true;
          st.ctx = onStart(st.e0);
          try { el.setPointerCapture(st.id); } catch (err) {}
          el.classList.add(grabCls);
        }
        onMove(e, dx, st.ctx);
      });
      const end = () => {
        if (!st) return;
        if (st.drag) {
          el.classList.remove(grabCls);
          const stop = (ev) => { ev.stopPropagation(); ev.preventDefault(); };      // the click that ends a drag must not open a year or an event
          window.addEventListener("click", stop, { capture: true, once: true });
          setTimeout(() => window.removeEventListener("click", stop, true), 0);
        }
        st = null;
      };
      el.addEventListener("pointerup", end);
      el.addEventListener("pointercancel", end);
      el.addEventListener("dragstart", (e) => e.preventDefault());       // no native drag of a selected text or an image
      el.addEventListener("selectstart", (e) => { if (st) e.preventDefault(); });
    }
    const setTo = (y) => { if (y !== year) { year = y; winCenter = true; update(); } };          // dragging the scale: the window follows
    const wrap = $("sliderwrap");
    if (wrap) track(wrap, "grabbing", () => {
      if (zoomIx === 0) setZoom(5);                                  // the whole history cannot be scrolled: zoom in first (the buttons bring it back)
      return { y0: year, span: Math.max(1, zoomHi - zoomLo), w: Math.max(1, wrap.clientWidth - 16) };
    }, (e, dx, c) => {
      setTo(Math.round(Math.min(MAX, Math.max(MIN, c.y0 - dx * c.span / c.w))));          // the scale follows the pointer: to the right = earlier years
    });
  })();
  // Secondary header actions (#lang, #fbOpen, #btnSupport, #btnInstall) live in #moreMenu across all widths;
  // on narrow phones (#max-width:640px) #pagesSel also moves into #moreMenu (and #btnMode in expert mode on <=520px) so the top bar never overflows.
  let placeHeaderBtns = null;
  {
    const mq = window.matchMedia("(max-width:820px)"), mqMode = window.matchMedia("(max-width:520px)"), top = $("top"), menu = $("moreMenu"), group = $("topRight"), pages = $("pagesSel"), more = $("btnMore"), modeBtn = $("btnMode");
    const close = (retFocus) => {
      const had = menu.contains(document.activeElement);
      menu.hidden = true; more.setAttribute("aria-expanded", "false");
      if (retFocus || had) { try { more.focus(); } catch (e) {} }
    };
    const place = () => {
      if (pages) {
        if (mq.matches) { if (pages.parentNode !== group) group.insertBefore(pages, $("btnAbout")); }
        else { if (pages.parentNode !== top) top.insertBefore(pages, more); }
      }
      if (modeBtn) {
        if (uiMode === "expert" && mqMode.matches) { if (modeBtn.parentNode !== group) group.insertBefore(modeBtn, group.firstChild); }
        else if (modeBtn.parentNode !== top) top.insertBefore(modeBtn, $("langSeg") || more);
      }
    };
    placeHeaderBtns = place;
    more.addEventListener("click", (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; more.setAttribute("aria-expanded", String(!menu.hidden)); });
    document.addEventListener("click", (e) => { if (!menu.hidden && !menu.contains(e.target) && e.target !== more) close(false); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !menu.hidden) close(true); });
    menu.addEventListener("click", (e) => { if (e.target.closest("button")) close(false); });
    if (pages) pages.addEventListener("change", () => close(true));
    if (mq.addEventListener) mq.addEventListener("change", place);
    if (mqMode.addEventListener) mqMode.addEventListener("change", place);
    place();
  }
  const ARCH_IDS = ["showResid", "showPublic", "showDef", "showOtherB"];
  function syncSimpleBar() {
    const sb = (id, on) => { const b = $(id); if (b) b.setAttribute("aria-pressed", on ? "true" : "false"); };
    const pl = currentPlan(year), tp = topoWanted(), planOn = !!($("showPlan") && $("showPlan").checked), hasMap = !!(pl || tp), swOn = !!($("showSwipe") && $("showSwipe").checked);
    sb("sbSwipe", swOn);
    const bp = $("sbPlan");
    if (bp) {
      bp.textContent = pl ? t().sbPlan + " \u00B7 " + pl.year : tp ? t().sbTopo : t().sbNoPlan;
      bp.setAttribute("aria-pressed", planOn && hasMap ? "true" : "false");
      bp.dataset.empty = hasMap ? "" : "1";
    }
    const sop = $("sbOp"), sow = $("sbOpWrap");
    if (sow && sop) {
      sow.hidden = !(planOn && hasMap && !swOn);
      if ($("op")) { sop.value = $("op").value; if ($("sbOpv")) $("sbOpv").textContent = $("op").value + "%"; }
      sop.setAttribute("aria-label", t().planOpacity);
      sow.title = t().planOpacity;
    }
    sb("sbBnd", !!($("showBnd") && $("showBnd").checked));
    sb("sbRel", !!($("showRel") && $("showRel").checked));
    sb("sbArch", ARCH_IDS.some((id) => $(id) && $(id).checked));
    sb("sbLost", simpleLost && !!($("showLost") && $("showLost").checked));
  }
  function syncModeUi() {
    const L = t(), exp = uiMode === "expert", btn = $("btnMode");
    document.documentElement.classList.toggle("mode-simple", !exp);
    document.documentElement.classList.toggle("mode-expert", exp);
    if (btn) {
      btn.setAttribute("aria-pressed", exp ? "true" : "false");
      btn.textContent = exp ? L.modeExpert + " \u2713" : L.modeExpert;
      const tip = exp ? L.modeSimpleTitle : L.modeExpertTitle;
      btn.title = tip;
      btn.setAttribute("aria-label", tip);
    }
    syncSimpleBar();
    if (placeHeaderBtns) placeHeaderBtns();
  }
  function applyUiMode(mode, save) {
    uiMode = mode === "expert" ? "expert" : "simple";
    if (uiMode === "simple") searchRevealed.clear();
    if (save) uiSet("ui_mode", uiMode);
    if (uiMode === "simple" && $("filters") && !$("filters").hidden && window.TT_panels) window.TT_panels.set("filters", false);
    if (uiMode === "expert" && !window.matchMedia("(max-width:640px)").matches && window.TT_panels && $("side") && $("side").hidden) window.TT_panels.set("info", true);
    syncModeUi();
    update();
    requestAnimationFrame(() => { syncBars(); window.dispatchEvent(new Event("resize")); });
    if (save && uiMode === "expert" && !new URLSearchParams(location.search).has("e2e") && !uiGet("tour_expert")) {
      setTimeout(() => { if (uiMode === "expert" && !uiGet("tour_expert")) runTour("expert"); }, 380);
    }
  }
  if ($("btnMode")) $("btnMode").addEventListener("click", () => applyUiMode(uiMode === "expert" ? "simple" : "expert", true));
  if ($("sbSwipe")) $("sbSwipe").addEventListener("click", toggleSwipe);
  if ($("sbOp")) $("sbOp").addEventListener("input", (e) => {
    const o = $("op");
    if (!o) return;
    o.value = e.target.value;
    o.dispatchEvent(new Event("input", { bubbles: true }));
  });
  for (const [bid, cid] of [["sbPlan", "showPlan"], ["sbBnd", "showBnd"], ["sbRel", "showRel"]]) {
    if ($(bid)) $(bid).addEventListener("click", () => {
      const el = $(cid);
      if (!el) return;
      el.checked = !el.checked;
      el.dispatchEvent(new Event("change", { bubbles: true }));
      syncFilterUi();
    });
  }
  if ($("sbLost")) $("sbLost").addEventListener("click", () => {
    simpleLost = !simpleLost;
    if (simpleLost && $("showLost") && !$("showLost").checked) $("showLost").checked = true;
    updateLost();
    syncSimpleBar();
  });
  if ($("sbArch")) $("sbArch").addEventListener("click", () => {
    const on = !ARCH_IDS.some((id) => $(id) && $(id).checked);
    for (const id of ARCH_IDS) {
      const el = $(id);
      if (el && el.checked !== on) { el.checked = on; el.dispatchEvent(new Event("change", { bubbles: true })); }
    }
    syncFilterUi();
  });
  syncModeUi();
  // the owner of the screen decides: the time scale folds to a small pill with the year, the line of rulers hides to a pill "Rulers"; the choice is remembered (not part of the filters)
  function uiGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function uiSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function setTbMin(on, save) {
    $("timebar").classList.toggle("min", !!on);
    setIco($("tbToggle"), on ? "chev-u" : "chev-d");
    const tx = on ? t().tbShow : t().tbHide; $("tbToggle").title = tx; $("tbToggle").setAttribute("aria-label", tx);
    $("tbYear").textContent = year;
    if (save) uiSet("ui_tb", on ? "min" : "");
    requestAnimationFrame(() => { syncBars(); window.dispatchEvent(new Event("resize")); });
  }
  $("tbToggle").addEventListener("click", () => setTbMin(!$("timebar").classList.contains("min"), true));
  function updateFoldTitles() {
    const L = t();
    if ($("rcShow")) { const r = $("rcShow"); r.textContent = ""; r.append(mkIco("crown"), " " + L.powerShow); r.title = L.powerShow; r.setAttribute("aria-label", L.powerShow); }
    const tx = $("timebar").classList.contains("min") ? L.tbShow : L.tbHide; $("tbToggle").title = tx; $("tbToggle").setAttribute("aria-label", tx);
  }
  // a low screen (a phone lying on its side): the time scale starts folded to a pill with the year until the visitor has chosen
  if (uiGet("ui_tb") === "min" || (uiGet("ui_tb") === null && window.innerHeight < 600)) setTbMin(true, false);
  updateFoldTitles();

  // science, culture and communications: universities, institutes, libraries, museums, theatres, post, telegraph, publishers; points that appear in the year (data/science.json); science is drawn larger and above culture
  const SCI_COLOR = { science: "#1c7ed6", culture: "#868e96", comm: "#d9480f" };
  const SCI_SHAPE = { science: "micro", culture: "book", comm: "mail" };
  const sciFeats = () => science.map((c) => ({ type: "Feature", geometry: { type: "Point", coordinates: [c.lon, c.lat] },
    properties: { id: c.id, kind: c.kind, from: c.from, sf: c.sf || 0, undated: !!c.undated, label: c.name[lang] || c.name.en } }));
  function addScience() {
    if (!science.length || map.getSource("sci")) return;
    if (!map.hasImage("sci-micro")) map.addImage("sci-micro", makeMapIcon("micro", SCI_COLOR.science), { pixelRatio: 2 });
    if (!map.hasImage("sci-cult")) map.addImage("sci-cult", makeMapIcon("book", SCI_COLOR.culture), { pixelRatio: 2 });
    if (!map.hasImage("sci-comm")) map.addImage("sci-comm", makeMapIcon("mail", SCI_COLOR.comm), { pixelRatio: 2 });
    map.addSource("sci", { type: "geojson", data: { type: "FeatureCollection", features: sciFeats() } });
    const sci = ["==", ["get", "kind"], "science"];
    map.addLayer({ id: "sci-pt", type: "symbol", source: "sci", layout: { visibility: "none",
      "icon-image": ["match", ["get", "kind"], "science", "sci-micro", "comm", "sci-comm", "sci-cult"],
      "symbol-sort-key": ["case", sci, 2, 1],
      "icon-size": ["interpolate", ["linear"], ["zoom"], 12, ["case", sci, 1.02, 0.84], 17, ["case", sci, 1.4, 1.18]],
      "icon-allow-overlap": true },
      paint: { "icon-opacity": 1 } });
    map.addLayer({ id: "sci-lb", type: "symbol", source: "sci", minzoom: 14.5, layout: { visibility: "none", "text-field": ["get", "label"], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-offset": [0, 1.3], "text-anchor": "top", "text-optional": true },
      paint: { "text-color": ["match", ["get", "kind"], "science", "#0b3d91", "comm", "#a63603", "#495057"], "text-halo-color": "#ffffff", "text-halo-width": 2 } });
    onLayerClick("sci-pt", (e) => {
      if (!claimClick(e)) return;
      const f = e.features && e.features[0], c = f && science.find((x) => x.id === f.properties.id);
      if (c) popupSci(c, e.lngLat);
    });
    map.on("mouseenter", "sci-pt", () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "sci-pt", () => { map.getCanvas().style.cursor = ""; });
    updateScience();
  }
  function updateScience() {
    syncLegend("showSci", "sciLegend");
    if (!map.getLayer("sci-pt")) return;
    const on = layerOn("showSci");
    const scBase = ["<=", ["get", "from"], year];
    const scFlt = year >= MAX ? scBase : ["all", ["!", ["get", "undated"]], scBase];
    for (const id of ["sci-pt", "sci-lb"]) {
      map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
      map.setFilter(id, omitCovered(scFlt, coveredSci));
    }
    for (const id of ["sci-pt", "sci-lb"]) map.moveLayer(id);          // to the top: above the topographic map and the points of the register, which other code also moves
    const faint = ["case", ["==", ["get", "undated"], true], 0.45, ["<", year, ["get", "sf"]], 0.35, 1];       // faint before the present building stands (or the institution is in another place), and when the register gives no date
    map.setPaintProperty("sci-pt", "icon-opacity", faint);
  }
  function updateSciUi() {
    const box = $("sciLegend");
    if (box) {
      box.textContent = "";
      for (const k of Object.keys(SCI_COLOR)) { const s = document.createElement("span"); s.className = "ico"; s.appendChild(makeSvgIcon(SCI_SHAPE[k] || "book", SCI_COLOR[k])); s.appendChild(document.createTextNode(t().sciKinds[k])); box.appendChild(s); }
      syncLegend("showSci", "sciLegend");
    }
    const src = map && map.getSource && map.getSource("sci");
    if (src) setOverlayData(src, { type: "FeatureCollection", features: sciFeats() });
  }
  function popupSci(c, lngLat) {
    reopenPopup = () => popupSci(c, lngLat);
    const L = t();
    const { el, addRow, addBlock } = createCard({ category: L.sciKinds[c.kind] || c.kind, catColor: CAT_COLOR.sci, title: c.name[lang] || c.name.en });
    addRow(L.sciFounded, c.founded);
    addRow(L.sciBuilt, c.built);
    if (c.undated) addRow(L.sciFrom, L.relUndated);
    else if (!String(c.founded || "").includes(String(c.from))) addRow(L.sciFrom, String(c.from));
    if (c.addr) addRow(L.relAddr, c.addr[lang] || c.addr.en);
    if (c.approx) addRow(L.relApprox, "\u2248");
    if (c.sf && year < c.sf) addRow("\u25CB", L.sciFaint);
    cardPhotos(el, c);
    addBlock(c.note[lang] || c.note.en, "card-body small");
    relatedPassport(el, "sc:" + c.id, c.rid);
    const s = addBlock("", "src");
    s.appendChild(document.createTextNode(L.sciSrc + ": "));
    if (!c.src.length) s.appendChild(document.createTextNode(L.relRegSrc + " " + (c.regno ? L.relRegNo + " " + c.regno : L.relRegId + " " + c.rid)));
    c.src.forEach((u, i) => { const a = document.createElement("a"); a.href = u; a.target = "_blank"; a.rel = "noopener"; a.textContent = decodeURIComponent(u.replace("https://", "")).slice(0, 60); if (i) s.appendChild(document.createTextNode(" \u00B7 ")); s.appendChild(a); });
    appendBuildingExtras(el, "sc:" + c.id, c);
    actions(el, null, fbRef("SCI", c.id, el));
    showPopup(CARD_WIDTH, lngLat, el);
    addNamesakeTo(el, "SCI:" + c.id);
  }

  // education: schools and kindergartens of the heritage register (data/education.json); points that appear in the year of the building
  const EDU_COLOR = { school: "#9c36b5", kindergarten: "#f59f00" };
  const eduFeats = () => education.map((c) => ({ type: "Feature", geometry: { type: "Point", coordinates: [c.lon, c.lat] },
    properties: { id: c.id, kind: c.kind, from: c.from, undated: !!c.undated, label: c.name[lang] || c.name.en } }));
  function addEducation() {
    if (!education.length || map.getSource("edu")) return;
    for (const [k, col] of Object.entries(EDU_COLOR)) {
      const id = "edu-" + k;
      if (!map.hasImage(id)) map.addImage(id, makeMapIcon(k === "school" ? "book" : "blocks", col), { pixelRatio: 2 });
    }
    map.addSource("edu", { type: "geojson", data: { type: "FeatureCollection", features: eduFeats() } });
    map.addLayer({ id: "edu-pt", type: "symbol", source: "edu", layout: { visibility: "none",
      "icon-image": ["case", ["==", ["get", "kind"], "school"], "edu-school", "edu-kindergarten"],
      "icon-size": ["interpolate", ["linear"], ["zoom"], 12, 0.92, 17, 1.32],
      "icon-allow-overlap": true },
      paint: { "icon-opacity": ["case", ["==", ["get", "undated"], true], 0.5, 1] } });
    map.addLayer({ id: "edu-lb", type: "symbol", source: "edu", minzoom: 15, layout: { visibility: "none", "text-field": ["get", "label"], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-offset": [0, 1.2], "text-anchor": "top", "text-optional": true },
      paint: { "text-color": "#5f3dc4", "text-halo-color": "#ffffff", "text-halo-width": 2 } });
    onLayerClick("edu-pt", (e) => {
      if (!claimClick(e)) return;
      const f = e.features && e.features[0], c = f && education.find((x) => x.id === f.properties.id);
      if (c) popupEdu(c, e.lngLat);
    });
    map.on("mouseenter", "edu-pt", () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "edu-pt", () => { map.getCanvas().style.cursor = ""; });
    updateEducation();
  }
  function updateEducation() {
    syncLegend("showEdu", "eduLegend");
    if (!map.getLayer("edu-pt")) return;
    const on = layerOn("showEdu");
    for (const id of ["edu-pt", "edu-lb"]) {
      map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
      map.setFilter(id, ["<=", ["get", "from"], year]);
      map.moveLayer(id);
    }
  }
  function updateEduUi() {
    const box = $("eduLegend");
    if (box) {
      box.textContent = "";
      for (const k of Object.keys(EDU_COLOR)) { const s = document.createElement("span"); s.className = "ico"; s.appendChild(makeSvgIcon(k === "school" ? "book" : "blocks", EDU_COLOR[k])); s.appendChild(document.createTextNode(t().eduKinds[k])); box.appendChild(s); }
      syncLegend("showEdu", "eduLegend");
    }
    const src = map && map.getSource && map.getSource("edu");
    if (src) setOverlayData(src, { type: "FeatureCollection", features: eduFeats() });
  }
  function popupEdu(c, lngLat) {
    reopenPopup = () => popupEdu(c, lngLat);
    const L = t();
    const { el, addRow, addBlock } = createCard({ category: L.eduKinds[c.kind] || c.kind, catColor: CAT_COLOR.edu, title: c.name[lang] || c.name.en });
    addRow(L.sciBuilt, c.undated ? L.relUndated : c.built);
    if (c.approx) addRow(L.relApprox, "\u2248");
    if (!c.undated) addRow(L.sciFrom, String(c.from));
    if (c.addr) addRow(L.relAddr, c.addr[lang] || c.addr.en);
    cardPhotos(el, c);
    addBlock(c.note[lang] || c.note.en, "card-body small");
    relatedPassport(el, "ed:" + c.id, c.rid);
    const s = addBlock("", "src");
    s.appendChild(document.createTextNode(L.sciSrc + ": " + L.relRegSrc + " " + (c.regno ? L.relRegNo + " " + c.regno : L.relRegId + " " + c.rid)));
    appendBuildingExtras(el, "ed:" + c.id, c);
    actions(el, null, fbRef("EDU", c.id, el));
    showPopup(CARD_WIDTH, lngLat, el);
    addNamesakeTo(el, "EDU:" + c.id);
  }
  // museums and house-museums (data/museums.json); points that appear in the year of founding or building
  const MUS_COLOR = { museum: "#0b7285", house: "#e67700" };
  const REL_SHAPE = { orthodox: "ortho", russian: "ortho", catholic: "cath", armenian: "arm", lutheran: "cross", christian: "cross", jewish: "jew", muslim: "mus", yazidi: "yaz", zoroastrian: "zor" };
  function makeSvgIcon(shape, color) {
    const cv = document.createElement("canvas");
    cv.width = 28; cv.height = 28;
    const g = cv.getContext("2d");
    g.scale(28 / 24, 28 / 24);
    g.lineCap = "round"; g.lineJoin = "round";
    g.strokeStyle = color; g.fillStyle = color; g.lineWidth = 2.2;
    drawIconShape(g, shape);
    const img = document.createElement("img");
    img.className = "lico";
    img.alt = "";
    img.src = cv.toDataURL();
    return img;
  }
  const musFeats = () => museums.map((c) => ({ type: "Feature", geometry: { type: "Point", coordinates: [c.lon, c.lat] },
    properties: { id: c.id, kind: c.kind, from: c.from, undated: !!c.undated, label: c.name[lang] || c.name.en } }));
  function addMuseums() {
    if (!museums.length || map.getSource("mus")) return;
    for (const [k, col] of Object.entries(MUS_COLOR)) {
      const id = "mus-" + k;
      if (!map.hasImage(id)) map.addImage(id, makeMapIcon("museum", col), { pixelRatio: 2 });
    }
    map.addSource("mus", { type: "geojson", data: { type: "FeatureCollection", features: musFeats() } });
    map.addLayer({ id: "mus-pt", type: "symbol", source: "mus", layout: { visibility: "none",
      "icon-image": ["case", ["==", ["get", "kind"], "museum"], "mus-museum", "mus-house"],
      "icon-size": ["interpolate", ["linear"], ["zoom"], 12, 0.92, 17, 1.32],
      "icon-allow-overlap": true },
      paint: { "icon-opacity": ["case", ["==", ["get", "undated"], true], 0.5, 1] } });
    map.addLayer({ id: "mus-lb", type: "symbol", source: "mus", minzoom: 14, layout: { visibility: "none", "text-field": ["get", "label"], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-offset": [0, 1.2], "text-anchor": "top", "text-optional": true },
      paint: { "text-color": "#0b7285", "text-halo-color": "#ffffff", "text-halo-width": 2 } });
    onLayerClick("mus-pt", (e) => {
      if (!claimClick(e)) return;
      const f = e.features && e.features[0], c = f && museums.find((x) => x.id === f.properties.id);
      if (c) popupMus(c, e.lngLat);
    });
    map.on("mouseenter", "mus-pt", () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "mus-pt", () => { map.getCanvas().style.cursor = ""; });
    updateMuseums();
  }
  function updateMuseums() {
    syncLegend("showMus", "musLegend");
    if (!map.getLayer("mus-pt")) return;
    const on = layerOn("showMus");
    const musBase = ["<=", ["get", "from"], year];
    const musFlt = year >= MAX ? musBase : ["all", ["!", ["get", "undated"]], musBase];
    for (const id of ["mus-pt", "mus-lb"]) {
      map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
      map.setFilter(id, omitCovered(musFlt, coveredMus));
      map.moveLayer(id);
    }
  }
  function updateMusUi() {
    const box = $("musLegend");
    if (box) {
      box.textContent = "";
      for (const k of Object.keys(MUS_COLOR)) { const s = document.createElement("span"); s.className = "ico"; s.appendChild(makeSvgIcon("museum", MUS_COLOR[k])); s.appendChild(document.createTextNode(t().musKinds[k])); box.appendChild(s); }
      syncLegend("showMus", "musLegend");
    }
    const src = map && map.getSource && map.getSource("mus");
    if (src) setOverlayData(src, { type: "FeatureCollection", features: musFeats() });
  }
  const battleMapFeats = () => histEvents.map((ev, idx) => ({ ev, idx })).filter(({ ev }) => (ev.cat === "battle" || ev.cat === "invasion") && ev.place)
    .map(({ ev, idx }) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [ev.place.lng, ev.place.lat] },
      properties: { idx, year: ev.year, cat: ev.cat, label: `${ev.place[lang] || ev.place.en || ""} (${ev.date})` },
    }));
  function makeSwordIcon(color) {
    const sz = 40, cv = document.createElement("canvas");
    cv.width = sz; cv.height = sz;
    const g = cv.getContext("2d");
    g.translate(sz / 2, sz / 2);
    g.lineCap = "round"; g.lineJoin = "round";
    for (const dir of [-1, 1]) {
      g.save();
      g.scale(dir, 1);
      g.rotate(Math.PI / 4);
      g.strokeStyle = "#ffffff"; g.lineWidth = 5.5;
      g.beginPath(); g.moveTo(0, 12); g.lineTo(0, -13); g.moveTo(-5, 5); g.lineTo(5, 5); g.stroke();
      g.strokeStyle = color; g.lineWidth = 3;
      g.beginPath(); g.moveTo(0, 12); g.lineTo(0, -13); g.moveTo(-5, 5); g.lineTo(5, 5); g.stroke();
      g.restore();
    }
    return g.getImageData(0, 0, sz, sz);
  }
  function addBattleMap() {
    if (!histEvents.length || map.getSource("battle-map")) return;
    if (!map.hasImage("battle-swords")) map.addImage("battle-swords", makeSwordIcon("#c92a2a"), { pixelRatio: 2 });
    if (!map.hasImage("invasion-swords")) map.addImage("invasion-swords", makeSwordIcon("#e67700"), { pixelRatio: 2 });
    map.addSource("battle-map", { type: "geojson", data: { type: "FeatureCollection", features: battleMapFeats() } });
    map.addLayer({ id: "battle-pt", type: "symbol", source: "battle-map", layout: { visibility: "none",
      "icon-image": ["case", ["==", ["get", "cat"], "battle"], "battle-swords", "invasion-swords"],
      "icon-size": ["interpolate", ["linear"], ["zoom"], 12, 1.0, 17, 1.42],
      "icon-allow-overlap": true } });
    map.addLayer({ id: "battle-lb", type: "symbol", source: "battle-map", minzoom: 13.5,
      layout: { visibility: "none", "text-field": ["get", "label"], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-offset": [0, 1.3], "text-anchor": "top", "text-optional": true },
      paint: { "text-color": "#a61e4d", "text-halo-color": "#ffffff", "text-halo-width": 2 } });
    onLayerClick("battle-pt", (e) => {
      if (!claimClick(e)) return;
      const f = e.features && e.features[0], ev = f && histEvents[f.properties.idx];
      if (ev) showHistEvent(ev);
    });
    map.on("mouseenter", "battle-pt", () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "battle-pt", () => { map.getCanvas().style.cursor = ""; });
    updateBattleMap();
  }
  function updateBattleMap() {
    if (!map.getLayer("battle-pt")) return;
    const on = layerOn("showBattleMap");
    for (const id of ["battle-pt", "battle-lb"]) {
      map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
      map.setFilter(id, ["<=", ["get", "year"], year]);
      map.moveLayer(id);
    }
  }
  function updateBattleMapUi() {
    const src = map && map.getSource && map.getSource("battle-map");
    if (src) setOverlayData(src, { type: "FeatureCollection", features: battleMapFeats() });
  }
  function popupMus(c, lngLat) {
    reopenPopup = () => popupMus(c, lngLat);
    const L = t();
    const { el, addRow, addBlock } = createCard({ category: L.musKinds[c.kind] || c.kind, catColor: CAT_COLOR.mus, title: c.name[lang] || c.name.en });
    addRow(L.sciFounded, c.founded);
    addRow(L.sciBuilt, c.built);
    if (c.undated) addRow(L.sciFrom, L.relUndated);
    else if (!String(c.founded || "").includes(String(c.from))) addRow(L.sciFrom, String(c.from));
    if (c.addr) addRow(L.relAddr, c.addr[lang] || c.addr.en);
    cardPhotos(el, c);
    addBlock(c.note[lang] || c.note.en, "card-body small");
    relatedPassport(el, "mu:" + c.id, c.rid);
    const s = addBlock("", "src");
    s.appendChild(document.createTextNode(L.sciSrc + ": "));
    if (!c.src.length) s.appendChild(document.createTextNode(L.relRegSrc + " " + (c.regno ? L.relRegNo + " " + c.regno : L.relRegId + " " + c.rid)));
    c.src.forEach((u, i) => { const a = document.createElement("a"); a.href = u; a.target = "_blank"; a.rel = "noopener"; a.textContent = decodeURIComponent(u.replace("https://", "")).slice(0, 60); if (i) s.appendChild(document.createTextNode(" \u00B7 ")); s.appendChild(a); });
    appendBuildingExtras(el, "mu:" + c.id, c);
    actions(el, null, fbRef("MUS", c.id, el));
    showPopup(CARD_WIDTH, lngLat, el);
    addNamesakeTo(el, "MUS:" + c.id);
  }
  // local names: districts, gardens, hills, bridges, cemeteries with what the name means (Wikipedia, quotes checked); the file is loaded when the layer is switched on or the search is opened
  const PL_COLOR = { district: "#d6336c", garden: "#2b8a3e", hill: "#8d5524", bridge: "#1c7ed6", cemetery: "#495057", market: "#f08c00", bath: "#0ca678", area: "#7048e8", square: "#9c36b5", building: "#e8590c" };
  // Mtskheta & Armazi stops (data/mtskheta_tour.json): loaded lazily on idle, search, deep link, or panning north
  const MT_FROM = {
    svet_wall: 1010, svet_cathedral: 1010, svet_pillar: 330, svet_tombs: 401,
    svet_sepulchre: 1301, svet_frescoes: 1201, svet_throne: 1601, svet_palace: 1001, antiokia: 301, samtavro_monastery: 330,
    samtavro_necropolis: 100, bebristsikhe: 801, pompey_bridge: 100, armaziskhevi: 100,
    armazi_monastery: 1178, armazi_fortress: 1201, bagineti: 100,
    bagineti_queens_bath: 100, bagineti_kings_bath: 100, bagineti_six_apsed_temple: 100,
    bagineti_wine_cellar: 100, bagineti_bath: 100, bagineti_six_column_hall: 100, jvari: 545,
  };
  let mtskhetaData = null, mtskhetaById = null, mtskhetaLoading = null;
  function ensureMtskheta() {
    if (mtskhetaData) return Promise.resolve(mtskhetaData);
    return mtskhetaLoading ||= getJSON("data/mtskheta_tour.json", 1).then((d) => {
      mtskhetaData = d;
      mtskhetaById = new Map();
      for (const part of d?.parts || []) for (const s of part.stops || []) mtskhetaById.set(s.id, s);
      searchIndex = null;
      addMtskheta();
      if (!$("search").hidden) renderSearch();
      return d;
    }).catch(() => { mtskhetaLoading = null; return null; });
  }
  const MT_SACRED = new Set(["cathedral", "monastery", "church", "shrine", "chapel", "temple", "fresco", "throne"]);
  // Stops that lie within 25 m of each other (the interior of the cathedral of Svetitskhoveli: 3-12 m apart) are fanned out in a circle around their centre from zoom 16: the icon and the label of each of them
  // are moved by an offset that is counted again for the current zoom (updateMtFan, at every change of the zoom), so that the markers do not touch; the points in the data stay where they are
  let mtGroups = null;
  const mtGroupsOf = () => {
    if (mtGroups) return mtGroups;
    const stops = mtskhetaById ? [...mtskhetaById.values()] : [];
    const m = (x, y) => Math.hypot((x.lat - y.lat) * 111320, (x.lon - y.lon) * 111320 * Math.cos(x.lat * Math.PI / 180));
    const grp = stops.map((_, i) => i), find = (i) => (grp[i] === i ? i : (grp[i] = find(grp[i])));
    for (let i = 0; i < stops.length; i++) for (let j = i + 1; j < stops.length; j++) if (m(stops[i], stops[j]) < 25) grp[find(j)] = find(i);
    const by = {};
    stops.forEach((s, i) => (by[find(i)] = by[find(i)] || []).push(s));
    return (mtGroups = Object.values(by).filter((g) => g.length >= 2));
  };
  const MT_ICON0 = ["literal", [0, 0]], MT_TEXT0 = ["literal", [0, 1.2]];
  function updateMtFan() {
    if (!map || !map.getLayer("mt-pt")) return;
    const z = map.getZoom(), icon = [], text = [];
    if (z >= 16) {
      const size = z >= 17 ? 1.32 : 0.92 + (0.4 * (z - 11)) / 6;                    // the icon-size of the layer: the offset of an icon is scaled by it
      for (const g of mtGroupsOf()) {
        const lat0 = g.reduce((a, s) => a + s.lat, 0) / g.length, lon0 = g.reduce((a, s) => a + s.lon, 0) / g.length;
        const mpp = (78271.517 * Math.cos((lat0 * Math.PI) / 180)) / Math.pow(2, z);   // metres per pixel
        const own = g.map((s) => ({ s, x: ((s.lon - lon0) * 111320 * Math.cos((lat0 * Math.PI) / 180)) / mpp, y: (-(s.lat - lat0) * 111320) / mpp }));
        own.sort((p, q) => Math.atan2(p.y, p.x) - Math.atan2(q.y, q.x));            // the order around the circle follows the real order around the centre
        const r = Math.max(22, 17 / Math.sin(Math.PI / g.length));
        own.forEach((o, k) => {
          const a = -Math.PI / 2 + (2 * Math.PI * k) / g.length, dx = r * Math.cos(a) - o.x, dy = r * Math.sin(a) - o.y;
          icon.push(o.s.id, ["literal", [+(dx / size).toFixed(1), +(dy / size).toFixed(1)]]);
          text.push(o.s.id, ["literal", [+(dx / 12).toFixed(2), +(dy / 12 + 1.2).toFixed(2)]]);
        });
      }
    }
    map.setLayoutProperty("mt-pt", "icon-offset", icon.length ? ["match", ["get", "id"], ...icon, MT_ICON0] : MT_ICON0);
    map.setLayoutProperty("mt-lb", "text-offset", text.length ? ["match", ["get", "id"], ...text, MT_TEXT0] : MT_TEXT0);
  }
  const mtFeats = () => (mtskhetaById ? [...mtskhetaById.values()] : []).map((s) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [s.lon, s.lat] },
    properties: { id: s.id, from: MT_FROM[s.id] || 100, label: s.name[lang] || s.name.en, ico: MT_SACRED.has(s.kind) ? "mt-rel" : "mt-mon" },
  }));
  function addMtskheta() {
    if (!mtskhetaById || map.getSource("mtskheta")) return;
    if (!map.hasImage("mt-rel")) map.addImage("mt-rel", makeMapIcon(REL_SHAPE.orthodox, REL_COLOR.orthodox), { pixelRatio: 2 });
    if (!map.hasImage("mt-mon")) map.addImage("mt-mon", makeMapIcon("mon", "#c2410c"), { pixelRatio: 2 });
    map.addSource("mtskheta", { type: "geojson", data: { type: "FeatureCollection", features: mtFeats() } });
    map.addLayer({ id: "mt-pt", type: "symbol", source: "mtskheta",
      layout: { "icon-image": ["get", "ico"], "icon-size": ["interpolate", ["linear"], ["zoom"], 11, 0.92, 17, 1.32], "icon-allow-overlap": true } });
    map.addLayer({ id: "mt-lb", type: "symbol", source: "mtskheta", minzoom: 13,
      layout: { "text-field": ["get", "label"], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-offset": [0, 1.2], "text-anchor": "top", "text-optional": true },
      paint: { "text-color": "#9a3412", "text-halo-color": "#ffffff", "text-halo-width": 2 } });
    onLayerClick("mt-pt", (e) => {
      if (!claimClick(e)) return;
      const f = e.features && e.features[0], c = f && mtskhetaById && mtskhetaById.get(f.properties.id);
      if (c) popupMtskheta(c, e.lngLat);
    });
    map.on("mouseenter", "mt-pt", () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "mt-pt", () => { map.getCanvas().style.cursor = ""; });
    map.on("zoom", updateMtFan);
    updateMtFan();
    updateMtskheta();
  }
  function updateMtskheta() {
    if (!map.getLayer("mt-pt")) return;
    const on = $("showResid").checked || $("showRel").checked || $("showOtherB").checked;
    for (const id of ["mt-pt", "mt-lb"]) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
    if (!on) return;
    const flt = ["<=", ["get", "from"], year];
    map.setFilter("mt-pt", flt); map.setFilter("mt-lb", flt);
    const src = map.getSource("mtskheta");
    if (src && mtskhetaById) setOverlayData(src, { type: "FeatureCollection", features: mtFeats() });
  }
  function popupMtskheta(c, lngLat) {
    reopenPopup = () => popupMtskheta(c, lngLat);
    const L = t();
    const { el, addRow, addBlock } = createCard({ category: L.mtskhetaTour || "Мцхета", catColor: CAT_COLOR.place, title: c.name[lang] || c.name.en });
    addRow(L.address, c.address && (c.address[lang] || c.address.en));
    addRow(L.date, c.year && (c.year[lang] || c.year.en));
    const ds = c.desc && (c.desc[lang] || c.desc.en);
    if (ds) addBlock(ds, "card-body");
    cardPhotos(el, c);
    if (c.src && c.src.length) {
      const s = addBlock("", "src"); s.textContent = L.relSrc + ": ";
      c.src.forEach((u, i) => { const a = document.createElement("a"); a.href = u; a.target = "_blank"; a.rel = "noopener"; a.textContent = decodeURIComponent(u.replace("https://", "")).slice(0, 60); if (i) s.appendChild(document.createTextNode(" \u00B7 ")); s.appendChild(a); });
    }
    const rLink = addBlock("", "small");
    const a = document.createElement("a"); a.href = "mtskheta/?lang=" + lang + "#" + c.id; a.target = "_blank"; a.rel = "noopener"; a.className = "cbtn"; a.textContent = L.mtOpenRoute;
    rLink.appendChild(a);
    actions(el, null, fbRef("MT", c.id, el));
    showPopup(CARD_WIDTH, lngLat, el);
  }
  function ensurePlaces() {
    if (placesLoading) return placesLoading;
    const wait = 3000 - (Date.now() - placesFailedAt);                // after a failure (getJSON has tried four times) the next try is not earlier than after 3 s: it is made by a timer when the layer is still wanted
    if (wait > 0) { if (!placesTimer) placesTimer = setTimeout(() => { placesTimer = null; if (!places && ($("showPlaces").checked || !$("search").hidden)) ensurePlaces(); }, wait + 50); return null; }
    placesLoading = getJSON("data/places.json").then((d) => { places = d; searchIndex = null; addPlaces(); updatePlacesUi(); if (!$("search").hidden) renderSearch(); }).catch((e) => { console.error("places", e && e.message); places = null; placesLoading = null; placesFailedAt = Date.now(); });
    return placesLoading;
  }
  const folkNames = (c) => [...(c.f || []).flatMap((x) => Object.values(x.n)), ...Object.values(c.o || {}), ...Object.values(c.al || {})];                                   // the folk names of a place or a building (and the former and other names of a park: they join the search)
  const PU = (k) => (places && places.ui && places.ui[k] && (places.ui[k][lang] || places.ui[k].en)) || "";
  const placeName = (c) => c.n[lang] || c.n.en || c.n.ru || c.n.ka;                              // a name that lacks a language (a park that OSM names in Georgian only) is shown in the language that exists
  const PL_NATURAL = new Set(["hill", "area", "district"]);
  const placeFeats = () => places.items.map((c) => ({ type: "Feature", geometry: { type: "Point", coordinates: [c.lon, c.lat] }, properties: { id: c.id, kind: c.k, label: placeName(c), from: c.from != null ? c.from : (PL_NATURAL.has(c.k) ? -99999 : MAX) } }));
  const PLACE_SHAPE = { garden: "leaf", bridge: "bridge", hill: "hill", market: "market", cemetery: "cem", square: "sq", building: "bldg", district: "sq", area: "sq" };
  function addPlaces() {
    if (!places || !places.items.length || map.getSource("places")) return;
    if (!map.isStyleLoaded()) { map.once("idle", addPlaces); return; }                       // as for mpAdd: the layer is added at the next idle
    for (const [k, c] of Object.entries(PL_COLOR)) {
      const id = "pl-" + k;
      if (!map.hasImage(id)) map.addImage(id, makeMapIcon(PLACE_SHAPE[k] || "sq", c), { pixelRatio: 2 });
    }
    map.addSource("places", { type: "geojson", data: { type: "FeatureCollection", features: placeFeats() } });
    const AREA_PAL = ["#e03131", "#1971c2", "#2f9e44", "#f08c00", "#7048e8", "#0c8599", "#c2255c", "#5c940d", "#d9480f", "#364fc7"];
    map.addSource("places-area", { type: "geojson", data: { type: "FeatureCollection", features: places.items.filter((c) => c.g).map((c, idx) => ({ type: "Feature", geometry: c.g, properties: { id: c.id, kind: c.k, from: c.from != null ? c.from : (PL_NATURAL.has(c.k) ? -99999 : MAX), col: c.k === "area" ? PL_COLOR.area : AREA_PAL[idx % AREA_PAL.length] } })) } });
    map.addLayer({ id: "places-area-fill", type: "fill", source: "places-area", layout: { visibility: "none" }, paint: { "fill-color": ["get", "col"], "fill-opacity": 0.10 } });
    map.addLayer({ id: "places-area-line", type: "line", source: "places-area", layout: { visibility: "none" }, paint: { "line-color": ["get", "col"], "line-width": 2, "line-opacity": 0.9 } });
    map.addLayer({ id: "places-pt", type: "symbol", source: "places", layout: { visibility: "none",
      "icon-image": ["concat", "pl-", ["get", "kind"]],
      "icon-size": ["interpolate", ["linear"], ["zoom"], 11, 0.88, 17, 1.28],
      "icon-allow-overlap": true } });
    map.addLayer({ id: "places-lb", type: "symbol", source: "places", minzoom: 13, layout: { visibility: "none", "text-field": ["get", "label"], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-offset": [0, 1.1], "text-anchor": "top", "text-optional": true },
      paint: { "text-color": "#7a1f45", "text-halo-color": "#ffffff", "text-halo-width": 2 } });
    onLayerClick("places-pt", (e) => {
      if (!claimClick(e)) return;
      const f = e.features && e.features[0], c = f && places.items.find((x) => x.id === f.properties.id);
      if (c) popupPlace(c, e.lngLat);
    });
    map.on("mouseenter", "places-pt", () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "places-pt", () => { map.getCanvas().style.cursor = ""; });
    updatePlaces();
  }
  function updatePlaces() {
    const on = layerOn("showPlaces");
    if (on && !places) ensurePlaces();
    syncLegend("showPlaces", "placesLegend");
    if (places && !map.getSource("places")) addPlaces();
    if (!map.getLayer("places-pt")) return;
    for (const id of ["places-area-fill", "places-area-line", "places-pt", "places-lb"]) { map.setLayoutProperty(id, "visibility", on ? "visible" : "none"); map.moveLayer(id); }
    const flt = ["<=", ["get", "from"], year];
    map.setFilter("places-pt", flt); map.setFilter("places-lb", flt);
    applyPlaceAreas();
  }
  // the outlines of quarters and squares (the OSM contours) are drawn only when their own box is on; the outline of an area of the past (the hippodrome) goes with the layer
  function applyPlaceAreas() {
    const row = $("rowPlaceAreas");
    if (row) row.hidden = !$("showPlaces").checked;
    if (!map.getLayer("places-area-fill")) return;
    const yf = ["<=", ["get", "from"], year];
    const f = $("showPlaceAreas").checked ? yf : ["all", ["==", ["get", "kind"], "area"], yf];
    for (const id of ["places-area-fill", "places-area-line"]) map.setFilter(id, f);
  }
  function updatePlacesUi() {
    const box = $("placesLegend");
    if (box) {
      box.textContent = "";
      const kinds = places ? [...new Set(places.items.map((c) => c.k))] : [];
      for (const k of Object.keys(PL_COLOR)) if (kinds.includes(k)) { const s = document.createElement("span"); s.className = "ico"; s.appendChild(makeSvgIcon(PLACE_SHAPE[k] || "sq", PL_COLOR[k])); s.appendChild(document.createTextNode(PU("kind_" + k))); box.appendChild(s); }
      syncLegend("showPlaces", "placesLegend");
    }
    const src = map && map.getSource && map.getSource("places");
    if (src && places) setOverlayData(src, { type: "FeatureCollection", features: placeFeats() });
  }
  // the folk (slang) names of a place or of a building (c.f): the name in the languages that exist, what it means (own text of the answer with quotes), the pages
  const hostLabel = (u, l) => { const h = new URL(u).hostname; return /wikipedia[.]org$/.test(h) ? "Wikipedia (" + (l || h.split(".")[0]) + ")" : h.replace(/^www[.]/, ""); };
  function folkBlock(el, c, U) {
    for (const x of c.f || []) {
      const d = document.createElement("div"), kk = document.createElement("span"), b = document.createElement("b");
      kk.className = "k"; kk.textContent = U("folk") + ": "; d.appendChild(kk);
      b.textContent = "«" + [...new Set([x.n[lang], x.n.ka, x.n.ru, x.n.en].filter(Boolean))].join(" / ") + "»"; d.appendChild(b);
      el.appendChild(d);
      const m = x.m && (x.m[lang] || x.m.en);
      if (m) { const t2 = document.createElement("div"); t2.className = "small"; t2.textContent = m; el.appendChild(t2); }
      const s2 = document.createElement("div"); s2.className = "small src";
      s2.appendChild(document.createTextNode(U("src") + ": "));
      x.s.forEach((q, i) => { if (i) s2.appendChild(document.createTextNode("; ")); const a = document.createElement("a"); a.href = q.u; a.target = "_blank"; a.rel = "noopener"; a.textContent = hostLabel(q.u, q.l); s2.appendChild(a); });
      el.appendChild(s2);
    }
  }
  function popupPlace(c, lngLat) {
    reopenPopup = () => popupPlace(c, lngLat);
    const { el, addRow, addBlock } = createCard({ category: PU("kind_" + c.k), catColor: PL_COLOR[c.k] || CAT_COLOR.place, title: placeName(c) });
    const add = (txt, cls) => addBlock(txt, cls || "");
    const desc = c.a || c.d;
    if (desc) add(desc[lang] || desc.en || desc.ru, "card-body");
    for (const [fld, key] of [["o", "old_name"], ["al", "alt_name"]]) if (c[fld]) addRow(PU(key), [...new Set([c[fld][lang], c[fld].ka, c[fld].ru, c[fld].en].filter(Boolean))].join(" / "));
    if (c.e) addRow(PU("etym"), c.e[lang] || c.e.en);
    else if ((desc || c.e) && !c.ne) add(PU("no_etym"), "small");
    if (c.e && c.s.eq && c.s.eq.k === "dictionary") add(PU("dict_note"), "small");     // the meaning of a common word, not a source of the origin of the toponym
    if (c.g && c.k === "area") add(PU("area_note"), "small");                         // the contour of an area is not the exact boundary of the object of the past
    folkBlock(el, c, PU);
    if (c.ph) cardPhotos(el, { ph: c.ph, name: { [lang]: placeName(c) } });
    if (c.ap) add(PU("approx"), "small");                           // a district of several streets: the point is on one of them
    if (c.pk && !desc) add(PU("park_note"), "small");                 // a park or garden that only OpenStreetMap names: note about the source
    const s = add("", "src");
    s.appendChild(document.createTextNode(PU("src") + ": "));
    const srcLabel = (u, l) => { const h = new URL(u).hostname; return /wikipedia\.org$/.test(h) ? "Wikipedia (" + (l || h.split(".")[0]) + ")" : h.replace(/^www\./, ""); };
    const links = (desc || c.pk) && c.s && c.s.u ? [[c.s.u, c.s.l]] : []; // the page of the description (a place that exists only for its folk name has none: the pages of its names are in the folk block)
    if (c.s.eq && c.s.eq.u && c.s.eq.u !== c.s.u) links.push([c.s.eq.u, c.s.eq.l]);
    for (const x of (c.s.eq && c.s.eq.more) || []) if (!links.some((l) => l[0] === x.u)) links.push([x.u, x.l]);               // the origin of the name may come from another page than the description
    if (c.wp) links.push([c.wp, new URL(c.wp).hostname.split(".")[0]]);                  // the article that the OSM tag names (a link only)
    links.forEach(([u, l], i) => { if (i) s.appendChild(document.createTextNode("; ")); const a = document.createElement("a"); a.href = u; a.target = "_blank"; a.rel = "noopener"; a.textContent = srcLabel(u, l); s.appendChild(a); });
    if (c.s.eq && c.s.eq.p) s.appendChild(document.createTextNode("; " + PU("enc") + " " + c.s.eq.p));
    if (c.s.b) s.appendChild(document.createTextNode((links.length ? "; " : "") + (c.s.b[lang] || c.s.b.en)));   // a book as a source of the description (no link): the title and the pages in the language of the page
    if (!links.length && !c.s.b) s.remove();
    actions(el, () => openInfo((body) => {
      infoLine(body, placeName(c) + ":");
      if (desc && c.s && c.s.aq) infoLine(body, PU("quote") + " (" + c.s.l + "): “" + c.s.aq + "”", "small");
      for (const x of c.f || []) for (const q of x.s) infoLine(body, PU("folk") + " «" + (x.n[lang] || x.n.ka || x.n.ru || x.n.en) + "» — " + PU("quote") + " (" + q.l + "): “" + q.q + "”", "small");
      if (c.s.eq) infoLine(body, PU("etym") + " — " + PU("quote") + " (" + c.s.eq.l + (c.s.eq.p ? ", " + PU("enc") + " " + c.s.eq.p : "") + "): “" + c.s.eq.q + "”", "small");
      for (const x of (c.s.eq && c.s.eq.more) || []) infoLine(body, PU("quote") + " (" + x.l + "): “" + x.q + "”", "small");      // the meaning of every part of a name has its own quote
      for (const x of (c.x && c.x.q) || []) infoLine(body, PU("quote") + " (" + x.l + "): “" + x.q + "”", "small");
      for (const u of new Set([(desc || c.pk) && c.s ? c.s.u : null, c.wp, ...(c.f || []).flatMap((x) => x.s.map((q) => q.u)), c.s.eq && c.s.eq.u, ...(((c.s.eq && c.s.eq.more) || []).map((x) => x.u))].filter(Boolean))) { const d = infoLine(body, "", "small"), l = document.createElement("a"); l.href = u; l.target = "_blank"; l.rel = "noopener"; l.textContent = decodeURI(u); d.appendChild(l); }
      infoLine(body, PU("attr"), "small");
      infoLine(body, "OpenStreetMap contributors (ODbL): geometry");
    }), { id: c.id, name: c.n.en, reg: "-", link: "pl:" + c.id });
    showPopup(CARD_WIDTH, lngLat, el);
  }
  // monuments, sculptures and memorial plaques: two lazy layers (data/sculptures.json, data/plaques.json), clustered; a monument appears in the year of its installation, a plaque in the first year of the life that
  // its inscription names (never the year of the plaque); the objects without a year are shown by a sub box; an object without a name is labelled by its type and the nearest street
  const MON_COLOR = { sculpture: "#e67700", bust: "#862e9c", monument: "#1864ab", statue: "#c92a2a", memorial: "#343a40", relief: "#0b7285" }, PLQ_COLOR = "#a61e4d";
  const MOD_COLOR = "#364fc7";                                       // the buildings of Soviet modernism: a third layer of the same kind (data/modernism.json), every building has a year of the end of the building
  const MP = { mon: { file: "data/sculptures.json", chk: "showMon", sub: "showMonUndated", leg: "monLegend" }, plq: { file: "data/plaques.json", chk: "showPlq", sub: "showPlqUndated", leg: "plqLegend" }, mod: { file: "data/modernism.json", chk: "showMod", sub: null, leg: "modLegend" } };
  const mpU = (k, key) => { const m = MP[key].data; return (m && m.ui && m.ui[k] && (m.ui[k][lang] || m.ui[k].en)) || ""; };
  function mpLoad(key) {
    const m = MP[key];
    if (m.loading) return m.loading;
    const wait = 3000 - (Date.now() - (m.failedAt || 0));            // as for the places: a new try after a failure not earlier than after 3 s, by a timer while the layer is switched on
    if (wait > 0) { if (!m.timer) m.timer = setTimeout(() => { m.timer = null; if (!m.data && $(m.chk).checked) mpLoad(key); }, wait + 50); return null; }
    m.loading = getJSON(m.file).then((d) => { m.data = d; m.byId = new Map(d.items.map((c) => [c.id, c])); searchIndex = null; mpAdd(key); updateMPUi(); }).catch((e) => { console.error(key, e && e.message); m.data = null; m.loading = null; m.failedAt = Date.now(); });
    return m.loading;
  }
  function mpName(key, c) {
    const nm = c.n[lang] || c.n.en || c.n.ru || c.n.ka;
    if (nm) return nm;
    const s = c.st && MP[key].data.streets[c.st];
    return (mpU("k_" + (key === "plq" ? "plaque" : c.k), key)) + (s ? ", " + (s[lang] || s.en) : "");
  }
  let sliding = false;
  function mpVisible(key, c) { return (c.y != null ? c.y <= year : !!(MP[key].sub && $(MP[key].sub).checked)) && (c.y1 == null || c.y1 > year); }          // y1: the first year without the monument (demolished, removed)
  function mpYearFilter(key) {
    const subOn = !!(MP[key].sub && $(MP[key].sub).checked);
    const vis = subOn ? ["any", ["get", "undated"], ["<=", ["get", "y"], year]] : ["all", ["!", ["get", "undated"]], ["<=", ["get", "y"], year]];
    return ["all", ["!", ["has", "point_count"]], vis, [">", ["get", "y1"], year]];
  }
  function mpFeats(key, all = false) {
    const items = all ? MP[key].data.items : MP[key].data.items.filter((c) => mpVisible(key, c));
    return items.map((c) => ({ type: "Feature", geometry: { type: "Point", coordinates: [c.lon + (key === "mon" && String(c.id).startsWith("CUR_metro_") ? 0.00022 : 0), c.lat] }, properties: { id: c.id, kind: c.k || "plaque", label: mpName(key, c), undated: c.y == null, y: c.y != null ? c.y : -99999, y1: c.y1 != null ? c.y1 : 99999 } }));
  }
  function mpAdd(key) {
    const m = MP[key];
    if (!m.data || !m.data.items.length || map.getSource(key + "s")) return;
    if (!map.isStyleLoaded()) { map.once("idle", () => mpAdd(key)); return; }                // the style is busy (other sources are loading): the layer is added at the next idle, not forgotten
    const base = key === "mon" ? "#1864ab" : key === "mod" ? MOD_COLOR : PLQ_COLOR;
    if (key === "mon") for (const [k, c] of Object.entries(MON_COLOR)) { if (!map.hasImage("mon-" + k)) map.addImage("mon-" + k, makeMapIcon("mon", c), { pixelRatio: 2 }); }
    else if (key === "mod") { if (!map.hasImage("mod-item")) map.addImage("mod-item", makeMapIcon("mod", MOD_COLOR), { pixelRatio: 2 }); }
    else { if (!map.hasImage("plq-item")) map.addImage("plq-item", makeMapIcon("plq", PLQ_COLOR), { pixelRatio: 2 }); }
    const clustered = key !== "mod";
    map.addSource(key + "s", clustered ? { type: "geojson", cluster: true, clusterMaxZoom: 15, clusterRadius: 38, data: { type: "FeatureCollection", features: mpFeats(key) } } : { type: "geojson", data: { type: "FeatureCollection", features: mpFeats(key, true) } });
    if (clustered) {
      map.addLayer({ id: key + "-cl", type: "circle", source: key + "s", filter: ["has", "point_count"], layout: { visibility: "none" }, paint: { "circle-color": base, "circle-opacity": 0.85, "circle-radius": ["step", ["get", "point_count"], 13, 10, 17, 40, 22], "circle-stroke-color": "#fff", "circle-stroke-width": 2 } });
      map.addLayer({ id: key + "-cn", type: "symbol", source: key + "s", filter: ["has", "point_count"], layout: { visibility: "none", "text-field": ["get", "point_count_abbreviated"], "text-font": ["Noto Sans Bold"], "text-size": 12 }, paint: { "text-color": "#fff" } });
    }
    map.addLayer({ id: key + "-pt", type: "symbol", source: key + "s", filter: mpYearFilter(key), layout: { visibility: "none",
      "icon-image": key === "mon" ? ["concat", "mon-", ["get", "kind"]] : key === "mod" ? "mod-item" : "plq-item",
      "icon-size": ["interpolate", ["linear"], ["zoom"], 12, 0.88, 17, 1.28],
      "icon-allow-overlap": true },
      paint: { "icon-opacity": ["case", ["get", "undated"], 0.55, 1] } });
    if (key === "mon") {
      if (map.getLayer("tr-pt")) map.moveLayer("tr-pt");
      if (map.getLayer("tr-pt-m")) map.moveLayer("tr-pt-m");
    }
    map.addLayer({ id: key + "-lb", type: "symbol", source: key + "s", minzoom: 16, filter: mpYearFilter(key), layout: { visibility: "none", "text-field": ["get", "label"], "text-font": ["Noto Sans Bold"], "text-size": 11, "text-offset": [0, 1.1], "text-anchor": "top", "text-optional": true }, paint: { "text-color": "#212529", "text-halo-color": "#ffffff", "text-halo-width": 2 } });
    onLayerClick(key + "-pt", (e) => {
      if (!claimClick(e)) return;
      const box = [[e.point.x - 10, e.point.y - 10], [e.point.x + 10, e.point.y + 10]];
      const raw = visibleFeatures(e.point, box, [key + "-pt"]);
      const seen = new Set(), hits = [];
      for (const f of (raw.length ? raw : (e.features || []))) {
        const id = f.properties && f.properties.id;
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const c = m.byId.get(id);
        if (c) hits.push(c);
      }
      if (hits.length === 1) return popupMP(key, hits[0], e.lngLat);
      if (hits.length > 1) {
        const renderPick = () => {
          reopenPopup = renderPick;
          const el = document.createElement("div"); el.className = "pop";
          const h3 = document.createElement("h3"); h3.textContent = `${mpU("k_" + (key === "plq" ? "plaque" : (hits[0].k || "mon")), key)} (${hits.length})`;
          el.appendChild(h3);
          for (const c of hits) {
            el.appendChild(makePickItem(mpName(key, c) + (c.y ? " (" + c.y + ")" : ""), () => popupMP(key, c, e.lngLat)));
          }
          actions(el, null, { id: (key === "mon" ? "MON:" : key === "mod" ? "MOD:" : "PLQ:") + hits[0].id, name: hits[0].n.en || "", reg: "-", link: (key === "mon" ? "mn:" : key === "mod" ? "md:" : "pq:") + hits[0].id });
          showPopup(PICK_WIDTH, e.lngLat, el);
        };
        renderPick();
      }
    });
    if (clustered) {
      onLayerClick(key + "-cl", (e) => {
        const f = e.features[0];
        mapAt(e.point).getSource(key + "s").getClusterExpansionZoom(f.properties.cluster_id).then((z) => map.easeTo({ center: f.geometry.coordinates, zoom: z + 0.5 }));
      });
    }
    for (const l of (clustered ? [key + "-pt", key + "-cl"] : [key + "-pt"])) { map.on("mouseenter", l, () => { map.getCanvas().style.cursor = "pointer"; }); map.on("mouseleave", l, () => { map.getCanvas().style.cursor = ""; }); }
    m.sig = null; m.langSig = lang;
    updateMP(key);
    if (key === "mod" && layerOn(m.chk)) update();
  }
  function updateMP(key) {
    const m = MP[key], on = layerOn(m.chk);
    if (m.sub) $(m.sub).closest("label").hidden = !on;
    if (on && !m.data) mpLoad(key);
    syncLegend(m.chk, m.leg);
    if (m.data && !map.getSource(key + "s")) mpAdd(key);
    if (!map.getSource(key + "s")) return;
    clearTimeout(m.timer);
    if (on) {
      const flt = mpYearFilter(key);
      map.setFilter(key + "-pt", flt);
      map.setFilter(key + "-lb", flt);
      if (key === "mod") {
        if (m.langSig !== lang) { m.langSig = lang; setOverlayData(map.getSource(key + "s"), { type: "FeatureCollection", features: mpFeats(key, true) }); }
      } else {
        const curSig = () => [year, m.sub ? $(m.sub).checked : "", lang].join("|");
        if (m.sig !== curSig()) {
          const applyData = () => {
            const s = curSig();
            if (m.sig === s || !map.getSource(key + "s")) return;
            m.sig = s;
            setOverlayData(map.getSource(key + "s"), { type: "FeatureCollection", features: mpFeats(key) });
          };
          if (sliding) m.timer = setTimeout(applyData, 160);
          else applyData();
        }
      }
    }
    for (const l of (key === "mod" ? ["pt", "lb"] : ["cl", "cn", "pt", "lb"])) { map.setLayoutProperty(key + "-" + l, "visibility", on ? "visible" : "none"); map.moveLayer(key + "-" + l); }
  }
  function updateMPUi() {
    for (const key of ["mon", "plq", "mod"]) {
      const box = $(MP[key].leg), m = MP[key];
      if (box) {
        box.textContent = "";
        const kinds = m.data ? [...new Set(m.data.items.map((c) => c.k))].filter(Boolean) : [];
        for (const k of Object.keys(MON_COLOR)) if (key === "mon" && kinds.includes(k)) { const s = document.createElement("span"); s.className = "ico"; s.appendChild(makeSvgIcon("mon", MON_COLOR[k])); s.appendChild(document.createTextNode(mpU("k_" + k, key))); box.appendChild(s); }
        if (key === "plq" && m.data) { const s = document.createElement("span"); s.className = "ico"; s.appendChild(makeSvgIcon("plq", PLQ_COLOR)); s.appendChild(document.createTextNode(mpU("k_plaque", key))); box.appendChild(s); }
        if (key === "mod" && m.data) { const s = document.createElement("span"); s.className = "ico"; s.appendChild(makeSvgIcon("mod", MOD_COLOR)); s.appendChild(document.createTextNode(mpU("k_modernism", key))); box.appendChild(s); }
        syncLegend(m.chk, m.leg);
      } else {                                                        // a layer of one kind (plaques, modernism) has no legend line of its own: its icon sits in the row of the box
        const lb = $(m.chk).closest("label");
        if (lb && !lb.querySelector(".lico")) {
          const sp = lb.querySelector("span"), ico = makeSvgIcon(key === "mod" ? "mod" : "plq", key === "mod" ? MOD_COLOR : PLQ_COLOR);
          ico.style.marginTop = "2px";
          if (sp) lb.insertBefore(ico, sp);
        }
      }
      if (m.sig) m.sig = null;
      updateMP(key);
    }
  }
  // a building of Soviet modernism: the year, architects, what it was built for and what it is now, the condition, the description, folk names, a photograph, the sources (every source has its quotation in the details)
  const MOD_ARCH_I18N = {
    "Archil Kurdiani": { ru: "Арчил Курдиани", ka: "არჩილ ქურდიანი" },
    "David Kajaia": { ru: "Давид Каджая", ka: "დავით ქაჯაია" },
    "G. Modzmanashvili": { ru: "Г. Модзманашвили", ka: "გ. მოძმანაშვილი" },
    "Gari Bichiashvili": { ru: "Гари Бичиашвили", ka: "გარი ბიჩიაშვილი" },
    "George Chakhava": { ru: "Георгий Чахава", ka: "გიორგი ჩახავა" },
    "Germane Ghudushauri": { ru: "Германе Гудушаури", ka: "გერმანე ღუდუშაური" },
    "Gia Kurdiani": { ru: "Гия Курдиани", ka: "გია ქურდიანი" },
    "Givi Lezhava": { ru: "Гиви Лежава", ka: "გივი ლეჟავა" },
    "Gizo Potskhishvili": { ru: "Гизо Поцхишвили", ka: "გიზო ფოცხიშვილი" },
    "Guram Abuladze": { ru: "Гурам Абуладзе", ka: "გურამ აბულაძე" },
    "I. Chkhenkeli": { ru: "И. Чхенкели", ka: "ი. ჩხენკელი" },
    "I. Tskhomelidze": { ru: "И. Цхомелидзе", ka: "ი. ცხომელიძე" },
    "Iosif Liberman": { ru: "Иосиф Либерман", ka: "იოსებ ლიბერმანი" },
    "Jimsher Papinashvili": { ru: "Джимшер Папинашвили", ka: "ჯიმშერ პაპინაშვილი" },
    "Levan Mamaladze": { ru: "Леван Мамаладзе", ka: "ლევან მამალაძე" },
    "N. Lomsadze": { ru: "Н. Ломсадзе", ka: "ნ. ლომსაძე" },
    "O. Loleishvili": { ru: "О. Лолеишвили", ka: "ო. ლოლეიშვილი" },
    "Otar Kalandarishvili": { ru: "Отар Каландаришвили", ka: "ოთარ კალანდარიშვილი" },
    "Ramaz Kiknadze": { ru: "Рамаз Кикнадзе", ka: "რამაზ კიკნაძე" },
    "Shota Gvantseladze": { ru: "Шота Гванцеладзе", ka: "შოთა გვანცელაძე" },
    "Shota Kavlashvili": { ru: "Шота Кавлашвили", ka: "შოთა ყავლაშვილი" },
    "T. Iashvili": { ru: "Т. Иашвили", ka: "თ. იაშვილი" },
    "Temo Japaridze": { ru: "Темо Джапаридзе", ka: "თემო ჯაფარიძე" },
    "V. Peikrishvili": { ru: "В. Пеикришвили", ka: "ვ. ფეიქრიშვილი" },
    "Vazha Orbeladze": { ru: "Важа Орбеладзе", ka: "ვაჟა ორბელაძე" },
    "Victor Djorbenadze": { ru: "Виктор Джорбенадзе", ka: "ვიქტორ ჯორბენაძე" },
    "Vladimer Nasaridze": { ru: "Владимер Насаридзе", ka: "ვლადიმერ ნასარიძე" },
    "Vladimir Aleksi-Meskhishvili": { ru: "Владимир Алекси-Месхишвили", ka: "ვლადიმერ ალექსი-მესხიშვილი" },
    "Vladimir Kurtishvili": { ru: "Владимир Куртишвили", ka: "ვლადიმერ კურტიშვილი" },
    "Yuri Kasradze": { ru: "Юрий Касрадзе", ka: "იური კასრაძე" },
    "Zurab Jalaghania": { ru: "Зураб Джалагания", ka: "ზურაბ ჯალაღანია" },
    "Zurab Tsereteli": { ru: "Зураб Церетели", ka: "ზურაბ წერეთელი" },
  };
  function popupMod(c, lngLat) {
    const d = MP.mod.data, U = (k) => mpU(k, "mod");
    reopenPopup = () => popupMod(c, lngLat);
    const { el, addRow, addBlock } = createCard({ category: U("k_modernism"), catColor: CAT_COLOR.mod, title: c.n[lang] || c.n.en });
    const add = (txt, cls) => addBlock(txt, cls || "");
    addRow(U("built"), c.y != null ? String(c.y) : "");
    addRow(U("architects"), (c.ar || []).map((a) => lang === "en" ? a : (MOD_ARCH_I18N[a]?.[lang] || a)).join(", "));
    addRow(U("was"), c.ft && (c.ft[lang] || c.ft.en));
    addRow(U("now"), c.fn && (c.fn[lang] || c.fn.en));
    addRow(U("status"), U("st_" + c.st));
    if (c.d && (c.d[lang] || c.d.en)) addBlock(c.d[lang] || c.d.en, "card-body");
    folkBlock(el, c, U);
    if (c.detail?.[lang]) {
      const line = add(c.detail[lang]);
      const source = document.createElement("a");
      source.href = c.detail.source;
      source.target = "_blank";
      source.rel = "noopener";
      source.textContent = hostLabel(c.detail.source, lang);
      line.append(" ", source);
    }
    if (c.rid) appendPassport(el, c.rid);
    mpPhoto(el, c, d, U, c.n[lang] || c.n.en, add);
    const nonWikiS = c.s.filter((q) => q.u.indexOf("wikipedia.org") < 0);
    const wikiS = c.s.filter((q) => q.u.indexOf("wikipedia.org") >= 0);
    if (nonWikiS.length) {
      const s = add("", "src");
      s.appendChild(document.createTextNode(U("src") + ": "));
      nonWikiS.forEach((q, i) => { if (i) s.appendChild(document.createTextNode("; ")); const a = document.createElement("a"); a.href = q.u; a.target = "_blank"; a.rel = "noopener"; a.textContent = hostLabel(q.u, q.l); s.appendChild(a); });
    }
    if (wikiS.length) {
      const moreLbl = t().moreInfo || "Further reading";
      const ws = add("", "src");
      ws.appendChild(document.createTextNode(moreLbl + ": "));
      wikiS.forEach((q, i) => { if (i) ws.appendChild(document.createTextNode("; ")); const a = document.createElement("a"); a.href = q.u; a.target = "_blank"; a.rel = "noopener"; a.textContent = hostLabel(q.u, q.l); ws.appendChild(a); });
    }
    const origin = { osm: "OpenStreetMap contributors (ODbL): geometry", wikidata: "Wikidata: coordinates", wikipedia: "Wikipedia: coordinates", page: "coordinates: " + (c.g && c.g.ref) }[c.g && c.g.how] || "";
    appendBuildingExtras(el, "md:" + c.id, c);
    actions(el, () => openInfo((body) => {
      infoLine(body, (c.n[lang] || c.n.en) + ":");
      for (const q of c.s) infoLine(body, U("quote") + " (" + q.l + ", " + q.f + "): “" + q.q + "”", "small");
      for (const x of c.f || []) for (const q of x.s) infoLine(body, U("folk") + " «" + (x.n[lang] || x.n.ka || x.n.ru || x.n.en) + "» — " + U("quote") + " (" + q.l + "): “" + q.q + "”", "small");
      for (const u of new Set([...c.s.map((q) => q.u), ...(c.f || []).flatMap((x) => x.s.map((q) => q.u))])) { const dd = infoLine(body, "", "small"), l = document.createElement("a"); l.href = u; l.target = "_blank"; l.rel = "noopener"; l.textContent = decodeURI(u); dd.appendChild(l); }
      if (c.wd) infoLine(body, "Wikidata: " + c.wd, "small");
      infoLine(body, U("attr"), "small");
      if (origin) infoLine(body, origin, "small");
    }), { id: "MOD:" + c.id, name: c.n.en || "", reg: "-", link: "md:" + c.id });
    showPopup("340px", lngLat, el);
  }
  // the photograph of a card of the monuments layers (data of the layer: photos[file] = {thumb, page, author, license}); c.phn: found by the coordinates only
  function mpPhoto(el, c, d, U, alt, add) {
    const titles = String(c.ph || "").split("|").filter((x) => d.photos[x] && d.photos[x].thumb).slice(0, MAX_PHOTOS);   // "a|b|c": up to four photographs, the first large
    if (!titles.length) return;
    const box = document.createElement("div"); box.className = "photos"; if (titles.length > 3) box.classList.add("n4");
    titles.forEach((ti, i) => {
      const f = d.photos[ti];
      const fig = document.createElement("figure"), a = document.createElement("a"), img = document.createElement("img");
      fig.className = i === 0 ? "ph main" : "ph small"; a.href = f.page; a.target = "_blank"; a.rel = "noopener"; img.src = f.thumb; img.loading = "lazy"; img.alt = alt; if (f.w && f.h) { img.width = f.w; img.height = f.h; } a.appendChild(img); fig.appendChild(a);
      zoomable(a, titles.map((x) => d.photos[x]), i, alt);
      box.appendChild(fig);
    });
    el.appendChild(box);
    const cr = add("", "small phcred");
    cr.appendChild(document.createTextNode(U("photo") + " · "));
    titles.forEach((ti, i) => {
      const f = d.photos[ti];
      if (i) cr.appendChild(document.createTextNode("; "));
      cr.appendChild(document.createTextNode([f.author || "?", f.license || ""].filter(Boolean).join(" · ") + " · "));
      const l = document.createElement("a"); l.href = f.page; l.target = "_blank"; l.rel = "noopener"; l.textContent = photoSrc(f); cr.appendChild(l);
    });
    if (c.phn) add(t().photo, "small");                                       // found by the coordinates only: it may show a neighbouring object
  }
  function popupMP(key, c, lngLat) {
    if (key === "mod") return popupMod(c, lngLat);
    const m = MP[key], d = m.data, U = (k) => mpU(k, key);
    reopenPopup = () => popupMP(key, c, lngLat);
    const { el, addRow, addBlock } = createCard({ category: U("k_" + (key === "plq" ? "plaque" : c.k)), catColor: CAT_COLOR.mp, title: mpName(key, c) });
    const add = (txt, cls) => addBlock(txt, cls || "");
    if (key === "mon") addRow(U("year"), c.y != null ? String(c.y) : U("year_unknown"));
    else if (c.y != null) add(U("lived_from").replace("{y}", c.y), "small");
    if (key === "mon") { const tr3 = (v) => v && typeof v === "object" ? (v[lang] || v.en || v.ru || v.ka) : v; addRow(U("sculptor"), tr3(c.sc)); addRow(U("architect"), tr3(c.ar)); addRow(U("material"), c.mat ? U("mat_" + c.mat) : ""); }
    const s = c.st && d.streets[c.st];
    if (s) addRow(U("where"), s[lang] || s.en);
    if (c.d && c.d[lang]) { if (c.dw) add(U(key === "plq" ? "from_wiki_person" : "from_wiki"), "k"); add(c.d[lang], "card-body small"); }          // the description of OSM / Wikipedia, in the language that exists; a Wikipedia text is labelled (about the person on a plaque)
    if (key === "plq" && c.ins) add(U("inscription") + ": " + ((c.inst && c.inst[lang]) || c.ins), "small");
    mpPhoto(el, c, d, U, mpName(key, c), add);
    const wl = [lang, "en", "ka", "ru"].find((l2) => c.w && c.w[l2]);
    if (wl) {
      const x = add("", "src"), a = document.createElement("a");
      if (!c.dw && c.d) x.appendChild(document.createTextNode(t().wikiExtraBooks || ""));
      a.href = c.w[wl]; a.target = "_blank"; a.rel = "noopener"; a.textContent = "Wikipedia (" + wl + ")";
      x.appendChild(a);
    }
    actions(el, () => openInfo((body) => { infoLine(body, mpName(key, c) + ":"); for (const q of c.dq || []) infoLine(body, U("quote") + " (" + q.l + "): “" + q.q + "”", "small"); infoLine(body, U("attr"), "small"); infoLine(body, "OpenStreetMap contributors (ODbL): geometry"); }), { id: (key === "mon" ? "MON:" : "PLQ:") + c.id, name: c.n.en || "", reg: "-", link: (key === "mon" ? "mn:" : "pq:") + c.id });
    showPopup(CARD_WIDTH, lngLat, el);
  }
  for (const id of ["showMon", "showMonUndated", "showPlq", "showPlqUndated", "showMod"]) $(id).addEventListener("change", () => id === "showMod" ? update() : updateMP(id.startsWith("showMon") ? "mon" : "plq"));
  const THM_META = {
    noble: { id: "showThmNoble", col: "#8e44ad", key: "showThmNoble" },
    church_state: { id: "showThmChurch", col: "#b8860b", key: "showThmChurch" },
    catholic: { id: "showThmCatholic", col: "#1971c2", key: "showThmCatholic" },
    german: { id: "showThmGerman", col: "#2b8a3e", key: "showThmGerman" },
    italian: { id: "showThmItalian", col: "#12b886", key: "showThmItalian" },
    medieval: { id: "showThmMedieval", col: "#c92a2a", key: "showThmMedieval" },
    travelers: { id: "showThmTravelers", col: "#0c8599", key: "showThmTravelers" },
    city_life: { id: "showThmCity", col: "#e67700", key: "showThmCity" },
    archaeology: { id: "showThmArchaeology", col: "#795548", key: "showThmArchaeology" },
    muslim: { id: "showThmMuslim", col: "#087f5b", key: "showThmMuslim" },
    zoroastrian: { id: "showThmZoroastrian", col: "#e8590c", key: "showThmZoroastrian" },
    pre_christian: { id: "showThmPreChristian", col: "#5f3dc4", key: "showThmPreChristian" },
    armenian: { id: "showThmArmenian", col: "#c2255c", key: "showThmArmenian" },
    russian: { id: "showThmRussian", col: "#364fc7", key: "showThmRussian" },
    jewish: { id: "showThmJewish", col: "#1864ab", key: "showThmJewish" },
    communities: { id: "showThmCommunities", col: "#5c940d", key: "showThmCommunities" },
    legends: { id: "showThmLegends", col: "#495057", key: "showThmLegends" },
  };
  let themesData = null, themesLoading = null;
  function activeThemes() { return Object.entries(THM_META).filter(([, m]) => layerOn(m.id)).map(([k]) => k); }
  function ensureThemes() {
    if (themesData) return Promise.resolve(themesData);
    if (themesLoading) return themesLoading;
    themesLoading = getJSON("data/themes.json").then((d) => { themesData = d; addThemes(); updateThemes(); }).catch((e) => { console.error("themes", e && e.message); themesLoading = null; });
    return themesLoading;
  }
  function addThemes() {
    if (!themesData || !themesData.items.length || map.getSource("themes")) return;
    if (!map.isStyleLoaded()) { map.once("idle", addThemes); return; }
    for (const [k, m] of Object.entries(THM_META)) {
      const ico = "thm-" + k;
      if (!map.hasImage(ico)) map.addImage(ico, makeMapIcon("sq", m.col), { pixelRatio: 2 });
    }
    const feats = themesData.items.map((c) => ({ type: "Feature", geometry: { type: "Point", coordinates: [c.lon, c.lat] }, properties: { id: c.id, th: c.th, y: c.y != null ? c.y : -99999 } }));
    map.addSource("themes", { type: "geojson", data: { type: "FeatureCollection", features: feats } });
    map.addLayer({ id: "themes-pt", type: "symbol", source: "themes", layout: { visibility: "none", "icon-image": ["concat", "thm-", ["get", "th"]], "icon-size": ["interpolate", ["linear"], ["zoom"], 11, 0.85, 17, 1.2], "icon-allow-overlap": true } });
    onLayerClick("themes-pt", (e) => {
      if (!claimClick(e)) return;
      const f = e.features && e.features[0], c = f && themesData.items.find((x) => x.id === f.properties.id);
      if (c) popupTheme(c, e.lngLat);
    });
    map.on("mouseenter", "themes-pt", () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "themes-pt", () => { map.getCanvas().style.cursor = ""; });
    updateThemes();
  }
  function updateThemes() {
    const act = activeThemes();
    if (act.length && !themesData) ensureThemes();
    if (themesData && !map.getSource("themes")) addThemes();
    if (!map.getLayer("themes-pt")) return;
    map.setLayoutProperty("themes-pt", "visibility", act.length ? "visible" : "none");
    if (act.length) {
      map.moveLayer("themes-pt");
      map.setFilter("themes-pt", ["all", ["in", ["get", "th"], ["literal", act]], ["<=", ["get", "y"], year]]);
    }
  }
  function popupTheme(c, lngLat) {
    reopenPopup = () => popupTheme(c, lngLat);
    const titleTxt = (c.t && (c.t[lang] || c.t.en || c.t.ru)) || t()[THM_META[c.th].key];
    const fullTitle = titleTxt + (c.y != null ? ` (${c.y})` : "");
    const { el, addBlock } = createCard({ category: t()[THM_META[c.th].key], catColor: THM_META[c.th].col || CAT_COLOR.theme, title: fullTitle });
    const txt = c.d[lang] || c.d.en || c.d.ru || "";
    for (const para of txt.split(/\n{2,}/)) addBlock(para, "card-body");
    if (c.ap) addBlock(t().thmApprox, "small");
    const src = addBlock("", "src");
    const srcWord = lang === "ru" ? "Источник" : (lang === "ka" ? "წყარო" : "Source");
    if (c.u) {
      const a = document.createElement("a"); a.href = c.u; a.target = "_blank"; a.rel = "noopener";
      const h = new URL(c.u).hostname.replace(/^www[.]/, "");
      a.textContent = srcWord + ": " + h;
      src.appendChild(a);
    } else if (c.b) {
      src.textContent = srcWord + ": " + c.b;
    }
    if (!src.textContent && !src.childNodes.length) src.remove();
    actions(el, () => openInfo((body) => {
      infoLine(body, fullTitle + ":");
      infoLine(body, c.d[lang] || c.d.en || c.d.ru);
      if (c.q) infoLine(body, "“" + c.q + "”", "small");
      if (c.b) infoLine(body, srcWord + ": " + c.b, "small");
      if (c.u) infoLine(body, c.u, "small");
    }), { name: fullTitle, id: "thm:" + c.id });
    showPopup(CARD_WIDTH, lngLat, el);
  }
  for (const m of Object.values(THM_META)) if ($(m.id)) $(m.id).addEventListener("change", () => { updateThemes(); if (m.id === "showThmTravelers") updateC94(); });

  $("showPlaces").addEventListener("change", updatePlaces);
  $("showPlaceAreas").addEventListener("change", applyPlaceAreas);
  $("showSci").addEventListener("change", updateScience);
  $("showEdu").addEventListener("change", updateEducation);
  $("showMus").addEventListener("change", updateMuseums);
  $("showBattles").addEventListener("change", () => { if (histEvents.length) buildEvMarks(); });

  // religious buildings of different religions: points that appear in the year of the building and disappear when it was destroyed
  const REL_COLOR = { orthodox: "#b8860b", russian: "#6741d9", lutheran: "#868e96", yazidi: "#74b816", armenian: "#c2255c", catholic: "#1971c2", jewish: "#2f9e44", muslim: "#087f5b", zoroastrian: "#e8590c", christian: "#8d6e63" };
  let relExtra = { ui: {}, streets: {} };                                                // data/religious_osm.json: the buildings of OpenStreetMap that are not in the curated layer and the register (loaded after the first screen)
  const relNameOf = (k, l) => { const lg = l || lang; return (T[lg] && T[lg].relNames[k]) || (relExtra.ui[k] && (relExtra.ui[k][lg] || relExtra.ui[k].en)) || k; };
  function relTitle(r) {                                                                 // the name; a building without a name is "denomination, nearest street"
    const nm = r.name[lang] || r.name.en || r.name.ru || r.name.ka;
    if (nm) return nm;
    const st = r.st && relExtra.streets[r.st];
    return relNameOf(r.rel) + (st ? ", " + (st[lang] || st.en) : "");
  }
  const relFeats = () => religious.map((r) => ({ type: "Feature", geometry: { type: "Point", coordinates: [r.lon, r.lat] },
    properties: { id: r.id, rel: r.rel, from: r.from, to: r.to === undefined ? 99999 : r.to, color: REL_COLOR[r.rel] || "#555", undated: !!r.undated, label: relTitle(r) } }));
  let relOsmLoading = null, relOsmFailedAt = 0;
  function loadReligiousOsm() {
    if (relOsmLoading || Date.now() - relOsmFailedAt < 3000) return;
    relOsmLoading = getJSON("data/religious_osm.json").then((d) => {
      relExtra = { ui: d.ui || {}, streets: d.streets || {} };
      for (const r of d.items) religious.push(r);
      searchIndex = null;
      updateRelUi();
    }).catch((e) => { console.error("religious_osm", e && e.message); relOsmLoading = null; relOsmFailedAt = Date.now(); setTimeout(loadReligiousOsm, 3500); });
  }
  function addReligiousLayers(target) {
    if (!religious.length || target.getSource("rel")) return;
    for (const [k, col] of Object.entries(REL_COLOR)) {
      const id = "rel-" + k;
      if (!target.hasImage(id)) target.addImage(id, makeMapIcon(REL_SHAPE[k] || "cross", col), { pixelRatio: 2 });
    }
    target.addSource("rel", { type: "geojson", data: { type: "FeatureCollection", features: relFeats() } });
    target.addLayer({ id: "rel-pt", type: "symbol", source: "rel", layout: { visibility: "none",
      "icon-image": ["concat", "rel-", ["get", "rel"]],
      "icon-size": ["interpolate", ["linear"], ["zoom"], 12, 0.92, 17, 1.32],
      "icon-allow-overlap": true },
      paint: { "icon-opacity": ["case", ["get", "undated"], 0.55, 1] } });   // pale: the register gives no date
    target.addLayer({ id: "rel-lb", type: "symbol", source: "rel", minzoom: 14.5, layout: { visibility: "none", "text-field": ["get", "label"], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-offset": [0, 1.2], "text-anchor": "top", "text-optional": true }, paint: { "text-color": "#222222", "text-halo-color": "#ffffff", "text-halo-width": 2 } });
  }
  function addReligious() {
    if (!religious.length || map.getSource("rel")) return;
    addReligiousLayers(map);
    onLayerClick("rel-pt", (e) => {
      if (!claimClick(e)) return;
      const f = e.features && e.features[0], r = f && religious.find((x) => x.id === f.properties.id);
      if (r) popupRel(r, e.lngLat);
    });
    map.on("mouseenter", "rel-pt", () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "rel-pt", () => { map.getCanvas().style.cursor = ""; });
    updateReligious();
  }
  let relLegendKey = "", relLegendOpen = false;
  const relUndatedOk = () => year >= MAX;
  function buildRelLegend() {
    const box = $("relLegend");
    if (!box) return;
    const present = new Set(), undOk = relUndatedOk();
    for (const r of religious) if ((undOk || !r.undated) && r.from <= year && (r.to === undefined || r.to > year)) present.add(r.rel);      // the same rule as the filter of the layer
    const keys = Object.keys(REL_COLOR).filter((k) => present.has(k));
    const key = lang + "|" + keys.join(",");
    if (key !== relLegendKey) {
      relLegendKey = key;
      box.textContent = "";
      if (keys.length) {
        const d = document.createElement("details"), sm = document.createElement("summary"), list = document.createElement("div");
        d.open = relLegendOpen;
        d.addEventListener("toggle", () => { relLegendOpen = d.open; });
        sm.setAttribute("aria-label", t().legTitle); sm.title = t().legTitle;
        list.className = "rlist";
        for (const k of keys) {
          const sh = REL_SHAPE[k] || "cross", col = REL_COLOR[k];
          const dot = document.createElement("i"); dot.className = "rdot ico"; dot.title = relNameOf(k); dot.appendChild(makeSvgIcon(sh, col)); sm.appendChild(dot);
          const s = document.createElement("span"); s.className = "ico" + (k === "christian" || k === "christianOsm" ? " wide" : "");
          s.appendChild(makeSvgIcon(sh, col)); s.appendChild(document.createTextNode(relNameOf(k)));
          list.appendChild(s);
        }
        d.appendChild(sm); d.appendChild(list); box.appendChild(d);
      }
    }
    syncLegend("showRel", "relLegend");
  }
  function updateReligious() {
    buildRelLegend();
    if (!map.getLayer("rel-pt")) return;
    const on = $("showRel").checked;
    setReligiousFilter(map, on);
  }
  function setReligiousFilter(target, on) {
    const baseF = ["all", ["<=", ["get", "from"], year], [">", ["get", "to"], year]];
    const flt = relUndatedOk() ? baseF : ["all", ["!", ["get", "undated"]], baseF];
    for (const id of ["rel-pt", "rel-lb"]) {
      target.moveLayer(id);                                              // to the top: above the topographic map and the points of the register (the layer of science and culture goes above this one)
      target.setLayoutProperty(id, "visibility", on ? "visible" : "none");
      target.setFilter(id, flt);
    }
  }
  function updateRelUi() {
    buildRelLegend();
    const src = map && map.getSource && map.getSource("rel");
    if (!src) return;
    const data = { type: "FeatureCollection", features: relFeats() };
    setOverlayData(src, data);
  }
  function popupRel(r, lngLat) {
    reopenPopup = () => popupRel(r, lngLat);
    const L = t();
    const { el, addRow, addBlock } = createCard({ category: relNameOf(r.rel), catColor: CAT_COLOR.rel, title: relTitle(r) });
    addRow(L.relBuilt, r.undated ? (r.osm ? relNameOf("relUndatedOsm") : L.relUndated) : r.date);      // an OSM building: "not given in OpenStreetMap" (the register wording is for the register)
    if (r.approx) addRow(L.relApprox, "≈");
    if (r.to !== undefined) addRow(L.relGone, String(r.to));
    if (r.status) addRow(L.relStatus, r.status[lang] || r.status.en);
    if (r.addr) addRow(L.relAddr, r.addr[lang] || r.addr.en);
    cardPhotos(el, r);
    if (r.note) addBlock(r.note[lang] || r.note.en, "card-body small");
    relatedPassport(el, "rl:" + r.id, r.rid);
    const s = addBlock("", "src");
    s.appendChild(document.createTextNode(L.relSrc + ": "));
    if (r.osm) { const a = document.createElement("a"); a.href = "https://www.openstreetmap.org/" + r.osm; a.target = "_blank"; a.rel = "noopener"; a.textContent = "OpenStreetMap"; s.appendChild(a); if (r.src.length) s.appendChild(document.createTextNode("; ")); }
    else if (!r.src.length) s.appendChild(document.createTextNode(L.relRegSrc + " " + (r.regno ? L.relRegNo + " " + r.regno : L.relRegId + " " + r.rid)));      // a register object: no web page to link to
    r.src.forEach((u, i) => { const a = document.createElement("a"); a.href = u; a.target = "_blank"; a.rel = "noopener"; a.textContent = decodeURIComponent(u.replace("https://", "")).slice(0, 60); if (i) s.appendChild(document.createTextNode(" \u00B7 ")); s.appendChild(a); });
    appendBuildingExtras(el, "rl:" + r.id, r);
    actions(el, null, fbRef("REL", r.id, el));
    showPopup(CARD_WIDTH, lngLat, el);
  }

  // search: objects of the register (name and address in three languages), historical events and years
  const normQ = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  function buildSearchIndex() {
    const idx = [], tr = window.GeoTr;
    for (const f of (monAllById ? monAllById.values() : (monuments ? monuments.features : []))) {
      const p = f.properties, parts = [p.name || "", p.address || ""];
      for (const l of ["ru", "en"]) {
        try { if (tr) { parts.push(tr.nameInfo(p.name, l, p.wp).text, tr.address(p.address, l)); } } catch (e) {}
      }
      idx.push({ kind: "o", f, key: normQ(parts.join(" ")) });
    }
    for (const ev of histEvents) idx.push({ kind: "e", ev, key: normQ([ev.ru, ev.en, ev.ka, ev.date, ev.year].join(" ")) });
    if (rulersData) for (const u of rulersData.rulers.concat(rulersData.states)) idx.push({ kind: "u", u, key: normQ([u.name.ru, u.name.en, u.name.ka, u.title ? u.title.ru + " " + u.title.en : "", Math.floor(u.from), Math.floor(u.to)].join(" ")) });
    for (const c of science) idx.push({ kind: "s", c, key: normQ([c.name.ru, c.name.en, c.name.ka, c.founded, c.built, c.from, T.ru.sciKinds[c.kind], T.en.sciKinds[c.kind]].join(" ")) });
    for (const c of education) idx.push({ kind: "d", c, key: normQ([c.name.ru, c.name.en, c.name.ka, c.built, c.from, T.ru.eduKinds[c.kind], T.en.eduKinds[c.kind]].join(" ")) });
    for (const c of museums) idx.push({ kind: "mu", c, key: normQ([c.name.ru, c.name.en, c.name.ka, c.founded, c.built, c.from, T.ru.musKinds[c.kind], T.en.musKinds[c.kind]].join(" ")) });
    for (const r of religious) idx.push({ kind: "r", r, key: normQ([r.name.ru, r.name.en, r.name.ka, r.date, relNameOf(r.rel), relNameOf(r.rel, "en")].join(" ")) });
    for (const st of stNames) {                                 // streets: the name today and every former name (also the ones without a year) in three languages
      const nm = [st.now.ru, st.now.en, st.now.ka];
      for (const iv of st.iv) if (iv[2]) nm.push(iv[2].ru, iv[2].en, iv[2].ka);
      for (const u of st.undated || []) nm.push(u.ru, u.en, u.ka);
      idx.push({ kind: "t", st, key: normQ(nm.join(" ")) });
    }
    for (const f of trStations) { const p = f.properties; idx.push({ kind: "m", f, key: normQ([p.name_ru, p.name_en, p.name_ka].join(" ")) }); }      // the stations of the metro
    for (const c of (places ? places.items : [])) idx.push({ kind: "p", c, key: normQ([c.n.ru, c.n.en, c.n.ka, ...folkNames(c)].join(" ")) });                           // local names
    for (const key of ["mon", "plq", "mod"]) for (const c of (MP[key].data ? MP[key].data.items : [])) if (c.n.ru || c.n.en || c.n.ka) idx.push({ kind: key === "plq" ? "q" : "k", key2: key, c, key: normQ([c.n.ru, c.n.en, c.n.ka, ...folkNames(c)].join(" ")) });      // monuments and plaques that are loaded and have a name
    for (const c of (mtskhetaById ? mtskhetaById.values() : [])) idx.push({ kind: "mt", c, key: normQ([c.name.ru, c.name.en, c.name.ka, c.address?.ru, c.address?.en, c.address?.ka, c.year?.ru, c.year?.en, "Мцхета Mtskheta მცხეთა Армази Armazi არმაზი"].join(" ")) });
    for (const f of lostFeats) { const p = f.properties; idx.push({ kind: "ls", f, key: normQ([p.name_ru, p.name_en, p.name_ka, p.repl, p.repl_en, p.repl_ka, p.b0, p.l0].join(" ")) }); }
    return idx;
  }
  function updateSearchUi() {
    $("searchQ").placeholder = t().searchPh;
    $("searchQ").setAttribute("aria-label", t().searchPh);
    $("btnSearch").title = t().searchBtn;
    $("btnSearch").setAttribute("aria-label", t().searchBtn);
    if (!$("search").hidden) renderSearch();
  }
  // does the word w, or its beginning of the length of the query, differ from the query tk by at most one letter (changed, lost or added)?
  function within1(tk, w) {
    for (const v of [w, w.slice(0, tk.length), w.slice(0, tk.length + 1), w.slice(0, tk.length - 1)]) {
      if (Math.abs(v.length - tk.length) > 1) continue;
      let i = 0;
      while (i < v.length && i < tk.length && v[i] === tk[i]) i++;
      if (v.length === tk.length && v.slice(i + 1) === tk.slice(i + 1)) return true;
      if (v.length === tk.length + 1 && v.slice(i + 1) === tk.slice(i)) return true;
      if (v.length + 1 === tk.length && v.slice(i) === tk.slice(i + 1)) return true;
    }
    return false;
  }
  let miniSearch = null, miniLoading = null, fromSearch = false, searchQLast = null, searchKeys = [];
  function ensureMiniSearch() {
    if (miniSearch || miniLoading) return;
    miniLoading = Promise.all([
      window.MiniSearch ? Promise.resolve() : verUrl("vendor/minisearch.js").then((vu) => new Promise((res, rej) => { const sc = document.createElement("script"); sc.src = vu; sc.onload = res; sc.onerror = rej; document.head.appendChild(sc); })),
      getJSON("data/search_index.json", 2),
    ]).then(([, docs]) => {
      const ms = new window.MiniSearch({
        fields: ["n", "ex"],
        storeFields: ["id", "y", "l", "k", "ad", "tp", "dt"],
        tokenize: msTok,
        processTerm: (term) => term.replace(/ё/g, "е"),
      });
      ms.addAll(docs);
      miniSearch = ms;
      if (!$("search").hidden && $("searchQ").value) renderSearch();
    }).catch(() => { miniLoading = null; });
  }
  const searchHooks = {
    toggleSwipe,
    applyPreset,
    flyMon: (lon, lat, z) => { if ($("showMon")) { $("showMon").checked = true; updateMP("mon"); } map.flyTo({ center: [lon, lat], zoom: z, duration: 1100 }); },
  };
  function runSearch(q) {
    if (!miniSearch && (!searchIndex || (searchIndex.length === 0 && monuments))) searchIndex = buildSearchIndex();
    return runSearchQuery({ q, normQ, within1, MIN, MAX, miniSearch, searchIndex: searchIndex || [], cmds: (toks) => searchCmds(toks, t(), searchHooks) });
  }
  function searchHref(row) {
    if (row.kind === "y") return "#" + Math.min(MAX, Math.max(MIN, Math.round(row.year)));
    const ref = rowKey(row);
    return ref ? "?o=" + encodeURIComponent(ref) + "&lang=" + lang + "#" + year : "#" + year;
  }
  function renderSearch() {
    const L = t(), ul = $("searchRes");
    ul.textContent = "";
    const q = $("searchQ").value;
    // Keep the same object when a late index or layer redraws the results.
    const prevKey = (q === searchQLast && searchSel >= 0) ? searchKeys[searchSel] : null;
    searchRows = runSearch(q); searchQLast = q; searchKeys = [];
    searchSel = searchRows.length ? 0 : -1;
    if (!normQ(q)) {
      const li = document.createElement("li");
      li.className = "sn story-hooks";
      const hooks = [
        { label: "\uD83E\uDDED " + L.hookNear, run: () => { if ($("nearBtn")) $("nearBtn").click(); } },
        { label: "\uD83D\uDDFA " + L.hook1913, run: () => { year = 1913; if (typeof planMode !== "undefined") { planMode = "1913"; } update(); map.flyTo({ center: [44.8015, 41.6934], zoom: 14.8, duration: 1000 }); } },
        { label: "\uD83D\uDC7B " + L.hookLost, run: () => { applyPreset("lost"); year = 1920; update(); } },
        { label: "\uD83E\uDDD1 " + L.hookPeople, run: () => { applyPreset("people"); map.flyTo({ center: [44.796, 41.697], zoom: 14.5, duration: 1000 }); } },
        { label: "\uD83E\uDE9F " + L.hookSwipe, run: () => { if (!swOn) toggleSwipe(); } },
      ];
      for (const h of hooks) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip mini story-chip";
        b.textContent = h.label;
        b.addEventListener("click", () => { closeSearch(); h.run(); });
        li.appendChild(b);
      }
      ul.appendChild(li);
      return;
    }
    if (!searchRows.length && (!crosslinks || !q || q.length < 2)) { const li = document.createElement("li"); li.className = "sn"; li.textContent = L.searchNone; ul.appendChild(li); return; }
    if (!crosslinks && q && q.length >= 2) loadCrosslinks().then((cl) => { if (cl && !$("search").hidden) renderSearch(); });
    if (crosslinks && q && q.length >= 2) {
      const ql = q.toLowerCase();
      const archHits = (crosslinks.architects || []).filter((ar) => [ar.n.ru, ar.n.en, ar.n.ka].some((nm) => nm && nm.toLowerCase().includes(ql))).slice(0, 3);
      for (const ar of archHits) {
        searchRows = [{ kind: "cmd", icon: "\uD83C\uDFDB", label: (L.archLabel || "Architect") + ": " + (ar.n[lang] || ar.n.en) + " (" + ar.works.length + ")", run: () => openArchitectModal(ar) }, ...searchRows];
      }
      if (!searchRows.length) { const li = document.createElement("li"); li.className = "sn"; li.textContent = L.searchNone; ul.appendChild(li); return; }
    }
    searchRows.forEach((r, i) => {
      const li = document.createElement("li"), a = document.createElement("div"), b = document.createElement("div");
      b.className = "st";
      if (r.kind === "cmd") { a.textContent = r.icon + " " + r.label; b.textContent = L.cmdLabel; }
      else if (r.kind === "y") { a.textContent = "\u23F1 " + L.searchYear + " " + r.year; }
      else if (r.kind === "u") { a.textContent = "\uD83D\uDC51 " + rText(r.u.name); b.textContent = [rText(r.u.title) || rText(rulersData.groups[r.u.grp || r.u.kind]), Math.floor(r.u.from) + "–" + Math.floor(r.u.to)].filter(Boolean).join(" · "); }
      else if (r.kind === "s") { a.textContent = (r.c.kind === "science" ? "\uD83D\uDD2C " : "\uD83C\uDFAD ") + (r.c.name[lang] || r.c.name.en); b.textContent = [L.sciKinds[r.c.kind], r.c.founded ? L.sciFounded + " " + r.c.founded : r.c.from].filter(Boolean).join(" \u00B7 "); }
      else if (r.kind === "d") { a.textContent = "\uD83C\uDFEB " + (r.c.name[lang] || r.c.name.en); b.textContent = [L.eduKinds[r.c.kind], r.c.undated ? L.relUndated : (r.c.built || r.c.from)].filter(Boolean).join(" \u00B7 "); }
      else if (r.kind === "mu") { a.textContent = "\uD83C\uDFDB " + (r.c.name[lang] || r.c.name.en); b.textContent = [L.musKinds[r.c.kind], r.c.from].filter(Boolean).join(" \u00B7 "); }
      else if (r.kind === "r") { a.textContent = "\u26EA " + relTitle(r.r); b.textContent = [relNameOf(r.r.rel), r.r.date, r.r.to ? L.relGone + " " + r.r.to : ""].filter(Boolean).join(" \u00B7 "); }
      else if (r.kind === "e") { a.textContent = (EV_ICON[r.ev.cat] || EV_ICON.other) + " " + (r.ev[lang] || r.ev.en); b.textContent = r.ev.date + " \u00B7 " + (L.evCats[r.ev.cat] || ""); }
      else if (r.kind === "m") { const mp = r.f.properties; a.textContent = "\u24C2 " + (mp["name_" + lang] || mp.name_en); b.textContent = L.trKinds.metro_station + " \u00B7 " + L.trPeriod(+mp.y0, 9999, -1, -1); }
      else if (r.kind === "p") { a.textContent = "\uD83D\uDCCD " + (r.c.n[lang] || r.c.n.en); b.textContent = PU("kind_" + r.c.k); }
      else if (r.kind === "mt") { a.textContent = "\uD83C\uDFDB\uFE0F " + (r.c.name[lang] || r.c.name.en); b.textContent = [r.c.address?.[lang] || r.c.address?.en, r.c.year?.[lang] || r.c.year?.en].filter(Boolean).join(" \u00B7 "); }
      else if (r.kind === "ls") { const p = r.f.properties; a.textContent = "\uD83D\uDC7B " + (p["name_" + lang] || p.name_ru || p.name_en); b.textContent = [L.lostKinds[p.kind] || p.kind, [p.b0, p.l0].filter(Boolean).join("–")].filter(Boolean).join(" \u00B7 "); }
      else if (r.kind === "k" || r.kind === "q") { a.textContent = (r.key2 === "mod" ? "\uD83C\uDFDB " : r.kind === "k" ? "\uD83D\uDDFF " :"\uD83D\uDD16 ") + mpName(r.key2, r.c); b.textContent = [mpU("k_" + (r.kind === "q" ? "plaque" : r.c.k), r.key2), r.c.y != null ? r.c.y : ""].filter(Boolean).join(" \u00B7 "); }
      else if (r.kind === "t") {
        a.textContent = "\uD83D\uDEE3 " + (r.st.now[lang] || r.st.now.en);
        const old = [...r.st.iv.filter((iv) => iv[2]).map((iv) => pickName(iv[2])), ...(r.st.undated || []).map((u) => pickName(u))];
        b.textContent = old.slice(0, 4).join(" \u00B7 ") + (old.length > 4 ? " ..." : "");
      }
      else if (r.kind === "msx") {
        const [pfx, ...rest] = r.doc.id.split(":"), id = rest.join(":"), k = r.doc.k || pfx;
        const ico = { o: "\uD83C\uDFDB\uFE0F ", e: "\uD83D\uDCC5 ", u: "\uD83D\uDC51 ", sc: "\uD83D\uDD2C ", ed: "\uD83C\uDFEB ", mu: "\uD83C\uDFDB ", rl: "\u26EA ", st: "\uD83D\uDEE3 ", ms: "\u24C2 ", pl: "\uD83D\uDCCD ", mt: "\uD83C\uDFDB\uFE0F ", mn: "\uD83D\uDDFF ", pq: "\uD83D\uDD16 ", md: "\uD83C\uDFDB ", ls: "\uD83D\uDC7B " }[k] || "";
        const li = lang === "ru" ? 0 : lang === "ka" ? 2 : 1;
        const pickLoc = (v) => Array.isArray(v) ? (v[li] || v[1] || v[0] || v[2] || "") : String(v || "");
        const typeText = (tp) => {
          if (!tp) return "";
          const [tk, tv] = String(tp).split(":");
          if (tk === "o") return L.classes[tv] || tv;
          if (tk === "rl") return relNameOf(tv);
          if (tk === "sc") return L.sciKinds[tv] || tv;
          if (tk === "ed") return L.eduKinds[tv] || tv;
          if (tk === "mu") return L.musKinds[tv] || tv;
          if (tk === "e") return L.evCats[tv] || tv;
          if (tk === "ls") return L.lostKinds[tv] || tv;
          if (tk === "mn" || tk === "pq" || tk === "md") return mpU("k_" + tv, tk === "mn" ? "mon" : tk === "md" ? "mod" : "plq");
          return "";
        };
        a.textContent = ico + (pickLoc(r.doc.l) || "\u2014");
        if (pfx === "ms") b.textContent = L.trKinds.metro_station + (r.doc.y != null ? " \u00B7 " + L.trPeriod(+r.doc.y, 9999, -1, -1) : "");
        else if (pfx === "st") {
          const st = stNames.find((x) => (x.geom || x.now.en) === id);
          if (st) { const old = [...st.iv.filter((iv) => iv[2]).map((iv) => pickName(iv[2])), ...(st.undated || []).map((u) => pickName(u))]; b.textContent = old.slice(0, 4).join(" \u00B7 ") + (old.length > 4 ? " ..." : ""); }
        } else if (pfx === "pl" && places) {
          const c = places.items.find((x) => x.id === id);
          if (c) b.textContent = PU("kind_" + c.k);
        } else {
          const ad = pickLoc(r.doc.ad), tp = typeText(r.doc.tp), dt = pickLoc(r.doc.dt) || (r.doc.y != null ? String(r.doc.y) : "");
          b.textContent = [ad, tp, dt].filter(Boolean).join(" \u00B7 ");
        }
      }
      else {
        const p = r.f.properties, tr = window.GeoTr;
        let nm = p.name, ad = p.address;
        try { if (tr) { nm = tr.nameInfo(p.name, lang, p.wp).text || p.name; ad = tr.address(p.address, lang); } } catch (e) {}
        const yr = p.display_date || (p.prec === "exact" ? p.ye : (p.raw_date && tr ? tr.date(p.raw_date, lang) : (p.y0 != null && p.y1 != null && p.y0 !== p.y1 ? `${p.y0}–${p.y1}` : (p.ye != null ? p.ye : L.relUndated))));
        a.textContent = (p.fn === "religious" ? "\u26EA " : "\uD83C\uDFDB\uFE0F ") + (nm || "\u2014");
        b.textContent = [ad, (L.classes[p.cls] || p.cls), yr].filter(Boolean).join(" \u00B7 ");
      }
      const link = document.createElement("a");
      link.className = "slink";
      link.href = searchHref(r);
      link.appendChild(a); if (b.textContent) link.appendChild(b);
      link.addEventListener("click", (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        searchSel = i;
        pickSearch(r);
      });
      li.appendChild(link);
      li.addEventListener("mousedown", (e) => e.preventDefault());
      li.dataset.i = i;
      searchKeys[i] = rowKey(r);
      ul.appendChild(li);
    });
    { const ix = keepIndex(prevKey, searchKeys); if (ix >= 0) searchSel = ix; }
    if (searchRows.more) { const li = document.createElement("li"); li.className = "sn"; li.textContent = L.searchMore; ul.appendChild(li); }
    markSearchSel();
  }
  function markSearchSel() {
    [...$("searchRes").querySelectorAll("li[data-i]")].forEach((li) => {
      const on = +li.dataset.i === searchSel;
      li.classList.toggle("sel", on);
      if (on) li.scrollIntoView({ block: "nearest" });
    });
  }
  function closeSearch() { $("search").hidden = true; $("btnSearch").setAttribute("aria-expanded", "false"); }
  function openSearch() {
    $("search").hidden = false; $("btnSearch").setAttribute("aria-expanded", "true");
    ensureMiniSearch();
    if (!places) ensurePlaces();                                   // the local names join the search as soon as their file is loaded
    $("searchQ").focus(); $("searchQ").select();
    renderSearch();
  }
  function pickSearch(row) {
    closeSearch();
    if (row.kind === "cmd") { row.run(); return; }
    if (row.kind === "y") { year = row.year; update(); return; }
    const ref = rowKey(row);
    if (!ref) return;
    openLinked(ref, true);
  }
  $("btnSearch").addEventListener("click", () => { if ($("search").hidden) openSearch(); else closeSearch(); });
  $("searchQ").addEventListener("input", renderSearch);
  $("searchQ").addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); if (searchRows.length) { searchSel = (searchSel + 1) % searchRows.length; markSearchSel(); } }
    else if (e.key === "ArrowUp") { e.preventDefault(); if (searchRows.length) { searchSel = (searchSel - 1 + searchRows.length) % searchRows.length; markSearchSel(); } }
    else if (e.key === "Enter") { e.preventDefault(); if (searchRows[searchSel]) pickSearch(searchRows[searchSel]); }
  });
  document.addEventListener("pointerdown", (e) => {
    if ($("search").hidden || window.matchMedia("(max-width:640px)").matches) return;
    if (e.target.closest && e.target.closest("#search, #btnSearch")) return;
    closeSearch();
  }, true);
  function haptic() {
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    if (navigator.vibrate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      try { navigator.vibrate(8); } catch {}
    }
  }
  document.addEventListener("click", (e) => {
    if (e.isTrusted && e.target.closest(".chip, .slink, .story-chip, .catlink-chip")) haptic();
  }, { passive: true });
  document.addEventListener("keydown", (e) => {
    if ((e.key === "k" && (e.ctrlKey || e.metaKey)) || (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || ""))) {
      e.preventDefault();
      if ($("search").hidden) openSearch();
      else { $("searchQ").focus(); $("searchQ").select(); }
      return;
    }
    if (e.key !== "Escape" || $("search").hidden || !$("moreMenu").hidden || document.querySelector(".modal:not([hidden])")) return;
    e.preventDefault(); closeSearch(); $("btnSearch").focus();
  });
  updateSearchUi();

  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", update);
  window.addEventListener("resize", () => { if (urbanSnaps.length || plans.length) buildTicks(); buildEpochBand(); syncBars(); });
  $("slider").value = Math.round(y2v(year));
  $("year").textContent = year;

  if ((location.hostname === "127.0.0.1" || location.hostname === "localhost") && !new URLSearchParams(location.search).has("e2e")) {
    fetch("draft_next.json").then((r) => (r.ok ? r.json() : null)).then((dj) => {
      const items = (dj && dj.items) || [];
      if (!items.length || !$("top")) return;
      let on = false;
      const btn = document.createElement("button");
      btn.id = "btnDraftNext";
      btn.type = "button";
      btn.className = "btn";
      btn.style.cssText = "border-color:#d97706;color:#b45309;font-weight:600;";
      const lbl = () => (lang === "ka" ? "მონახაზი" : lang === "en" ? "Draft" : "Черновик") + ` (${items.length})`;
      btn.textContent = lbl();
      $("top").insertBefore(btn, $("btnMore") || null);
      const gj = {
        type: "FeatureCollection",
        features: items.filter((x) => x.lon != null && x.lat != null).map((x, idx) => ({
          type: "Feature",
          geometry: { type: "Point", coordinates: [x.lon, x.lat] },
          properties: { idx, id: x.id, th: x.th || "", action: x.action || "new", y: x.y || "", t_ru: x.t?.ru || "", t_en: x.t?.en || "", t_ka: x.t?.ka || "" },
        })),
      };
      const syncLayer = () => {
        const v = on ? "visible" : "none";
        if (!map.getSource("draft-next")) {
          map.addSource("draft-next", { type: "geojson", data: gj });
          map.addLayer({ id: "draft-next-pt", type: "circle", source: "draft-next", layout: { visibility: v }, paint: { "circle-radius": 9, "circle-color": "#e8590c", "circle-stroke-width": 2.5, "circle-stroke-color": "#ffffff" } });
          map.addLayer({ id: "draft-next-lbl", type: "symbol", source: "draft-next", layout: { visibility: v, "text-field": ["get", lang === "ka" ? "t_ka" : lang === "en" ? "t_en" : "t_ru"], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-offset": [0, 1.4], "text-anchor": "top", "text-optional": true }, paint: { "text-color": "#9a3412", "text-halo-color": "#ffffff", "text-halo-width": 2 } });
          map.on("click", "draft-next-pt", (e) => {
            const p = e.features && e.features[0] && e.features[0].properties;
            const it = p && items[p.idx];
            if (!it) return;
            const { el, addRow, addBlock } = createCard({
              category: (lang === "ka" ? "მონახაზი" : lang === "en" ? "Draft vNext" : "Черновик vNext") + " · " + (it.th || "") + " (" + (it.action || "new") + ")",
              catColor: "#e8590c",
              title: (it.t && (it.t[lang] || it.t.en)) || it.id,
            });
            addRow("ID", it.id);
            if (it.y) addRow(lang === "ka" ? "წელი" : lang === "en" ? "Year" : "Год", String(it.y));
            if (it.arch) addRow(lang === "ka" ? "არქიტექტორი" : lang === "en" ? "Architect" : "Архитектор", it.arch);
            if (it.links && it.links.length) addRow(lang === "ka" ? "კავშირები" : lang === "en" ? "Cross-links" : "Кросслинки", it.links.join(", "));
            addBlock((it.d && (it.d[lang] || it.d.en)) || "", "card-body");
            if (it.b) addBlock((lang === "ka" ? "წყარო: " : lang === "en" ? "Source: " : "Источник: ") + it.b, "src");
            if (it.q) addBlock("«" + it.q + "»", "k small");
            actions(el, null, { id: "DRAFT:" + it.id, name: (it.t && it.t.en) || it.id, reg: "-" });
            showPopup("340px", e.lngLat, el);
          });
          map.on("mouseenter", "draft-next-pt", () => { map.getCanvas().style.cursor = "pointer"; });
          map.on("mouseleave", "draft-next-pt", () => { map.getCanvas().style.cursor = ""; });
        } else {
          map.setLayoutProperty("draft-next-pt", "visibility", v);
          map.setLayoutProperty("draft-next-lbl", "visibility", v);
        }
        btn.classList.toggle("on", on);
        btn.style.background = on ? "#e8590c" : "";
        btn.style.color = on ? "#ffffff" : "#b45309";
      };
      const trySync = () => {
        btn.classList.toggle("on", on);
        btn.style.background = on ? "#e8590c" : "";
        btn.style.color = on ? "#ffffff" : "#b45309";
        try {
          if (map.getStyle()) {
            syncLayer();
          } else {
            map.once("style.load", syncLayer);
          }
        } catch (e) {
          console.error("DRAFT_ERR", e && e.message ? e.message : e);
          map.once("style.load", syncLayer);
        }
      };
      map.on("style.load", () => { if (on) syncLayer(); });
      btn.addEventListener("click", () => { on = !on; trySync(); });
    }).catch(() => {});
  }
})();
