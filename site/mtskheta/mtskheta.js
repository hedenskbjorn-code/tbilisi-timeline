// The page "Mtskheta & Svetitskhoveli": walking excursion past unique monuments, including objects on the cathedral grounds.
// Data: ../data/mtskheta_tour.json. The position of the visitor ("where am I") is used only in the browser and is sent nowhere.
(function () {
  "use strict";
  const LANGS = ["ru", "en", "ka"];
  let lang = "en";
  try { const s = localStorage.getItem("mtsLang"); if (LANGS.includes(s)) lang = s; } catch (e) {}
  const q = new URLSearchParams(location.search).get("lang");
  if (LANGS.includes(q)) lang = q;
  const $ = (id) => document.getElementById(id);
  const num = (v) => String(v).replace(".", lang === "en" ? "." : ",");

  const T = {
    ru: {
      report: "Сообщить об ошибке",
      title: "Мцхета и Светицховели: экскурсия", home: "К карте с таймлайном", ariaPages: "Разделы сайта",
      navMap: "Карта во времени", navEntr: "Парадные Тбилиси", navRun: "Маршрут TRC City Run", navMus: "Музеи Тбилиси", navMtskheta: "Экскурсия по Мцхете", navEthno: "Этнографический музей", navLost: "Утраченный Тбилиси",
      share: "Скопировать ссылку", copied: "Ссылка скопирована", loading: "Загрузка карты…",
      intro: (p) => `Экскурсионный маршрут «${p.title.ru}»: <b>${p.stops.length} объектов</b>, около <b>${num(p.route.length_km)} км</b>, примерно <b>${p.route.walk_min} мин</b> ходьбы без учёта осмотра.${p.route.elev_min != null ? ` Высоты: <b>${p.route.elev_min}–${p.route.elev_max} м</b> (набор <b>+${p.route.ascent_m} м</b>, спуск <b>-${p.route.descent_m} м</b>).` : ""} Старт: ${p.start.name.ru}.`,
      tab: (t, n) => `${t} (${n})`, imgAlt: (n) => `Фото: ${n}`, locate: "Где я: ближайший объект", gpx: "Скачать GPX",
      busy: "Определяю положение…", denied: "Не удалось определить положение (разрешите доступ к геолокации в браузере).", nogeo: "Браузер не умеет определять положение.",
      nearest: (n, addr, d) => `Ближайший не отмеченный объект: № ${n}, ${addr}, примерно ${d} м по прямой. Положение остаётся в вашем браузере и никуда не отправляется.`,
      alldone: "Все объекты отмечены. Ваше положение остаётся в браузере и никуда не отправляется.",
      legFirst: (m, d) => `${m} мин пешком от старта (${d} м)`, leg: (m, d) => `${m} мин пешком от предыдущего объекта (${d} м)`,
      year: "Дата / эпоха", addr: "Место",
      kinds: {
        cathedral: "Собор", monastery: "Монастырь", church: "Церковь", shrine: "Святыня",
        necropolis: "Некрополь / усыпальница", chapel: "Часовня", palace: "Дворец",
        fortress: "Крепость", bridge: "Мост", bath: "Античная баня", temple: "Храм", cellar: "Винный погреб (марани)", fresco: "Фрески", throne: "Престол"
      },
      done: "Осмотрено", onMap: "Показать на карте", dir: "Путь сюда (Google Карты)", sources: "Источники",
      regSrc: "Реестр культурного наследия Грузии", start: (p) => `Старт: ${p.start.name.ru}`,
      credits: [
        "Карта: © участники OpenStreetMap, данные OpenFreeMap и OpenMapTiles.",
        "Факты, даты и источники основаны на реестре культурного наследия Грузии, Православной энциклопедии и материалах Википедии. Сайт любительский, некоммерческий и не является официальным."
      ]
    },
    en: {
      report: "Report a problem",
      title: "Mtskheta & Svetitskhoveli: excursion", home: "To the timeline map", ariaPages: "Site sections",
      navMap: "Timeline map", navEntr: "Entrance Halls of Tbilisi", navRun: "TRC City Run route", navMus: "Museums of Tbilisi", navMtskheta: "Mtskheta Excursion", navEthno: "Ethnographic Museum", navLost: "Lost Tbilisi",
      share: "Copy link", copied: "Link copied", loading: "Loading the map…",
      intro: (p) => `Excursion route "${p.title.en}": <b>${p.stops.length} landmarks</b>, about <b>${num(p.route.length_km)} km</b>, roughly <b>${p.route.walk_min} min</b> of walking excluding visits.${p.route.elev_min != null ? ` Elevation: <b>${p.route.elev_min}–${p.route.elev_max} m</b> (ascent <b>+${p.route.ascent_m} m</b>, descent <b>-${p.route.descent_m} m</b>).` : ""} Starts at ${p.start.name.en}.`,
      tab: (t, n) => `${t} (${n})`, imgAlt: (n) => `Photo: ${n}`, locate: "Where am I: nearest site", gpx: "Download GPX",
      busy: "Finding the position…", denied: "The position could not be found (allow location access in the browser).", nogeo: "The browser cannot find the position.",
      nearest: (n, addr, d) => `The nearest unvisited site: no. ${n}, ${addr}, about ${d} m in a straight line. Your position stays in your browser and is sent nowhere.`,
      alldone: "All sites are marked. Your position stays in your browser and is sent nowhere.",
      legFirst: (m, d) => `${m} min on foot from start (${d} m)`, leg: (m, d) => `${m} min on foot from previous site (${d} m)`,
      year: "Date / era", addr: "Location",
      kinds: {
        cathedral: "Cathedral", monastery: "Monastery", church: "Church", shrine: "Shrine",
        necropolis: "Necropolis / royal tombs", chapel: "Chapel", palace: "Palace",
        fortress: "Fortress", bridge: "Bridge", bath: "Roman bathhouse", temple: "Temple", cellar: "Wine cellar (marani)", fresco: "Frescoes", throne: "Throne"
      },
      done: "Visited", onMap: "Show on the map", dir: "Directions (Google Maps)", sources: "Sources",
      regSrc: "Heritage register of Georgia", start: (p) => `Start: ${p.start.name.en}`,
      credits: [
        "Map: © OpenStreetMap contributors, data of OpenFreeMap and OpenMapTiles.",
        "Facts, dates and sources are based on the Georgian heritage register, Orthodox Encyclopedia and Wikipedia. This is a hobby, non-commercial site and it is not official."
      ]
    },
    ka: {
      report: "შეცდომის შეტყობინება",
      title: "მცხეთა და სვეტიცხოველი: ექსკურსია", home: "ისტორიულ რუკაზე", ariaPages: "საიტის განყოფილებები",
      navMap: "რუკა დროში", navEntr: "თბილისური სადარბაზოები", navRun: "TRC City Run-ის მარშრუტი", navMus: "თბილისის მუზეუმები", navMtskheta: "ექსკურსია მცხეთაში", navEthno: "ეთნოგრაფიული მუზეუმი", navLost: "დაკარგული თბილისი",
      share: "ბმულის კოპირება", copied: "ბმული დაკოპირდა", loading: "რუკა იტვირთება…",
      intro: (p) => `საექსკურსიო მარშრუტი „${p.title.ka}“: <b>${p.stops.length} ძეგლი</b>, დაახლოებით <b>${num(p.route.length_km)} კმ</b>, სიარულით <b>${p.route.walk_min} წთ</b>.${p.route.elev_min != null ? ` სიმაღლეები: <b>${p.route.elev_min}–${p.route.elev_max} მ</b> (აღმართი <b>+${p.route.ascent_m} მ</b>, დაღმართი <b>-${p.route.descent_m} მ</b>).` : ""} სტარტი: ${p.start.name.ka}.`,
      tab: (t, n) => `${t} (${n})`, imgAlt: (n) => `ფოტო: ${n}`, locate: "სად ვარ: უახლოესი ძეგლი", gpx: "GPX-ის ჩამოტვირთვა",
      busy: "მდებარეობა დგინდება…", denied: "მდებარეობის დადგენა ვერ მოხერხდა (ბრაუზერში მდებარეობაზე წვდომა დაუშვით).", nogeo: "ბრაუზერს მდებარეობის დადგენა არ შეუძლია.",
      nearest: (n, addr, d) => `უახლოესი მოუნიშნავი ძეგლი: № ${n}, ${addr}, სწორი ხაზით დაახლოებით ${d} მ. თქვენი მდებარეობა ბრაუზერში რჩება და არსად იგზავნება.`,
      alldone: "ყველა ძეგლი აღნიშნულია. თქვენი მდებარეობა ბრაუზერში რჩება და არსად იგზავნება.",
      legFirst: (m, d) => `${m} წთ ფეხით სტარტიდან (${d} მ)`, leg: (m, d) => `${m} წთ ფეხით წინა ძეგლიდან (${d} მ)`,
      year: "თარიღი / ეპოქა", addr: "მდებარეობა",
      kinds: {
        cathedral: "ტაძარი", monastery: "მონასტერი", church: "ეკლესია", shrine: "სიწმინდე",
        necropolis: "სამაროვანი / საძვალე", chapel: "სამლოცველო", palace: "სასახლე",
        fortress: "ციხესიმაგრე", bridge: "ხიდი", bath: "ანტიკური აბანო", temple: "ტაძარი", cellar: "მარანი", fresco: "ფრესკები", throne: "ტახტი"
      },
      done: "ნანახია", onMap: "რუკაზე ჩვენება", dir: "გზა აქეთკენ (Google Maps)", sources: "წყაროები",
      regSrc: "საქართველოს კულტურული მემკვიდრეობის რეესტრი", start: (p) => `სტარტი: ${p.start.name.ka}`,
      credits: [
        "რუკა: © OpenStreetMap-ის მონაწილეები, OpenFreeMap-ისა და OpenMapTiles-ის მონაცემები.",
        "ფაქტები, თარიღები და წყაროები ეფუძნება საქართველოს კულტურული მემკვიდრეობის რეესტრს, მართლმადიდებლურ ენციკლოპედიასა და ვიკიპედიას. საიტი სამოყვარულო და არაკომერციულია."
      ]
    }
  };
  const t = () => T[lang];

  let data = null, photosDb = {}, part = null, partIdx = 0, markers = {}, startMarker = null, active = 0, map = null, meMarker = null;
  let done = new Set();
  try { JSON.parse(localStorage.getItem("mtsDone") || "[]").forEach((id) => done.add(id)); } catch (e) {}
  const saveDone = () => { try { localStorage.setItem("mtsDone", JSON.stringify([...done])); } catch (e) {} };
  const BASE = "https://tiles.openfreemap.org/styles/liberty";
  const BG_STYLE = { version: 8, sources: {}, layers: [{ id: "bg", type: "background", paint: { "background-color": "#ece9df" } }] };

  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function link(href, text) { const a = el("a", "", text); a.href = href; a.target = "_blank"; a.rel = "noopener"; return a; }
  const L3 = (o) => (o && (o[lang] || o.en || o.ru || o.ka)) || "";

  function renderCards() {
    const L = t(), ol = $("cards");
    ol.textContent = "";
    for (const s of part.stops) {
      const li = el("li", "card" + (s.n === active ? " active" : "") + (done.has(s.id) ? " done" : ""));
      li.id = "s" + s.n;
      if (s.ph) {
        const files = s.ph.split("|").map((x) => x.trim()).filter(Boolean).slice(0, 2);
        if (files.length) {
          const ph = el("div", "ph");
          for (const raw of files) {
            const p = photosDb[raw];
            const fig = el("figure"), img = el("img");
            const clean = raw.replace(/^File:/i, "");
            img.src = (p && p.thumb) ? p.thumb : "https://commons.wikimedia.org/wiki/Special:FilePath/" + encodeURIComponent(clean) + "?width=640";
            img.alt = L.imgAlt(L3(s.name)); img.loading = "lazy"; img.decoding = "async";
            if (p && p.w && p.h) { img.width = p.w; img.height = p.h; }
            fig.appendChild(img);
            if (p && p.page) {
              const cap = el("figcaption");
              cap.appendChild(link(p.page, (p.author ? "© " + p.author + " · " : "") + (p.license || "Wikimedia Commons")));
              fig.appendChild(cap);
            }
            ph.appendChild(fig);
          }
          li.appendChild(ph);
        }
      }
      const body = el("div", "body");
      const h2 = el("h2");
      h2.appendChild(el("span", "badge", String(s.n)));
      h2.appendChild(el("span", "", L3(s.name)));
      body.appendChild(h2);
      body.appendChild(el("p", "addr", L3(s.address)));
      const meta = el("div", "meta");
      meta.appendChild(el("span", "", L.kinds[s.kind] || s.kind));
      meta.appendChild(el("span", "", (s.n === 1 ? L.legFirst : L.leg)(num(s.leg_min), s.leg_m)));
      meta.appendChild(el("span", "", L.year + ": " + L3(s.year)));
      body.appendChild(meta);
      body.appendChild(el("p", "", L3(s.desc)));
      const links = el("div", "links");
      const b = el("button", "", L.onMap); b.type = "button"; b.addEventListener("click", () => select(s.n, { fly: true }));
      links.appendChild(b);
      links.appendChild(link("https://www.google.com/maps/dir/?api=1&destination=" + s.lat + "," + s.lon + "&travelmode=walking", L.dir));
      const lab = el("label"), cb = el("input"); cb.type = "checkbox"; cb.checked = done.has(s.id);
      cb.addEventListener("change", () => {
        if (cb.checked) done.add(s.id); else done.delete(s.id);
        saveDone();
        li.classList.toggle("done", cb.checked);
        if (markers[s.n]) markers[s.n].getElement().classList.toggle("done", cb.checked);
      });
      lab.appendChild(cb); lab.appendChild(document.createTextNode(L.done));
      links.appendChild(lab);
      window.addStopDetails(links, s, lang);
      body.appendChild(links);
      const src = el("div", "src", L.sources + ": ");
      if (s.src && s.src.length) {
        s.src.forEach((u, i) => {
          if (i) src.appendChild(document.createTextNode(" · "));
          let label = u.replace("https://", "");
          try { label = decodeURIComponent(label); } catch (e) {}
          src.appendChild(link(u, label.slice(0, 55)));
        });
      } else {
        src.appendChild(document.createTextNode(L.regSrc + (s.rid ? " #" + s.rid : "")));
      }
      body.appendChild(src);
      li.appendChild(body);
      ol.appendChild(li);
    }
  }

  function renderTabs() {
    const box = $("tabs");
    box.textContent = "";
    data.parts.forEach((p, i) => {
      const b = el("button", "", t().tab(L3(p.title), p.stops.length));
      b.type = "button"; b.setAttribute("role", "tab"); b.setAttribute("aria-selected", i === partIdx ? "true" : "false");
      b.addEventListener("click", () => showPart(i, { fit: true }));
      box.appendChild(b);
    });
  }

  function renderText() {
    const L = t();
    document.documentElement.lang = lang;
    document.title = L.title;
    $("homeTxt").textContent = L.home;
    $("home").href = "../?lang=" + lang;
    $("home").setAttribute("aria-label", L.home);
    $("home").title = L.home;
    $("title").textContent = L.title;
    const sel = $("pagesSel");
    if (sel) {
      sel.setAttribute("aria-label", L.ariaPages);
      sel.textContent = "";
      for (const [v, k] of [["../", "navMap"], ["../entrances/", "navEntr"], ["../run/", "navRun"], ["../museums/", "navMus"], ["../mtskheta/", "navMtskheta"], ["../ethno/", "navEthno"], ["../lost/", "navLost"]]) {
        const o = document.createElement("option"); o.value = v; o.textContent = L[k]; sel.appendChild(o);
      }
      sel.value = "../mtskheta/";
    }
    $("share").textContent = L.share;
    $("report").textContent = L.report;
    $("report").href = "../?report=mtskheta&lang=" + lang;
    $("loadingTxt").textContent = L.loading;
    $("locate").textContent = L.locate;
    $("gpx").textContent = L.gpx;
    $("lang").value = lang;
    if (part) {
      renderTabs();
      const box = $("intro");
      box.textContent = "";
      box.appendChild(el("h2", "it", L.title));
      const p = el("span"); p.innerHTML = L.intro(part); box.appendChild(p);
      renderElev();
      renderCards();
    }
    const cr = $("credits"); cr.textContent = "";
    for (const p of L.credits) cr.appendChild(el("p", "", p));
  }

  function renderElev() {
    const box = $("elevBox");
    if (!box || !part || !part.stops || !part.stops.some((s) => s.elev_m != null)) {
      if (box) box.hidden = true;
      return;
    }
    box.hidden = false;
    box.textContent = "";
    const stops = part.stops;
    const minE = part.route.elev_min ?? Math.min(...stops.map((s) => s.elev_m));
    const maxE = part.route.elev_max ?? Math.max(...stops.map((s) => s.elev_m));
    const span = Math.max(10, maxE - minE);
    const unit = lang === "en" ? "m" : (lang === "ka" ? "მ" : "м");
    const hd = el("div", "elev-hd");
    hd.appendChild(el("span", "", `${minE}–${maxE} ${unit}`));
    hd.appendChild(el("span", "", `+${part.route.ascent_m} / -${part.route.descent_m} ${unit}`));
    box.appendChild(hd);

    const W = 400, H = 64, PX = 10, PY = 8;
    let cum = 0;
    const dists = stops.map((s, i) => (cum += i === 0 ? 0 : (s.leg_m || 50)));
    const maxD = Math.max(1, dists[dists.length - 1]);
    const pts = stops.map((s, i) => {
      const x = PX + ((dists[i] / maxD) * (W - 2 * PX));
      const y = PY + (1 - (s.elev_m - minE) / span) * (H - 2 * PY);
      return { s, x: +x.toFixed(1), y: +y.toFixed(1) };
    });

    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const polyPts = pts.map((p) => `${p.x},${p.y}`).join(" ");
    const area = document.createElementNS(ns, "polygon");
    area.setAttribute("points", `${pts[0].x},${H - PY} ${polyPts} ${pts[pts.length - 1].x},${H - PY}`);
    area.setAttribute("fill", "var(--accent)");
    area.setAttribute("fill-opacity", "0.14");
    svg.appendChild(area);
    const line = document.createElementNS(ns, "polyline");
    line.setAttribute("points", polyPts);
    line.setAttribute("fill", "none");
    line.setAttribute("stroke", "var(--accent)");
    line.setAttribute("stroke-width", "2.2");
    line.setAttribute("stroke-linejoin", "round");
    svg.appendChild(line);
    for (const pt of pts) {
      const c = document.createElementNS(ns, "circle");
      c.setAttribute("cx", pt.x); c.setAttribute("cy", pt.y);
      c.setAttribute("r", pt.s.n === active ? "5.2" : "3.5");
      c.setAttribute("fill", pt.s.n === active ? "#1c7ed6" : "var(--accent)");
      c.setAttribute("stroke", "#fff"); c.setAttribute("stroke-width", "1.5");
      c.dataset.stop = String(pt.s.n);
      const tt = document.createElementNS(ns, "title");
      tt.textContent = `#${pt.s.n} ${L3(pt.s.name)} (${pt.s.elev_m} ${unit})`;
      c.appendChild(tt);
      c.addEventListener("click", () => select(pt.s.n, { fly: true, scroll: true }));
      svg.appendChild(c);
    }
    box.appendChild(svg);
  }

  function select(n, opt) {
    opt = opt || {};
    active = n;
    for (const k of Object.keys(markers)) markers[k].getElement().classList.toggle("active", +k === n);
    document.querySelectorAll(".card").forEach((c) => c.classList.toggle("active", c.id === "s" + n));
    document.querySelectorAll("#elevBox circle").forEach((c) => {
      const on = +c.dataset.stop === n;
      c.setAttribute("r", on ? "5.2" : "3.5");
      c.setAttribute("fill", on ? "#1c7ed6" : "var(--accent)");
    });
    const s = part.stops.find((x) => x.n === n);
    if (!s) return;
    if (opt.fly && map) map.flyTo({ center: [s.lon, s.lat], zoom: Math.max(map.getZoom(), 16.5), duration: 800 });
    if (opt.scroll) { const c = $("s" + n); if (c) c.scrollIntoView({ behavior: "smooth", block: "start" }); }
    try { history.replaceState(null, "", "#" + n); } catch (e) {}
  }

  const routeFeature = () => ({ type: "Feature", geometry: { type: "LineString", coordinates: part.route.coords } });
  function addRoute() {
    if (!part) return;
    if (map.getSource("route")) { map.getSource("route").setData(routeFeature()); return; }
    map.addSource("route", { type: "geojson", data: routeFeature() });
    map.addLayer({ id: "route-casing", type: "line", source: "route", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#ffffff", "line-width": 7, "line-opacity": 0.85 } });
    map.addLayer({ id: "route-line", type: "line", source: "route", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#0b7285", "line-width": 4, "line-dasharray": [2, 1.5] } });
  }

  function addMarkers() {
    if (!map || !part) return;
    for (const k of Object.keys(markers)) markers[k].remove();
    markers = {};
    if (startMarker) startMarker.remove();
    const st = el("div", "mk start", "S"); st.title = t().start(part); st.setAttribute("aria-label", t().start(part));
    startMarker = new maplibregl.Marker({ element: st }).setLngLat([part.start.lon, part.start.lat]).addTo(map);
    for (const s of part.stops) {
      const m = el("button", "mk" + (s.n === active ? " active" : "") + (done.has(s.id) ? " done" : ""), String(s.n));
      m.type = "button"; m.title = L3(s.name) + ", " + L3(s.address);
      m.addEventListener("click", (ev) => { ev.stopPropagation(); select(s.n, { scroll: true }); });
      markers[s.n] = new maplibregl.Marker({ element: m }).setLngLat([s.lon, s.lat]).addTo(map);
      m.setAttribute("aria-label", s.n + ". " + L3(s.name));
    }
    fanMarkers();
  }

  // Stops that lie on top of each other on the screen (the interior of a building: 3-12 m apart) are fanned out in a circle around their common centre while the map is zoomed in (from zoom 16):
  // only the markers move, the positions in the data and the route stay; the offsets are counted again at every change of the zoom
  function fanMarkers() {
    if (!map || !part) return;
    const ms = part.stops.filter((s) => markers[s.n]);
    for (const s of ms) markers[s.n].setOffset([0, 0]);
    if (map.getZoom() < 16) return;
    const pts = ms.map((s) => ({ s, p: map.project([s.lon, s.lat]) }));
    const grp = pts.map((_, i) => i), find = (i) => (grp[i] === i ? i : (grp[i] = find(grp[i])));
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) if (Math.hypot(pts[i].p.x - pts[j].p.x, pts[i].p.y - pts[j].p.y) < 28) grp[find(j)] = find(i);
    const by = {};
    pts.forEach((o, i) => (by[find(i)] = by[find(i)] || []).push(o));
    for (const g of Object.values(by)) {
      if (g.length < 2) continue;
      const cx = g.reduce((a, o) => a + o.p.x, 0) / g.length, cy = g.reduce((a, o) => a + o.p.y, 0) / g.length;
      const r = Math.max(18, 15 / Math.sin(Math.PI / g.length));
      g.sort((a, b) => a.s.n - b.s.n).forEach((o, k) => {
        const a = -Math.PI / 2 + (2 * Math.PI * k) / g.length;
        markers[o.s.n].setOffset([cx + r * Math.cos(a) - o.p.x, cy + r * Math.sin(a) - o.p.y]);
      });
    }
  }

  const partBounds = () => { const c = part.route.coords, b = new maplibregl.LngLatBounds(c[0], c[0]); for (const p of c) b.extend(p); return b; };
  function showPart(i, opt) {
    opt = opt || {};
    partIdx = i; part = data.parts[i]; active = 0;
    renderText();
    if (map) {
      if (map.isStyleLoaded() || map.getSource("route")) addRoute();
      addMarkers();
      if (opt.fit) map.fitBounds(partBounds(), { padding: 50, duration: 700 });
    }
    try { const u = new URL(location.href); if (i) u.searchParams.set("part", part.id); else u.searchParams.delete("part"); history.replaceState(null, "", u.pathname + u.search); } catch (e) {}
    $("list").scrollTop = 0;
  }

  function initMap() {
    map = new maplibregl.Map({ container: "map", style: BASE, bounds: partBounds(), fitBoundsOptions: { padding: 50 }, minZoom: 10, maxZoom: 19, attributionControl: true });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    let fell = false;
    map.on("error", (e) => { if (fell || map.isStyleLoaded() || (e && e.sourceId)) return; fell = true; map.setStyle(BG_STYLE); });
    map.on("style.load", addRoute);
    map.on("load", () => { addRoute(); $("loading").hidden = true; });
    map.on("zoom", fanMarkers);
    addMarkers();
  }

  function metersBetween(la1, lo1, la2, lo2) { return Math.hypot((la1 - la2) * 111320, (lo1 - lo2) * 111320 * Math.cos(la1 * Math.PI / 180)); }
  $("locate").addEventListener("click", () => {
    if (!data || !part) return;
    const w = $("where"), L = t();
    w.hidden = false;
    if (!navigator.geolocation) { w.textContent = L.nogeo; return; }
    w.textContent = L.busy;
    navigator.geolocation.getCurrentPosition((g) => {
      const la = g.coords.latitude, lo = g.coords.longitude;
      if (map) {
        if (!meMarker) meMarker = new maplibregl.Marker({ element: el("div", "mk me") });
        meMarker.setLngLat([lo, la]).addTo(map);
      }
      const rest = data.parts.flatMap((p) => p.stops).filter((s) => !done.has(s.id));
      if (!rest.length) { w.textContent = L.alldone; return; }
      let best = null;
      for (const s of rest) { const d = metersBetween(la, lo, s.lat, s.lon); if (!best || d < best.d) best = { s, d }; }
      const pi = data.parts.findIndex((p) => p.stops.some((x) => x.id === best.s.id));
      if (pi !== partIdx) showPart(pi);
      w.hidden = false;
      w.textContent = L.nearest(best.s.n, L3(best.s.address), Math.round(best.d / 10) * 10);
      select(best.s.n, { scroll: true });
      if (map) map.fitBounds(new maplibregl.LngLatBounds().extend([lo, la]).extend([best.s.lon, best.s.lat]), { padding: 90, maxZoom: 17, duration: 800 });
    }, () => { w.textContent = L.denied; }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 });
  });

  function xmlEsc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  $("gpx").addEventListener("click", () => {
    if (!data || !part) return;
    const rows = ['<?xml version="1.0" encoding="UTF-8"?>', '<gpx version="1.1" creator="Tbilisi through time" xmlns="http://www.topografix.com/GPX/1/1">',
      "<metadata><name>" + xmlEsc(t().title) + "</name></metadata>",
      '<wpt lat="' + part.start.lat + '" lon="' + part.start.lon + '"><name>' + xmlEsc(L3(part.start.name)) + "</name></wpt>"];
    for (const s of part.stops) rows.push('<wpt lat="' + s.lat + '" lon="' + s.lon + '"><name>' + s.n + ". " + xmlEsc(L3(s.name)) + "</name><desc>" + xmlEsc(L3(s.address)) + "</desc></wpt>");
    rows.push("<trk><name>" + xmlEsc(t().title) + "</name><trkseg>");
    for (const c of part.route.coords) rows.push('<trkpt lat="' + c[1] + '" lon="' + c[0] + '"/>');
    rows.push("</trkseg></trk></gpx>");
    const url = URL.createObjectURL(new Blob([rows.join("\n")], { type: "application/gpx+xml" }));
    const a = document.createElement("a"); a.href = url; a.download = "mtskheta-" + part.id + ".gpx"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  $("lang").addEventListener("change", (e) => {
    lang = e.target.value;
    try { localStorage.setItem("mtsLang", lang); } catch (err) {}
    try { const u = new URL(location.href); u.searchParams.set("lang", lang); history.replaceState(null, "", u.pathname + u.search + u.hash); } catch (err) {}
    renderText();
    if (!data || !part) return;
    addMarkers();
  });
  if ($("pagesSel")) $("pagesSel").addEventListener("change", (e) => {
    if (e.target.value && e.target.value !== "../mtskheta/") location.href = e.target.value + "?lang=" + lang;
  });
  $("share").addEventListener("click", async () => {
    const b = $("share"), u = new URL(location.href); u.searchParams.set("lang", lang);
    try {
      await navigator.clipboard.writeText(u.toString());
      b.textContent = t().copied; setTimeout(() => { b.textContent = t().share; }, 1800);
    } catch (e) {
      window.prompt(t().share, u.toString());
    }
  });

  renderText();
  const getJSON = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });
  Promise.all([
    getJSON("../data/mtskheta_tour.json"),
    getJSON("../data/photos.json").catch(() => ({}))
  ]).then(([d, ph]) => {
    data = d; photosDb = ph || {};
    let initHash = "";
    try { initHash = decodeURIComponent(location.hash.slice(1)); } catch (e) { initHash = location.hash.slice(1); }
    const pq = new URLSearchParams(location.search).get("part");
    let pi = pq ? data.parts.findIndex((p) => p.id === pq) : 0;
    if (pi < 0) pi = 0;
    let initStop = 0;
    if (initHash) {
      const byId = data.parts.findIndex((p) => p.stops.some((x) => x.id === initHash));
      if (byId >= 0) {
        pi = byId;
        initStop = data.parts[pi].stops.find((x) => x.id === initHash).n;
      } else if (/^\d+$/.test(initHash)) {
        const n = +initHash;
        if (data.parts[pi].stops.some((x) => x.n === n)) initStop = n;
        else {
          const byN = data.parts.findIndex((p) => p.stops.some((x) => x.n === n));
          if (byN >= 0) { pi = byN; initStop = n; }
        }
      }
    }
    showPart(pi);
    initMap();
    if (initStop) setTimeout(() => select(initStop, { fly: true, scroll: true }), 400);
  }).catch((e) => {
    const sp = $("loading") && $("loading").querySelector(".spin");
    if (sp) sp.hidden = true;
    $("loadingTxt").textContent = "Error: " + (e && e.message ? e.message : e);
  });
})();
