const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => Array.from(root.querySelectorAll(s));

const OSM_STYLE = {
  version: 8,
  sources: {
    osm: {
      type: "raster",
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      attribution: "© OpenStreetMap",
    },
  },
  layers: [{ id: "osm", type: "raster", source: "osm" }],
};

function toast(msg, err = false) {
  const t = $("#toast");
  t.textContent = msg;
  t.className = "toast" + (err ? " err" : "");
  clearTimeout(toast._tm);
  toast._tm = setTimeout(() => { t.textContent = ""; }, 4500);
}

async function apiGet(url) {
  const r = await fetch(url, { cache: "no-store" });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || r.statusText);
  return d;
}

async function apiPost(url, body) {
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || r.statusText);
  return d;
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const c of children) {
    if (typeof c === "string") node.appendChild(document.createTextNode(c));
    else if (c) node.appendChild(c);
  }
  return node;
}

// ---------- Tabs ----------
$$("#main-tabs .tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    $$("#main-tabs .tab").forEach((b) => b.classList.toggle("active", b === btn));
    $$(".panel").forEach((p) => p.classList.toggle("active", p.id === "tab-" + btn.dataset.tab));
    if (btn.dataset.tab === "objects" && objMap) objMap.resize();
    if (btn.dataset.tab === "events" && evMap) evMap.resize();
    if (btn.dataset.tab === "photos") loadPhotoGuard();
    if (btn.dataset.tab === "streets" && !$("#st-list").children.length) searchStreets();
    if (btn.dataset.tab === "events" && !$("#ev-list").children.length) searchEvents();
    if (btn.dataset.tab === "release") loadReleaseInfo();
  });
});

// ---------- Maps ----------
let objMap = null, objMarker = null, evMap = null, evMarker = null;
let onObjCoordPick = null, onEvCoordPick = null;

function initMaps() {
  if (typeof maplibregl === "undefined") return;
  objMap = new maplibregl.Map({ container: "map-objects", style: OSM_STYLE, center: [44.8015, 41.6938], zoom: 13 });
  objMap.on("click", (e) => { if (onObjCoordPick) onObjCoordPick(e.lngLat.lng, e.lngLat.lat); });

  evMap = new maplibregl.Map({ container: "map-events", style: OSM_STYLE, center: [44.8015, 41.6938], zoom: 11 });
  evMap.on("click", (e) => { if (onEvCoordPick) onEvCoordPick(e.lngLat.lng, e.lngLat.lat); });
}

function setMarker(map, cur, lon, lat, onDrag) {
  if (!map || lon == null || lat == null) return cur;
  if (!cur) {
    cur = new maplibregl.Marker({ draggable: true, color: "#e0735c" }).setLngLat([lon, lat]).addTo(map);
    cur.on("dragend", () => {
      const ll = cur.getLngLat();
      if (onDrag) onDrag(ll.lng, ll.lat);
    });
  } else {
    cur.setLngLat([lon, lat]);
  }
  map.flyTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), 15), duration: 400 });
  return cur;
}

// ---------- TAB 1: OBJECTS ----------
let currentObj = null;

async function searchObjects() {
  try {
    const q = $("#obj-q").value;
    const layer = $("#obj-layer").value;
    const gap = $("#obj-gap").value;
    const res = await apiGet(`/api/objects?q=${encodeURIComponent(q)}&layer=${encodeURIComponent(layer)}&gap=${encodeURIComponent(gap)}&limit=80`);
    const list = $("#obj-list");
    list.textContent = "";
    if (!res.items.length) {
      list.appendChild(el("div", { class: "muted", text: "Ничего не найдено." }));
      return;
    }
    for (const it of res.items) {
      const node = el("div", { class: "list-item", onclick: () => openObject(it.layer, it.id, node) }, [
        el("strong", { text: it.title || it.id }),
        el("div", { class: "sub" }, [
          el("span", { class: "pill", text: it.layer }),
          el("span", { text: it.id }),
          el("span", { class: "pill " + (it.has_photo ? "good" : "bad"), text: it.has_photo ? "фото" : "нет фото" }),
          el("span", { class: "pill " + (it.name_languages === 3 ? "good" : "bad"), text: `${it.name_languages}/3 яз` }),
        ]),
      ]);
      list.appendChild(node);
    }
  } catch (e) { toast(e.message, true); }
}

async function openObject(layer, id, rowNode) {
  try {
    $$("#obj-list .list-item").forEach((x) => x.classList.remove("sel"));
    if (rowNode) rowNode.classList.add("sel");
    const data = await apiGet(`/api/object?layer=${encodeURIComponent(layer)}&id=${encodeURIComponent(id)}`);
    renderObjectEditor(layer, data.object, false);
  } catch (e) { toast(e.message, true); }
}

function newObjectWizard() {
  const layer = $("#obj-layer").value || "places";
  const templates = {
    places: { id: "custom-" + Date.now(), k: "place", lon: 44.8015, lat: 41.6938, n: { ru: "", en: "", ka: "" }, a: { ru: "", en: "", ka: "" }, s: { u: "", l: "manual" } },
    monuments: { type: "Feature", geometry: { type: "Point", coordinates: [44.8015, 41.6938] }, properties: { id: "", name: "", address: "", cls: "monument", fn: "", monument: true, national: false, y0: null, y1: null, prec: "year", src: "", unc: false } },
    religious: { id: "custom_" + Date.now(), rel: "orthodox", from: 1900, date: "1900", lat: 41.6938, lon: 44.8015, name: { ru: "", en: "", ka: "" }, status: { ru: "действует", en: "in use", ka: "მოქმედია" }, note: { ru: "", en: "", ka: "" }, src: [] },
    sculptures: { id: "custom_" + Date.now(), k: "statue", lon: 44.8015, lat: 41.6938, y: null, n: { ru: "", en: "", ka: "" }, d: { ru: "", en: "", ka: "" }, ph: "" },
    plaques: { id: "custom_" + Date.now(), lon: 44.8015, lat: 41.6938, y: null, n: { ru: "", en: "", ka: "" }, d: { ru: "", en: "", ka: "" }, ph: "" },
  };
  renderObjectEditor(layer, templates[layer] || templates.places, true);
}

function getCoordsFromObj(layer, obj) {
  if (layer === "monuments") return obj.geometry.coordinates;
  return [obj.lon, obj.lat];
}

function setCoordsOnObj(layer, obj, lon, lat) {
  const rlon = Number(lon.toFixed(6));
  const rlat = Number(lat.toFixed(6));
  if (layer === "monuments") obj.geometry.coordinates = [rlon, rlat];
  else { obj.lon = rlon; obj.lat = rlat; }
}

function renderObjectEditor(layer, obj, isNew) {
  currentObj = { layer, obj: structuredClone(obj), isNew };
  const ed = $("#obj-editor");
  ed.textContent = "";

  const [lon, lat] = getCoordsFromObj(layer, obj);
  const syncMap = (lo, la) => {
    setCoordsOnObj(layer, currentObj.obj, lo, la);
    const ilon = $("#ed-lon"), ilat = $("#ed-lat");
    if (ilon) ilon.value = currentObj.obj.lon ?? currentObj.obj.geometry.coordinates[0];
    if (ilat) ilat.value = currentObj.obj.lat ?? currentObj.obj.geometry.coordinates[1];
  };
  onObjCoordPick = (lo, la) => {
    syncMap(lo, la);
    objMarker = setMarker(objMap, objMarker, lo, la, syncMap);
  };
  objMarker = setMarker(objMap, objMarker, lon, lat, syncMap);

  const oid = layer === "monuments" ? obj.properties.id : obj.id;
  const header = el("div", { class: "row space" }, [
    el("h3", { text: `${isNew ? "Новый объект" : "Редактирование"} · ${layer} (${oid || "авто"})` }),
    !isNew ? el("button", { class: "danger", text: "Удалить", onclick: () => deleteCurrentObject() }) : null,
  ]);

  const coordRow = el("div", { class: "grid-2" }, [
    el("label", {}, ["Долгота (lon)", el("input", { id: "ed-lon", type: "number", step: "0.00001", value: lon, oninput: (e) => setCoordsOnObj(layer, currentObj.obj, Number(e.target.value), getCoordsFromObj(layer, currentObj.obj)[1]) })]),
    el("label", {}, ["Широта (lat)", el("input", { id: "ed-lat", type: "number", step: "0.00001", value: lat, oninput: (e) => setCoordsOnObj(layer, currentObj.obj, getCoordsFromObj(layer, currentObj.obj)[0], Number(e.target.value)) })]),
  ]);

  const form = el("div", { class: "card" }, [header, coordRow]);
  const scriptWarn = el("div", { class: "warn" });

  const checkScripts = async (ru, en, ka) => {
    try {
      const r = await apiPost("/api/check_scripts", { ru: ru || "", en: en || "", ka: ka || "" });
      scriptWarn.textContent = r.warnings.join(" · ");
    } catch {}
  };

  if (layer === "places") {
    const o = currentObj.obj;
    o.n = o.n || { ru: "", en: "", ka: "" };
    o.a = o.a || { ru: "", en: "", ka: "" };
    o.s = o.s || { u: "", l: "manual" };
    form.append(
      el("div", { class: "grid-2" }, [
        el("label", {}, ["ID", el("input", { type: "text", value: o.id, disabled: !isNew, oninput: (e) => { o.id = e.target.value; } })]),
        el("label", {}, ["Тип (k)", el("input", { type: "text", value: o.k || "", oninput: (e) => { o.k = e.target.value; } })]),
      ]),
      el("div", { class: "grid-3" }, ["ru", "en", "ka"].map((l) =>
        el("label", {}, [`Название (${l.toUpperCase()})`, el("input", { type: "text", value: o.n[l] || "", oninput: (e) => { o.n[l] = e.target.value; checkScripts(o.n.ru, o.n.en, o.n.ka); } })])
      )),
      el("div", { class: "grid-3" }, ["ru", "en", "ka"].map((l) =>
        el("label", {}, [`Описание (${l.toUpperCase()})`, el("textarea", { oninput: (e) => { o.a[l] = e.target.value; } }, [o.a[l] || ""])])
      )),
      el("div", { class: "grid-2" }, [
        el("label", {}, ["Источник URL (s.u)", el("input", { type: "text", value: o.s.u || "", oninput: (e) => { o.s.u = e.target.value; } })]),
        el("label", {}, ["Год основания (from)", el("input", { type: "number", value: o.from ?? "", oninput: (e) => { o.from = e.target.value ? Number(e.target.value) : undefined; } })]),
      ]),
      scriptWarn
    );
  } else if (layer === "monuments") {
    const p = currentObj.obj.properties;
    form.append(
      el("div", { class: "grid-2" }, [
        el("label", {}, ["Название", el("input", { type: "text", value: p.name || "", oninput: (e) => { p.name = e.target.value; } })]),
        el("label", {}, ["Адрес", el("input", { type: "text", value: p.address || "", oninput: (e) => { p.address = e.target.value; } })]),
      ]),
      el("div", { class: "grid-3" }, [
        el("label", {}, ["Год от (y0)", el("input", { type: "number", value: p.y0 ?? "", oninput: (e) => { p.y0 = e.target.value ? Number(e.target.value) : null; } })]),
        el("label", {}, ["Год до (y1)", el("input", { type: "number", value: p.y1 ?? "", oninput: (e) => { p.y1 = e.target.value ? Number(e.target.value) : null; } })]),
        el("label", {}, ["raw_date", el("input", { type: "text", value: p.raw_date || "", oninput: (e) => { p.raw_date = e.target.value || null; } })]),
      ]),
      el("div", { class: "grid-2" }, [
        el("label", {}, ["Источник (src)", el("input", { type: "text", value: p.src || "", oninput: (e) => { p.src = e.target.value || null; } })]),
        el("label", {}, ["Неуверенная дата (unc)", el("select", { onchange: (e) => { p.unc = e.target.value === "1"; } }, [
          el("option", { value: "0", ...(p.unc ? {} : { selected: "" }) }, ["нет"]),
          el("option", { value: "1", ...(p.unc ? { selected: "" } : {}) }, ["да"]),
        ])]),
      ])
    );
  } else if (layer === "religious") {
    const o = currentObj.obj;
    o.name = o.name || { ru: "", en: "", ka: "" };
    o.note = o.note || { ru: "", en: "", ka: "" };
    form.append(
      el("div", { class: "grid-3" }, [
        el("label", {}, ["ID", el("input", { type: "text", value: o.id, disabled: !isNew, oninput: (e) => { o.id = e.target.value; } })]),
        el("label", {}, ["Год (from)", el("input", { type: "number", value: o.from ?? "", oninput: (e) => { o.from = Number(e.target.value); } })]),
        el("label", {}, ["Дата строка", el("input", { type: "text", value: o.date || "", oninput: (e) => { o.date = e.target.value; } })]),
      ]),
      el("div", { class: "grid-3" }, ["ru", "en", "ka"].map((l) =>
        el("label", {}, [`Название (${l.toUpperCase()})`, el("input", { type: "text", value: o.name[l] || "", oninput: (e) => { o.name[l] = e.target.value; checkScripts(o.name.ru, o.name.en, o.name.ka); } })])
      )),
      el("div", { class: "grid-3" }, ["ru", "en", "ka"].map((l) =>
        el("label", {}, [`Примечание (${l.toUpperCase()})`, el("textarea", { oninput: (e) => { o.note[l] = e.target.value; } }, [o.note[l] || ""])])
      )),
      el("label", {}, ["Источники (по 1 URL на строку)", el("textarea", { oninput: (e) => { o.src = e.target.value.split("\n").map((s) => s.trim()).filter(Boolean); } }, [(o.src || []).join("\n")])]),
      scriptWarn
    );
  } else {
    // sculptures / plaques
    const o = currentObj.obj;
    o.n = o.n || { ru: "", en: "", ka: "" };
    o.d = o.d || { ru: "", en: "", ka: "" };
    form.append(
      el("div", { class: "grid-2" }, [
        el("label", {}, ["ID", el("input", { type: "text", value: o.id, disabled: !isNew, oninput: (e) => { o.id = e.target.value; } })]),
        el("label", {}, ["Год (y)", el("input", { type: "number", value: o.y ?? "", oninput: (e) => { o.y = e.target.value ? Number(e.target.value) : null; } })]),
      ]),
      el("div", { class: "grid-3" }, ["ru", "en", "ka"].map((l) =>
        el("label", {}, [`Название (${l.toUpperCase()})`, el("input", { type: "text", value: o.n[l] || "", oninput: (e) => { o.n[l] = e.target.value; checkScripts(o.n.ru, o.n.en, o.n.ka); } })])
      )),
      el("div", { class: "grid-3" }, ["ru", "en", "ka"].map((l) => {
        const cnt = el("span", { class: "muted", text: `${(o.d[l] || "").length}/330` });
        return el("label", {}, [
          el("span", {}, [`Описание (${l.toUpperCase()}) · `, cnt]),
          el("textarea", { oninput: (e) => { o.d[l] = e.target.value; cnt.textContent = `${e.target.value.length}/330`; } }, [o.d[l] || ""]),
        ]);
      })),
      scriptWarn
    );
  }

  // Photos block for supported layers
  const phRaw = layer === "monuments" ? currentObj.obj.properties.ph : currentObj.obj.ph;
  if (layer !== "places") {
    const files = (phRaw || "").split("|").filter(Boolean);
    const strip = el("div", { class: "photo-strip" });
    for (const f of files) {
      const box = el("div", { class: "photo-box" }, [
        el("div", { class: "muted", text: f }),
        el("div", { class: "row" }, [
          el("button", { class: "danger", text: "Отвязать", onclick: async () => {
            try {
              await apiPost("/api/photos/detach", { layer, id: oid, file: f });
              toast("Фото отвязано");
              openObject(layer, oid);
            } catch (e) { toast(e.message, true); }
          } }),
          el("button", { text: "Блок", onclick: async () => {
            const why = prompt("Причина блокировки в photo_guard.json:");
            if (!why) return;
            try {
              await apiPost("/api/photos/guard", { action: "block", id: oid, file: f, note: why });
              await apiPost("/api/photos/detach", { layer, id: oid, file: f });
              toast("Добавлено в blocklist и отвязано");
              openObject(layer, oid);
            } catch (e) { toast(e.message, true); }
          } }),
        ]),
      ]);
      apiGet(`/api/photos/meta?file=${encodeURIComponent(f)}`).then((r) => {
        if (r.meta && r.meta.thumb) {
          const src = /^https?:/.test(r.meta.thumb) ? r.meta.thumb : "/site/" + r.meta.thumb;
          box.prepend(el("img", { src, loading: "lazy" }));
        }
      }).catch(() => {});
      strip.appendChild(box);
    }
    form.append(el("hr"), el("div", { class: "row space" }, [el("strong", { text: "Фотографии объекта" }), el("span", { class: "muted", text: "Новые фото добавляйте во вкладке «Фото и photo_guard»" })]), strip);
  }

  form.append(
    el("div", { class: "row" }, [
      el("button", { class: "ok", text: "Сохранить изменения", onclick: saveCurrentObject }),
    ])
  );
  ed.appendChild(form);
}

async function saveCurrentObject() {
  if (!currentObj) return;
  try {
    const res = await apiPost("/api/object", {
      layer: currentObj.layer,
      object: currentObj.obj,
      is_new: currentObj.isNew,
    });
    toast(`Сохранено: ${res.layer} / ${res.id}`);
    currentObj.isNew = false;
  } catch (e) { toast(e.message, true); }
}

async function deleteCurrentObject() {
  if (!currentObj || currentObj.isNew) return;
  const oid = currentObj.layer === "monuments" ? currentObj.obj.properties.id : currentObj.obj.id;
  let reason = "";
  if (currentObj.layer === "places") {
    reason = prompt("Укажите причину удаления (будет записано в places_edits.json -> drop):") || "";
    if (!reason.trim()) return;
  } else if (!confirm(`Удалить ${currentObj.layer} / ${oid}?`)) {
    return;
  }
  try {
    await apiPost("/api/object/delete", { layer: currentObj.layer, id: oid, reason });
    toast("Удалено: " + oid);
    $("#obj-editor").textContent = "Объект удалён.";
    searchObjects();
  } catch (e) { toast(e.message, true); }
}

$("#obj-search-btn").onclick = searchObjects;
$("#obj-q").addEventListener("keydown", (e) => { if (e.key === "Enter") searchObjects(); });
$("#obj-new-btn").onclick = newObjectWizard;

// ---------- TAB 2: PHOTOS & GUARD ----------
let fetchedCommons = null;

$("#cm-fetch").onclick = async () => {
  try {
    const q = $("#cm-file").value.trim();
    if (!q) return;
    const m = await apiGet(`/api/commons?file=${encodeURIComponent(q)}`);
    fetchedCommons = m;
    const prev = $("#cm-preview");
    prev.textContent = "";
    prev.append(
      el("div", { class: "row" }, [
        el("img", { src: m.thumb, style: "max-height:140px;border-radius:8px" }),
        el("div", {}, [
          el("div", {}, [el("strong", { text: m.file })]),
          el("div", { class: "muted", text: `${m.w}×${m.h} · ${m.mime}` }),
          el("div", { class: "muted", text: `Автор: ${m.author}` }),
          el("div", { class: "muted", text: `Лицензия: ${m.license}` }),
          m.lat != null ? el("div", { class: "muted", text: `Геометка Commons: ${m.lat}, ${m.lon}` }) : el("div", { class: "warn", text: "Геометки в Commons нет" }),
        ]),
      ])
    );
    $("#cm-attach").disabled = false;
  } catch (e) { toast(e.message, true); }
};

$("#cm-attach").onclick = async () => {
  if (!fetchedCommons) return;
  try {
    const layer = $("#cm-layer").value;
    const id = $("#cm-obj-id").value.trim();
    if (!id) return toast("Укажите ID объекта", true);
    await apiPost("/api/photos/attach", { layer, id, file: fetchedCommons.file, meta: fetchedCommons });
    toast(`Фото привязано к ${layer}:${id}`);
  } catch (e) { toast(e.message, true); }
};

async function loadPhotoGuard() {
  try {
    const g = await apiGet("/api/photos/guard");
    const box = $("#pg-lists");
    box.textContent = "";
    box.append(el("h4", { text: `Одобрено (${g.approved.length})` }));
    for (const a of g.approved) {
      box.append(el("div", { class: "muted", text: `${a.id} · ${a.file} — ${a.basis} (${a.date})` }));
    }
    box.append(el("h4", { text: `Чёрный список (${g.blocklist.length})` }));
    for (const b of g.blocklist) {
      box.append(el("div", { class: "muted", text: `${b.id} · ${b.file} — ${b.why} (${b.date})` }));
    }
  } catch (e) { toast(e.message, true); }
}

$("#pg-save").onclick = async () => {
  try {
    await apiPost("/api/photos/guard", {
      action: $("#pg-action").value,
      id: $("#pg-id").value.trim(),
      file: $("#pg-file").value.trim(),
      note: $("#pg-note").value.trim(),
    });
    toast("Правило photo_guard сохранено");
    loadPhotoGuard();
  } catch (e) { toast(e.message, true); }
};

$("#pg-apply").onclick = async () => {
  try {
    const r = await apiPost("/api/run", { cmd: "apply_photo_guard" });
    toast(r.ok ? "apply_photo_guard выполнен" : "Ошибка apply_photo_guard", !r.ok);
    alert(r.stdout + "\n" + r.stderr);
  } catch (e) { toast(e.message, true); }
};

// ---------- TAB 3: STREETS ----------
let currentStreet = null;

async function searchStreets() {
  try {
    const res = await apiGet(`/api/streets?q=${encodeURIComponent($("#st-q").value)}`);
    const list = $("#st-list");
    list.textContent = "";
    for (const s of res.streets.slice(0, 120)) {
      list.appendChild(el("div", { class: "list-item", onclick: () => openStreet(s.index) }, [
        el("strong", { text: s.now.ru || s.now.en }),
        el("div", { class: "sub" }, [
          el("span", { text: s.now.ka || "" }),
          el("span", { class: "pill", text: `${s.iv_count} интерв.` }),
          s.undated_count ? el("span", { class: "pill", text: `${s.undated_count} без даты` }) : null,
        ]),
      ]));
    }
  } catch (e) { toast(e.message, true); }
}

async function openStreet(idx) {
  try {
    const d = await apiGet(`/api/street?index=${idx}`);
    renderStreetEditor(d.index, d.street, d.note || { ru: "", en: "", ka: "" });
  } catch (e) { toast(e.message, true); }
}

function renderStreetEditor(index, street, note) {
  currentStreet = { index, street: structuredClone(street), note: structuredClone(note) };
  const ed = $("#st-editor");
  ed.textContent = "";
  const st = currentStreet.street;
  const nt = currentStreet.note;

  const card = el("div", { class: "card" }, [
    el("h3", { text: index == null ? "Новая улица" : `Улица #${index}: ${st.now.ru}` }),
    el("div", { class: "grid-3" }, ["ru", "en", "ka"].map((l) =>
      el("label", {}, [`Нынешнее (${l.toUpperCase()})`, el("input", { type: "text", value: st.now[l] || "", oninput: (e) => { st.now[l] = e.target.value; } })])
    )),
    el("div", { class: "grid-2" }, [
      el("label", {}, ["Источник URL (src)", el("input", { type: "text", value: st.src || "", oninput: (e) => { st.src = e.target.value; } })]),
      el("label", {}, ["Книга/страница (book)", el("input", { type: "text", value: st.book || "", oninput: (e) => { st.book = e.target.value; } })]),
    ]),
  ]);

  const ivBox = el("div", { class: "card" });
  const renderIv = () => {
    ivBox.textContent = "";
    ivBox.append(el("div", { class: "row space" }, [
      el("strong", { text: "Интервалы переименований (iv)" }),
      el("button", { text: "+ Интервал", onclick: () => { st.iv.push([1900, 1922, { ru: "", en: "", ka: "" }]); renderIv(); } }),
    ]));
    st.iv.forEach((row, i) => {
      const isNull = row[2] === null;
      const line = el("div", { class: "card" }, [
        el("div", { class: "row" }, [
          el("input", { type: "number", value: row[0], style: "max-width:95px", oninput: (e) => { row[0] = Number(e.target.value); } }),
          el("span", { text: "—" }),
          el("input", { type: "number", value: row[1], style: "max-width:95px", oninput: (e) => { row[1] = Number(e.target.value); } }),
          el("label", { style: "flex-direction:row;align-items:center" }, [
            el("input", { type: "checkbox", ...(isNull ? { checked: "" } : {}), onchange: (e) => { row[2] = e.target.checked ? null : { ru: "", en: "", ka: "" }; renderIv(); } }),
            "пропуск (null)",
          ]),
          el("button", { class: "danger", text: "×", onclick: () => { st.iv.splice(i, 1); renderIv(); } }),
        ]),
        !isNull ? el("div", { class: "grid-3" }, ["ru", "en", "ka"].map((l) =>
          el("input", { type: "text", placeholder: l.toUpperCase(), value: row[2][l] || "", oninput: (e) => { row[2][l] = e.target.value; } })
        )) : null,
      ]);
      ivBox.append(line);
    });
  };
  renderIv();

  const undBox = el("div", { class: "card" });
  const renderUnd = () => {
    undBox.textContent = "";
    st.undated = st.undated || [];
    undBox.append(el("div", { class: "row space" }, [
      el("strong", { text: "Названия без года (undated)" }),
      el("button", { text: "+ Без года", onclick: () => { st.undated.push({ ru: "", en: "", ka: "" }); renderUnd(); } }),
    ]));
    st.undated.forEach((u, i) => {
      undBox.append(el("div", { class: "row" }, [
        ...["ru", "en", "ka"].map((l) => el("input", { type: "text", placeholder: l.toUpperCase(), value: u[l] || "", oninput: (e) => { u[l] = e.target.value; } })),
        el("button", { class: "danger", text: "×", onclick: () => { st.undated.splice(i, 1); renderUnd(); } }),
      ]));
    });
  };
  renderUnd();

  const noteBox = el("div", { class: "card" }, [
    el("strong", { text: "Примечания (street_notes.json)" }),
    el("div", { class: "grid-3" }, ["ru", "en", "ka"].map((l) =>
      el("label", {}, [l.toUpperCase(), el("textarea", { oninput: (e) => { nt[l] = e.target.value; } }, [nt[l] || ""])])
    )),
  ]);

  ed.append(card, ivBox, undBox, noteBox, el("div", { class: "row" }, [
    el("button", { class: "ok", text: "Сохранить улицу", onclick: async () => {
      try {
        const res = await apiPost("/api/street", currentStreet);
        currentStreet.index = res.index;
        toast("Улица сохранена: " + res.en);
      } catch (e) { toast(e.message, true); }
    } }),
  ]));
}

$("#st-search-btn").onclick = searchStreets;
$("#st-q").addEventListener("keydown", (e) => { if (e.key === "Enter") searchStreets(); });
$("#st-new-btn").onclick = () => renderStreetEditor(null, { now: { ru: "", en: "", ka: "" }, iv: [], undated: [], src: "" }, { ru: "", en: "", ka: "" });

// ---------- TAB 4: EVENTS ----------
let currentEvent = null;

async function searchEvents() {
  try {
    const res = await apiGet(`/api/events?q=${encodeURIComponent($("#ev-q").value)}&cat=${encodeURIComponent($("#ev-cat").value)}`);
    const list = $("#ev-list");
    list.textContent = "";
    for (const ev of res.events.slice(0, 120)) {
      list.appendChild(el("div", { class: "list-item", onclick: () => renderEventEditor(ev.index, ev) }, [
        el("strong", { text: `${ev.date} · ${(ev.ru || "").slice(0, 60)}` }),
        el("div", { class: "sub" }, [
          el("span", { class: "pill", text: ev.cat }),
          ev.place ? el("span", { class: "pill good", text: "place" }) : null,
        ]),
      ]));
    }
  } catch (e) { toast(e.message, true); }
}

function renderEventEditor(index, ev) {
  currentEvent = { index, event: structuredClone(ev) };
  delete currentEvent.event.index;
  const eobj = currentEvent.event;
  eobj.src = eobj.src || [];
  const ed = $("#ev-editor");
  ed.textContent = "";

  const updatePlaceInputs = (lo, la) => {
    eobj.place = eobj.place || { lng: lo, lat: la, zoom: 15, ru: "", en: "", ka: "" };
    eobj.place.lng = Number(lo.toFixed(6));
    eobj.place.lat = Number(la.toFixed(6));
    if ($("#ev-lng")) $("#ev-lng").value = eobj.place.lng;
    if ($("#ev-lat")) $("#ev-lat").value = eobj.place.lat;
  };
  onEvCoordPick = (lo, la) => {
    updatePlaceInputs(lo, la);
    evMarker = setMarker(evMap, evMarker, lo, la, updatePlaceInputs);
  };
  if (eobj.place) evMarker = setMarker(evMap, evMarker, eobj.place.lng, eobj.place.lat, updatePlaceInputs);

  const card = el("div", { class: "card" }, [
    el("div", { class: "row space" }, [
      el("h3", { text: index == null ? "Новое событие" : `Событие #${index} (${eobj.date})` }),
      index != null ? el("button", { class: "danger", text: "Удалить", onclick: async () => {
        if (!confirm("Удалить событие?")) return;
        try {
          await apiPost("/api/event/delete", { index });
          toast("Событие удалено");
          ed.textContent = "";
          searchEvents();
        } catch (err) { toast(err.message, true); }
      } }) : null,
    ]),
    el("div", { class: "grid-3" }, [
      el("label", {}, ["Год (число)", el("input", { type: "number", value: eobj.year ?? "", oninput: (e) => { eobj.year = Number(e.target.value); } })]),
      el("label", {}, ["Дата (строка)", el("input", { type: "text", value: eobj.date || "", oninput: (e) => { eobj.date = e.target.value; } })]),
      el("label", {}, ["Категория (cat)", el("input", { type: "text", value: eobj.cat || "city", oninput: (e) => { eobj.cat = e.target.value; } })]),
    ]),
    ...["ru", "en", "ka"].map((l) =>
      el("label", {}, [`Текст (${l.toUpperCase()})`, el("textarea", { oninput: (e) => { eobj[l] = e.target.value; } }, [eobj[l] || ""])])
    ),
    el("label", {}, ["Источники (по 1 URL на строку)", el("textarea", { oninput: (e) => { eobj.src = e.target.value.split("\n").map((s) => s.trim()).filter(Boolean); } }, [(eobj.src || []).join("\n")])]),
    el("div", { class: "grid-3" }, [
      el("label", {}, ["Place lng", el("input", { id: "ev-lng", type: "number", step: "0.00001", value: eobj.place?.lng ?? "", oninput: (e) => { eobj.place = eobj.place || { zoom: 15 }; eobj.place.lng = Number(e.target.value); } })]),
      el("label", {}, ["Place lat", el("input", { id: "ev-lat", type: "number", step: "0.00001", value: eobj.place?.lat ?? "", oninput: (e) => { eobj.place = eobj.place || { zoom: 15 }; eobj.place.lat = Number(e.target.value); } })]),
      el("label", {}, ["Place zoom", el("input", { type: "number", step: "0.5", value: eobj.place?.zoom ?? 15, oninput: (e) => { eobj.place = eobj.place || {}; eobj.place.zoom = Number(e.target.value); } })]),
    ]),
    el("div", { class: "grid-3" }, ["ru", "en", "ka"].map((l) =>
      el("input", { type: "text", placeholder: `Место (${l.toUpperCase()})`, value: eobj.place?.[l] || "", oninput: (e) => { eobj.place = eobj.place || { zoom: 15 }; eobj.place[l] = e.target.value; } })
    )),
    el("div", { class: "row" }, [
      el("button", { class: "ok", text: "Сохранить событие", onclick: async () => {
        try {
          const r = await apiPost("/api/event", currentEvent);
          toast(`Событие сохранено (всего: ${r.count}, battle/invasion с place: ${r.battle_placed})`);
          searchEvents();
        } catch (err) { toast(err.message, true); }
      } }),
    ]),
  ]);
  ed.appendChild(card);
}

$("#ev-search-btn").onclick = searchEvents;
$("#ev-q").addEventListener("keydown", (e) => { if (e.key === "Enter") searchEvents(); });
$("#ev-new-btn").onclick = () => renderEventEditor(null, { year: 1900, date: "1900", cat: "city", ru: "", en: "", ka: "", src: [] });

// ---------- TAB 5: RELEASE & BUILD ----------
const clItems = [{ t: "fix", ru: "", en: "", ka: "" }];

function renderClItems() {
  const box = $("#cl-items");
  box.textContent = "";
  clItems.forEach((it, i) => {
    box.append(el("div", { class: "card", style: "margin-bottom:6px" }, [
      el("div", { class: "row" }, [
        el("select", { style: "max-width:100px", onchange: (e) => { it.t = e.target.value; } }, [
          el("option", { value: "fix", ...(it.t === "fix" ? { selected: "" } : {}) }, ["fix"]),
          el("option", { value: "new", ...(it.t === "new" ? { selected: "" } : {}) }, ["new"]),
        ]),
        el("button", { class: "danger", text: "Удалить пункт", onclick: () => { clItems.splice(i, 1); renderClItems(); } }),
      ]),
      el("div", { class: "grid-3" }, ["ru", "en", "ka"].map((l) =>
        el("textarea", { placeholder: l.toUpperCase(), oninput: (e) => { it[l] = e.target.value; } }, [it[l] || ""])
      )),
    ]));
  });
}
$("#cl-add-item").onclick = () => { clItems.push({ t: "fix", ru: "", en: "", ka: "" }); renderClItems(); };

$("#cl-save").onclick = async () => {
  try {
    await apiPost("/api/changelog", { version: $("#cl-ver").value.trim(), date: $("#cl-date").value.trim(), items: clItems });
    const r = await apiPost("/api/run", { cmd: "build_version" });
    $("#run-log").textContent = `$ ${r.cmd}\n${r.stdout}\n${r.stderr}`;
    toast("Changelog и version.json обновлены");
  } catch (e) { toast(e.message, true); }
};

$$("[data-run]").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const log = $("#run-log");
    log.textContent = `Запуск ${btn.dataset.run}…`;
    try {
      const r = await apiPost("/api/run", { cmd: btn.dataset.run });
      log.textContent = `$ ${r.cmd}  [exit ${r.code}]\n\n${r.stdout}\n${r.stderr}`;
      toast(r.ok ? `${btn.dataset.run}: OK` : `${btn.dataset.run}: ошибка`, !r.ok);
    } catch (e) { log.textContent = e.message; toast(e.message, true); }
  });
});

$("#restore-btn").onclick = async () => {
  if (!confirm("Откатить все файлы, изменённые в этой сессии?")) return;
  try {
    const r = await apiPost("/api/restore", {});
    toast(`Восстановлено файлов: ${r.restored.length}`);
    loadReleaseInfo();
  } catch (e) { toast(e.message, true); }
};

async function loadReleaseInfo() {
  try {
    const [st, cl] = await Promise.all([apiGet("/api/stats"), apiGet("/api/changelog")]);
    $("#cl-date").value = new Date().toISOString().slice(0, 10);
    if (cl.entries?.length && !$("#cl-ver").value) {
      const parts = cl.entries[0].version.split(".").map(Number);
      parts[2] += 1;
      $("#cl-ver").value = parts.join(".");
    }
    $("#backup-list").textContent = st.backups.length ? "Резервные копии сессии: " + st.backups.join(", ") : "Пока ничего не менялось.";
    const tbl = el("table", {}, [
      el("tr", {}, ["Слой", "Всего", "3 яз", "Опис.", "Фото"].map((h) => el("th", { text: h }))),
      ...st.layers.map((r) => el("tr", {}, [
        el("td", { text: r.layer }), el("td", { text: r.total }), el("td", { text: r.langs_3 }),
        el("td", { text: r.described }), el("td", { text: r.photographed }),
      ])),
    ]);
    const box = $("#stats-table");
    box.textContent = "";
    box.append(tbl);
  } catch (e) { toast(e.message, true); }
}

window.addEventListener("DOMContentLoaded", () => {
  initMaps();
  renderClItems();
  searchObjects();
});
