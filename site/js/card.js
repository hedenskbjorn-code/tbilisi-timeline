// Unified map card (popup) builder and design-system helpers.
// Keeps .pop / h3 / .k / .actions / a.fb / .xlink-btn structure compatible with existing CSS and e2e tests.

export const CARD_WIDTH = "340px";
export const PICK_WIDTH = "300px";

export const CAT_COLOR = {
  reg: "#b4412c",
  c94: "#b8860b",
  mod: "#2b8a3e",
  sci: "#1971c2",
  edu: "#0c8599",
  mus: "#7048e8",
  rel: "#8d5524",
  lost: "#6c757d",
  place: "#d6336c",
  mp: "#5f3dc4",
  theme: "#e8590c",
  hq: "#495057",
  transport: "#1c7ed6",
};

const isEmpty = (v) => v === null || v === undefined || v === "" || v === "null";

export function createCard({ category, catColor, title, subtitle, meta } = {}) {
  const el = document.createElement("div");
  el.className = "pop card";

  if (category) {
    const cat = document.createElement("div");
    cat.className = "card-cat";
    const dot = document.createElement("span");
    dot.className = "card-dot";
    if (catColor) dot.style.setProperty("--cat-col", catColor);
    cat.appendChild(dot);
    const lbl = document.createElement("span");
    lbl.className = "k";
    lbl.textContent = category;
    cat.appendChild(lbl);
    el.appendChild(cat);
  }

  const h3 = document.createElement("h3");
  h3.textContent = title || "—";
  el.appendChild(h3);

  if (subtitle) {
    const sub = document.createElement("div");
    sub.className = "card-sub k small";
    sub.textContent = subtitle;
    el.appendChild(sub);
  }

  const metaEl = document.createElement("div");
  metaEl.className = "card-meta";
  el.appendChild(metaEl);

  const addRow = (k, v) => {
    if (isEmpty(v)) return null;
    const d = document.createElement("div");
    d.className = "card-row";
    const kk = document.createElement("span");
    kk.className = "k";
    kk.textContent = k + ": ";
    d.appendChild(kk);
    d.appendChild(document.createTextNode(String(v)));
    metaEl.appendChild(d);
    return d;
  };

  if (Array.isArray(meta)) {
    for (const pair of meta) {
      if (pair && pair.length >= 2) addRow(pair[0], pair[1]);
    }
  }

  const addBlock = (txt, cls = "card-body") => {
    const d = document.createElement("div");
    if (cls) d.className = cls;
    if (txt) d.textContent = txt;
    el.appendChild(d);
    return d;
  };

  // Adaptive chronology timeline: 1-3 items open by default, 4+ collapsible <details>
  const addPhases = (phases, lang, label) => {
    if (!Array.isArray(phases) || !phases.length) return null;
    const list = document.createElement("div");
    list.className = "card-ph-list";
    for (const ph of phases) {
      const item = document.createElement("div");
      item.className = "card-phase";
      if (ph.y) {
        const y = document.createElement("span");
        y.className = "card-ph-y";
        y.textContent = String(ph.y);
        item.appendChild(y);
      }
      const txt = ph[lang] || ph.ru || ph.en || ph.ka || "";
      item.appendChild(document.createTextNode(txt));
      if (ph.src) {
        const src = document.createElement("span");
        src.className = "card-ph-src";
        src.textContent = "(" + ph.src + ")";
        item.appendChild(src);
      }
      list.appendChild(item);
    }
    if (phases.length <= 3) {
      const box = document.createElement("div");
      box.className = "card-phases";
      if (label) {
        const t = document.createElement("div");
        t.className = "card-ph-title";
        t.textContent = label;
        box.appendChild(t);
      }
      box.appendChild(list);
      el.appendChild(box);
      return box;
    }
    const det = document.createElement("details");
    det.className = "card-phases";
    const sum = document.createElement("summary");
    sum.className = "card-ph-sum";
    sum.textContent = (label || "Chronology") + " (" + phases.length + ")";
    det.appendChild(sum);
    det.appendChild(list);
    el.appendChild(det);
    return det;
  };

  return { el, metaEl, addRow, addBlock, addPhases };
}

export function makePickItem(text, onClick) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "pick-item";
  btn.textContent = text;
  btn.addEventListener("click", onClick);
  return btn;
}
