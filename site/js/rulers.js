// Pure helpers for resolving active state/rulers for a year and ranking key events during a rule.
export function activePowerForYear(rulersData, year, CITY_GROUPS, RGROUP_ORDER, CITY_ORDER) {
  if (!rulersData) return null;
  const within = (it) => it.from < year + 1 && it.to > year;
  const mid = (s) => s.from <= year + 0.5 && s.to > year + 0.5;
  const st = rulersData.states.find((s) => mid(s) && !s.lane)
    || rulersData.states.find(mid)
    || rulersData.states.find((s) => within(s) && !s.lane)
    || rulersData.states.find(within);
  const ov = rulersData.states.filter((s) => within(s) && s.lane);
  const nat = rulersData.rulers.filter((r) => within(r) && !CITY_GROUPS.has(r.grp))
    .sort((a, b) => RGROUP_ORDER.indexOf(a.grp) - RGROUP_ORDER.indexOf(b.grp))
    .filter((r, i, a) => a.findIndex((x) => x.name.en === r.name.en) === i)
    .slice(0, 2);
  const city = rulersData.rulers.filter((r) => within(r) && CITY_GROUPS.has(r.grp))
    .sort((a, b) => (CITY_ORDER.indexOf(a.grp) - CITY_ORDER.indexOf(b.grp)) || (b.from - a.from))
    .filter((r, i, a) => a.findIndex((x) => x.name.en === r.name.en) === i)
    .slice(0, 2);
  return { st, ov, nat, city };
}

export function rankRulerEvents(histEvents, it, lang, rText) {
  if (!histEvents || !histEvents.length || !Number.isFinite(it.from) || !Number.isFinite(it.to)) return [];
  const y0 = Math.floor(it.from), y1 = Math.ceil(it.to);
  const nmTokens = [rText(it.name), it.name && it.name.ka, it.name && it.name.ru]
    .filter(Boolean).join(" ").split(/[\s,()]+/)
    .filter((w) => w.length >= 5 && !/^(царь|князь|король|император|граф|генерал|მეფე|თავადი)$/i.test(w))
    .map((w) => w.slice(0, 5).toLowerCase());
  const inSpan = histEvents.filter((ev) => ev.year >= y0 && ev.year <= y1);
  const ranked = inSpan.map((ev) => {
    const txt = ((ev[lang] || ev.en || "") + " " + (ev.ka || "") + " " + (ev.ru || "")).toLowerCase();
    const hits = nmTokens.filter((t0) => txt.includes(t0)).length;
    return { ev, hits };
  }).sort((a, b) => b.hits - a.hits || a.ev.year - b.ev.year);
  return (ranked.some((x) => x.hits > 0) ? ranked.filter((x) => x.hits > 0) : ranked).slice(0, 6).map((x) => x.ev);
}
