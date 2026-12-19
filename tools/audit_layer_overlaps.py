"""Read-only cross-layer point audit. Run with --out DIR to save CSVs and coverage."""
import argparse
import csv
import itertools
import json
import math
import re
from collections import Counter, defaultdict
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / 'site/data'
TOURS = {'run', 'entrances', 'museum_tours', 'lost_tours', 'mtskheta_tour'}
PREFIX = dict(monuments='o', religious='rl', education='ed', museums='mu', science='sc')


def read(name):
    return json.loads((DATA / (name + '.json')).read_bytes())


def ru(v):
    if isinstance(v, dict):
        return v.get('ru') or v.get('en') or v.get('ka') or ''
    return str(v or '')


def points():
    refs = read('catalog')['by_ref']
    def point(layer, row, i, coords=None, part=''):
        lon, lat = coords[:2] if coords else (row.get('lon', row.get('lng')), row.get('lat'))
        key = str(row.get('id', row.get('n', i)))
        ref = PREFIX.get(layer, '') + ':' + key
        cat = refs.get(ref, '')
        rid = row.get('rid') or row.get('reg_id')
        if layer == 'museum_tours' and not rid:
            cat = refs.get('mu:'+key, '')
        if layer == 'city1894':
            rid = row.get('reg')
        if layer == 'monuments':
            rid = key
        if cat.startswith('cat:reg:'):
            if rid and str(rid) != cat[8:]:
                raise ValueError('Conflicting register IDs ' + ref)
            rid = cat[8:]
        name = ru(row.get('n') if layer in ('modernism','sculptures','plaques','places') else row.get('name_ru') or row.get('name') or row.get('ru'))
        return dict(layer=layer, key=part+key, name=name, lon=float(lon), lat=float(lat),
                    rid=str(rid or ''), catalog=cat, wd=row.get('wd') or '',
                    suppressed=bool(row.get('dup')) if layer == 'monuments' else False)
    for layer in ('monuments','city1894','settlements','lost','transport','districts'):
        for i, f in enumerate(read(layer)['features']):
            g = f['geometry']
            if g['type'] == 'Point':
                yield point(layer, f['properties'], i, g['coordinates'])
    for layer in ('modernism','religious','religious_osm','education','science','museums','sculptures','plaques','places'):
        data = read(layer)
        for i, row in enumerate(data if isinstance(data, list) else data['items']):
            yield point(layer, row, i)
    for i, (name, geo) in enumerate(read('street_geom').items()):
        if geo.get('type') == 'Point':
            yield point('street_geom', dict(id=name, name=name), i, geo['coordinates'])
    for i, ev in enumerate(read('history_events')['events']):
        if ev.get('place'):
            yield point('history_events', dict(ev['place'], id=ev['id']), i)
    for layer in sorted(TOURS - {'run'}):
        for part in read(layer)['parts']:
            if part.get('start'):
                yield point(layer, part['start'], 'start', part=str(part['id'])+'/')
            for i, row in enumerate(part['stops']):
                yield point(layer, row, i, part=str(part['id'])+'/')
    details = read('run_details')['sights']
    for row in read('run_trc2026')['sights']:
        n = row['n']
        yield point('run', dict(row, rid=details[str(n)].get('rid')), n)


def distance(a, b):
    x = math.radians(a['lon']-b['lon'])
    y, z = map(math.radians, (a['lat'], b['lat']))
    return 12742000 * math.asin(math.sqrt(math.sin((y-z)/2)**2 + math.cos(y)*math.cos(z)*math.sin(x/2)**2))


def compare(rows, radius):
    # Stable identifiers are checked even where feature centroids are far apart.
    buckets, keys = defaultdict(list), defaultdict(list)
    for j, b in enumerate(rows):
        x = math.floor(b['lon'] * 78000 / radius)
        y = math.floor(b['lat'] * 110000 / radius)
        candidates = set()
        for dx, dy in itertools.product(range(-1, 2), repeat=2):
            candidates.update(buckets[x+dx, y+dy])
        buckets[x, y].append(j)
        normalized = re.sub(r'[^\w]', '', b['name'].casefold())
        for tag, value in [('rid', b['rid']), ('wd', b['wd']), ('catalog', b['catalog']), ('name', normalized if len(normalized) >= 12 else '')]:
            if value:
                candidates.update(keys[tag, value])
                keys[tag, value].append(j)
        for i in sorted(candidates):
            a = rows[i]
            if a['layer'] == b['layer']:
                continue
            dist = distance(a, b)
            shared = next((k for k in ('rid','catalog','wd') if a[k] and a[k] == b[k]), '')
            same_name = len(normalized) >= 12 and normalized == re.sub(r'[^\w]', '', a['name'].casefold())
            if not shared and dist > radius and not same_name:
                continue
            layers = {a['layer'], b['layer']}
            if layers & TOURS:
                scope = 'route reference'
            elif 'city1894' in layers:
                scope = '1894 overlay'
            elif a['suppressed'] or b['suppressed']:
                scope = 'register already hidden'
            elif shared and layers == {'modernism', 'monuments'}:
                scope = 'conditional register filter'
            else:
                scope = 'map'
            yield dict(scope=scope, evidence=shared or ('name' if same_name else 'proximity'),
                       metres=round(dist, 2), layer_a=a['layer'], id_a=a['key'], name_a=a['name'],
                       layer_b=b['layer'], id_b=b['key'], name_b=b['name'], rid_a=a['rid'], rid_b=b['rid'])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--radius', type=float, default=50)
    args = parser.parse_args()
    if not 0 < args.radius <= 1000:
        parser.error('radius must be in (0,1000]')
    rows = list(points())
    pairs = list(compare(rows, args.radius))
    args.out.mkdir(exist_ok=True, parents=True)
    for filename, values in [('points',rows), ('pairs',pairs), ('modernism',[p for p in pairs if 'modernism' in (p['layer_a'],p['layer_b'])]),
                             ('map-linked',[p for p in pairs if p['scope']=='map' and p['evidence'] in ('rid','wd','catalog')]),
                             ('map-review',[p for p in pairs if p['scope']=='map' and p['evidence'] in ('name','proximity')])]:
        with (args.out / (filename+'.csv')).open('w', encoding='utf-8-sig', newline='') as f:
            writer = csv.DictWriter(f, fieldnames=list(rows[0] if filename=='points' else pairs[0]))
            writer.writeheader()
            writer.writerows(values)
    active = [p for p in pairs if p['scope'] in ('map','conditional register filter','1894 overlay') and p['evidence'] in ('rid','catalog','wd')]
    (args.out/'check.json').write_text(json.dumps(active,ensure_ascii=False), 'utf8')
    summary = dict(radius=args.radius, counts=Counter(r['layer'] for r in rows),
                   matches=Counter(p['scope']+' / '+p['evidence'] for p in pairs),
                   linked_map_layers=Counter(p['layer_a']+' / '+p['layer_b'] for p in pairs
                                             if p['scope']=='map' and p['evidence'] in ('rid','catalog','wd')))
    (args.out/'summary.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2), 'utf8')
    print(json.dumps(summary, ensure_ascii=False))


if __name__ == '__main__':
    main()
