// Search tokenization, quick commands, and fallback substring/fuzzy ranking.
export const msTok = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/ё/g, "е").split(/[^\p{L}\p{N}]+/u).filter(Boolean);

export function searchCommands(toks, L, hooks) {
  if (toks.length !== 1) return [];
  const tk = toks[0];
  if (tk.length < 2) return [];
  const defs = [
    { id: "swipe", kw: ["swipe", "сравн", "было", "стало", "შედარ"], icon: "\uD83E\uDE9F", label: L.hookSwipe, run: hooks.toggleSwipe },
    { id: "people", kw: ["people", "люд", "персон", "памятн", "доск", "ხალხ", "პერსონ"], icon: "\uD83E\uDDD1", label: L.presetPeople, run: () => hooks.applyPreset("people") },
    { id: "lost", kw: ["lost", "утрач", "снес", "исчез", "დაკარგ"], icon: "\uD83D\uDC7B", label: L.presetLost, run: () => hooks.applyPreset("lost") },
    { id: "hist", kw: ["hist", "истор", "ისტორ"], icon: "\uD83D\uDDFA", label: L.presetHist, run: () => hooks.applyPreset("hist") },
    { id: "arch", kw: ["arch", "архит", "არქიტ"], icon: "\uD83C\uDFDB\uFE0F", label: L.presetArch, run: () => hooks.applyPreset("arch") },
    { id: "trans", kw: ["trans", "трансп", "метро", "ტრანსპ"], icon: "\u24C2", label: L.presetTrans, run: () => hooks.applyPreset("trans") },
    { id: "svet", kw: ["svetitskhoveli", "светицховели", "სვეტიცხოველი", "мцхета", "mtskheta"], icon: "\u26EA", label: "Svetitskhoveli", run: () => hooks.flyMon(44.72107, 41.84223, 18.5) },
    { id: "mtat", kw: ["mtatsminda", "мтацминда", "მთაწმინდა"], icon: "\uD83D\uDDFF", label: "Mtatsminda Pantheon", run: () => hooks.flyMon(44.7888, 41.6959, 17.5) },
  ];
  return defs.filter((d) => d.kw.some((k) => k.startsWith(tk) || tk === k)).map((d) => ({ kind: "cmd", id: d.id, icon: d.icon, label: d.label, run: d.run }));
}

export function runSearchQuery({ q, normQ, within1, MIN, MAX, miniSearch, searchIndex, cmds }) {
  const toks = normQ(q).split(" ").filter(Boolean);
  const rows = [];
  if (!toks.length) return rows;
  if (/^\d{3,4}$/.test(toks[0]) && toks.length === 1 && +toks[0] >= MIN && +toks[0] <= MAX) rows.push({ kind: "y", year: +toks[0] });
  for (const c of cmds(toks)) rows.push(c);
  if (miniSearch) {
    const hits = miniSearch.search(q, { combineWith: "AND", boost: { n: 3, ex: 1.5 }, prefix: true, fuzzy: (term) => (term.length >= 5 ? 0.2 : false) });
    for (const h of hits.slice(0, 40)) rows.push({ kind: "msx", doc: h });
    rows.more = hits.length > 40;
    return rows;
  }
  const scored = [];
  for (const it of searchIndex) {
    let s = 0;
    for (const tk of toks) {
      const k = it.key;
      if (!k.includes(tk)) { s = -1; break; }
      s += k.startsWith(tk) ? 3 : k.includes(" " + tk) ? 2 : 1;
    }
    if (s >= 0) scored.push({ it, s: s + (it.kind === "e" ? 0.5 : 0) });
  }
  if (!scored.length && toks.some((tk) => tk.length >= 5)) {
    for (const it of searchIndex) {
      const words = it.key.split(" ");
      let s = 0;
      for (const tk of toks) {
        if (it.key.includes(tk)) { s += 2; continue; }
        if (tk.length < 5 || !words.some((w) => within1(tk, w))) { s = -1; break; }
        s += 1;
      }
      if (s >= 0) scored.push({ it, s });
    }
  }
  scored.sort((a, b) => b.s - a.s);
  for (const x of scored.slice(0, 40)) rows.push(x.it);
  rows.more = scored.length > 40;
  return rows;
}
