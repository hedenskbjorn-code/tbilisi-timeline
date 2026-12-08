(() => {
  "use strict";
  const L = ["ka", "en", "ru"];
  let lang = "en";
  const langs = (navigator.languages && navigator.languages.length) ? navigator.languages : [navigator.language || "en"];
  for (const c of langs) {
    const s = String(c || "").slice(0, 2).toLowerCase();
    if (L.includes(s)) { lang = s; break; }
  }
  try { const s = localStorage.getItem("lang"); if (L.includes(s)) lang = s; } catch (e) {}
  const sp = new URLSearchParams(location.search);
  const q = sp.get("lang");
  if (L.includes(q)) lang = q;
  window.__bootLang = lang;
  document.documentElement.lang = lang;
  let mode = sp.get("mode");
  if (mode !== "simple" && mode !== "expert") {
    try { const m = localStorage.getItem("ui_mode"); if (m === "simple" || m === "expert") mode = m; } catch (e) {}
  }
  if (mode !== "simple" && mode !== "expert") mode = sp.has("e2e") ? "expert" : "simple";
  window.__bootMode = mode;
  document.documentElement.classList.add("mode-" + mode);
  if (typeof fetch === "function") {
    window.__manifestP = fetch("data/manifest.json", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}));
  }
  try {
    const raw = sessionStorage.getItem("map-handoff");
    if (raw) {
      sessionStorage.removeItem("map-handoff");
      const h = JSON.parse(raw);
      if (h && typeof h.img === "string" && h.img.startsWith("data:image/") && Date.now() - (h.ts || 0) < 15000) {
        const img = document.createElement("img");
        img.id = "handoffShot";
        img.alt = "";
        img.src = h.img;
        document.addEventListener("DOMContentLoaded", () => {
          const m = document.getElementById("map");
          if (m && m.parentNode) m.parentNode.insertBefore(img, m.nextSibling);
        }, { once: true });
      }
    }
  } catch (e) {}
})();
