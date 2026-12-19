// Verify the strongest links from audit_layer_overlaps.py on the local map.
import { startServer, launch, openPage, waitReady } from '../tests/e2e/helpers.mjs';
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error("Pass the directory containing check.json");
const data = f => JSON.parse(fs.readFileSync(new URL("../site/data/" + f + ".json", import.meta.url)));
const pairs = JSON.parse(fs.readFileSync(path.join(dir, "check.json")));
const layer = {modernism:"mod-pt", education:"edu-pt", science:"sci-pt", museums:"mus-pt", monuments:"mon", city1894:"c94-pt"};
const coords = {};
for (const key in layer) {
  const a = data(key);
  coords[key] = new Map((a.items || a.features || a).map(v => [String(v.properties?.id ?? v.id), v.geometry?.coordinates || [v.lon,v.lat]]));
}

const server = await startServer();
const browser = await launch();
const results = [];
try {
  for (const year of [2026, 1894]) {
    const page = await openPage(browser, server.url + "/?e2e=1&base=off&nostats=1&lang=ru#" + year);
    await waitReady(page);
    await page.evaluate(() => {
      for (const id of ["showPublic","showResid","showDef","showOtherB","showSci","showMus","showEdu","showMod","show94"]) {
        const box = document.getElementById(id);
        if (!box.checked) box.click();
      }
    });
    await page.waitForFunction(() => TT_E2E.map.getLayer("mod-pt") && TT_E2E.map.getLayer("c94-pt"));
    for (const pair of pairs) {
      if ((pair.scope === "1894 overlay") !== (year === 1894)) continue;
      const a = coords[pair.layer_a].get(pair.id_a), b = coords[pair.layer_b].get(pair.id_b);
      const hits = await page.evaluate(async ({a,b,la,lb,ia,ib}) => {
        const m = TT_E2E.map;
        m.jumpTo({center:[(a[0]+b[0])/2,(a[1]+b[1])/2],zoom:16});
        await new Promise(resolve => m.once("idle",resolve));
        function seen(ll,layer,id) {
          const p=m.project(ll);
          if (p.x < 0 || p.x >= m.getContainer().clientWidth || p.y < 0 || p.y >= m.getContainer().clientHeight) return null;
          const layers = layer==="mon" ? ["mon","mon-ico"] : [layer];
          return m.queryRenderedFeatures([[p.x-12,p.y-12],[p.x+12,p.y+12]],{layers}).some(f => String(f.properties.id) === id);
        }
        return [seen(a,la,ia),seen(b,lb,ib)];
      }, {a,b,la:layer[pair.layer_a],lb:layer[pair.layer_b],ia:pair.id_a,ib:pair.id_b});
      results.push({...pair,year,hits});
    }
    if (page.errors.some(e => e.startsWith("pageerror"))) throw Error(page.errors.join("\n"));
    await page.ctx.close();
  }
} finally {
  await browser.close();
  server.srv.close();
}
fs.writeFileSync(path.join(dir,"rendered.json"),JSON.stringify(results,null,2));
for (const key of new Set(results.map(p=>p.scope))) {
  const group=results.filter(p=>p.scope===key);
  console.log(key,group.length,"both",group.filter(p=>p.hits.every(Boolean)).length,"offscreen",group.filter(p=>p.hits.includes(null)).length);
}

// Check connected groups as well as pairs. In a triple, two losing markers
// can both be absent, but exactly one marker in the group must survive.
const groups = new Set(), byKey = new Map();
for (const p of results) {
  const keys = ["a","b"].map(side => [p.year,p["layer_"+side],p["id_"+side]].join(":"));
  const group = new Map();
  for (const key of keys) {
    const old = byKey.get(key);
    if (!old) continue;
    groups.delete(old);
    for (const [k,v] of old) group.set(k,v);
  }
  keys.forEach((key,i) => {
    if (group.has(key) && group.get(key) !== p.hits[i]) throw Error("Unstable marker " + key);
    group.set(key,p.hits[i]);
  });
  for (const key of group.keys()) byKey.set(key,group);
  groups.add(group);
}
const bad = [...groups].filter(g => [...g.values()].filter(Boolean).length !== 1 || [...g.values()].includes(null));
console.log("groups", groups.size, "invalid", bad.length);
if (bad.length || !groups.size) throw Error(JSON.stringify(bad.map(g=>Object.fromEntries(g))));
