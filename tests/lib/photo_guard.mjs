// The rules of the guard of the photographs of objects (data/curated/photo_guard.json). The same rules are in tools/photo_guard.py: change both together.
//  near-only  : the photograph was found only by the nearness of its geotag (flag "phn") and the pair (object, file) is not approved
//  blocklist  : the pair (object, file) was rejected by a person
//  deny-title : the title of the file carries a word of "deny_title_patterns" (graffiti, protest, bus ...) and the pair is not approved
export function compileGuard(guard) {
  return {
    approved: new Set((guard.approved || []).map((a) => a.id + "\u0000" + a.file)),
    blocked: new Set((guard.blocklist || []).map((a) => a.id + "\u0000" + a.file)),
    deny: (guard.deny_title_patterns || []).map((p) => new RegExp(p, "i")),
  };
}

export function guardViolations(items, guard) {
  const g = guard.approved instanceof Set ? guard : compileGuard(guard);
  const out = [];
  for (const it of items || []) {
    if (!it || !it.ph) continue;
    for (const file of String(it.ph).split("|").map((x) => x.trim()).filter(Boolean)) {
      const key = it.id + "\u0000" + file;
      if (g.blocked.has(key)) { out.push({ id: it.id, file, rule: "blocklist" }); continue; }
      if (g.approved.has(key)) continue;
      if (it.phn) { out.push({ id: it.id, file, rule: "near-only" }); continue; }
      const hit = g.deny.find((r) => r.test(file));
      if (hit) out.push({ id: it.id, file, rule: "deny-title", pattern: String(hit) });
    }
  }
  return out;
}
