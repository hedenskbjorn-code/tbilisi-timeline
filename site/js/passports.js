// Lazy register passport shard loader and card renderer.
export function ppTr(kind, raw, tab) {
  const dict = tab && tab[kind], out = [];
  if (!raw || !dict) return "";
  const toks = String(raw).split(kind === "c" ? /\s*,\s*/ : /\s*(?:>>|;)\s*/).filter(Boolean);
  for (let i = 0; i < toks.length; i++) {
    let hit = null, k = 0;
    for (let n = Math.min(3, toks.length - i); n >= 1 && !hit; n--) {
      const v = dict[toks.slice(i, i + n).join(", ")];
      if (v) { hit = v; k = n; }
    }
    if (hit) {
      if (!out.includes(hit)) out.push(hit);
      i += k - 1;
    }
  }
  return out.join(", ");
}

export function createPassports({ getJSON, infoLine, ensureCatalog, getLang, t }) {
  let monDesc = null, monDescP = null;
  let ppTerms = null, ppTermsP = null;
  const passportCache = new Map();

  const loadMonDesc = () => monDesc ? Promise.resolve(monDesc) : (monDescP || (monDescP = getJSON("data/monuments_desc.json").then((d) => (monDesc = d || {})).catch(() => { monDescP = null; return {}; })));
  const loadPpTerms = () => ppTerms ? Promise.resolve(ppTerms) : (ppTermsP || (ppTermsP = getJSON("data/passport_terms.json", 1).then((d) => (ppTerms = d || {})).catch(() => { ppTermsP = null; return {}; })));

  const loadPassport = (id) => {
    const b = Number(id) % 16;
    if (!Number.isFinite(b) || b < 0) return Promise.resolve(null);
    let pr = passportCache.get(b);
    if (!pr) {
      pr = getJSON("data/passports/" + b + ".json", 1).catch(() => { passportCache.delete(b); return {}; });
      passportCache.set(b, pr);
    }
    return pr.then((d) => (d && d[String(id)]) || null);
  };

  function appendPassport(body, id) {
    const L = t(), lang = getLang();
    const ppBox = document.createElement("div");
    body.appendChild(ppBox);
    loadPassport(id).then(async (pp) => {
      if (!pp || !ppBox.isConnected) return;
      const tab = lang === "ka" ? null : (await loadPpTerms())[lang === "ru" ? "r" : "e"];
      if (!ppBox.isConnected) return;
      const tr = (k) => (lang === "ka" ? pp[k] : ppTr(k, pp[k], tab));
      infoLine(ppBox, L.regPassport, "chg-h");
      ppBox.className = "register-passport";
      ppBox.dataset.rid = id;
      const record = document.createElement("a");
      record.href = "https://memkvidreoba.gov.ge/immovable-monument/" + id;
      record.target = "_blank";
      record.rel = "noopener";
      record.textContent = " №" + id;
      ppBox.firstElementChild.appendChild(record);
      const meta = [];
      if (tr("f")) meta.push(L.ppFn + ": " + (lang === "ka" ? pp.f.replace(/;+$/, "").replace(/;/g, ", ") : tr("f")));
      if (tr("c")) meta.push(L.ppCls + ": " + tr("c"));
      if (tr("p")) meta.push(L.ppPer + ": " + tr("p"));
      if (meta.length) infoLine(ppBox, meta.join(" · "), "small");
      const ppTxt = (lang === "ka" ? pp.d : (lang === "ru" ? pp.r : pp.e)) || pp.d;
      if (ppTxt) infoLine(ppBox, ppTxt, "small pp-body");
      const techTxt = (lang === "ka" ? pp.td : (lang === "ru" ? pp.tr : pp.te)) || pp.td;
      if (techTxt && techTxt !== ppTxt) {
        const det = document.createElement("details");
        det.className = "small";
        const sum = document.createElement("summary");
        const kb = techTxt.length >= 1000 ? " (" + (techTxt.length / 1000).toFixed(1).replace(/\.0$/, "") + "k)" : "";
        sum.textContent = (L.origPassport || "Full register passport (history & architecture)") + kb;
        det.appendChild(sum);
        const tp = document.createElement("div");
        tp.className = "pp-body";
        tp.textContent = techTxt;
        det.appendChild(tp);
        ppBox.appendChild(det);
      }
    });
  }

  function relatedPassport(el, ref, rid) {
    const box = document.createElement("div");
    el.appendChild(box);
    if (rid) return appendPassport(box, rid);
    ensureCatalog().then((cat) => {
      const match = /^cat:reg:([0-9]+)$/.exec(cat?.by_ref?.[ref]);
      if (match && box.isConnected) appendPassport(box, Number(match[1]));
    });
  }

  return { loadMonDesc, getMonDesc: () => monDesc, loadPpTerms, loadPassport, appendPassport, relatedPassport };
}
