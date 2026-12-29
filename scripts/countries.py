"""
Makes src/model/countries.json: the middle and the extent of every country, its capital and a few
big cities (src/model/countries.ts). Only needed again when it should know other towns.

Data: Natural Earth 1:10m (public domain). Unpack ne_10m_admin_0_countries, ne_10m_admin_0_map_subunits
and ne_10m_populated_places from https://naciscdn.org/naturalearth/10m/cultural/<name>.zip into one folder:

  pip install pyshp
  python3 scripts/countries.py <folder>
"""

import json
import os
import re
import sys
import unicodedata

import shapefile

FOLDER = sys.argv[1]
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, 'src/model/countries.json')

with open(os.path.join(ROOT, 'src/model/addressFormatData.ts'), encoding='utf-8') as f:
    CODES = re.search(r"COUNTRY_CODES = '([^']+)'", f.read()).group(1).split()

# besides the capital: at most this many towns with at least this many people (with their surroundings)
MANY = {'DE': (60, 130_000), 'AT': (6, 100_000), 'CH': (7, 90_000), 'US': (14, 2_000_000)}
OTHERS = (3, 300_000)
# what people write in the country itself
LOCAL = {
    'ES': 'ES MX AR CO CL PE VE EC BO PY UY CR PA CU DO GT HN NI SV PR',
    'FR': 'FR BE CH LU MC CA DZ MA TN SN CI CM MG HT',
    'IT': 'IT CH SM VA', 'PT': 'PT BR AO MZ CV', 'NL': 'NL BE SR', 'PL': 'PL', 'SV': 'SE FI', 'TR': 'TR CY',
    'HU': 'HU', 'ID': 'ID', 'VI': 'VN', 'EL': 'GR CY', 'RU': 'RU BY KZ KG', 'UK': 'UA', 'JA': 'JP', 'KO': 'KR KP',
    'ZH': 'CN SG', 'ZHT': 'TW HK MO', 'HE': 'IL', 'FA': 'IR AF', 'HI': 'IN', 'BN': 'BD', 'UR': 'PK',
    'AR': 'EG SA AE QA KW BH OM YE IQ SY JO LB PS LY TN DZ MA SD MR',
}
# other names people write
MORE = {
    ('DE', 'Frankfurt am Main'): ['Frankfurt', 'Frankfurt a. M.', 'Frankfurt/Main'], ('RO', 'Bukarest'): ['București'], ('RS', 'Belgrad'): ['Beograd'],
    ('UA', 'Kiew'): ['Kyjiw'], ('DK', 'Kopenhagen'): ['København'], ('CZ', 'Prag'): ['Praha'], ('KZ', 'Astana'): ['Nur-Sultan'], ('US', 'Washington'): ['Washington, D.C.', 'Washington DC'],
}
# what Natural Earth calls differently
RENAMED = {('DE', 'Frankfurt'): 'Frankfurt am Main', ('KZ', 'Nur-Sultan'): 'Astana'}
# what it does not have: German towns with more than 200,000 people, and capitals
ADDED = {
    'DE': [
        [7.22, 51.48, 'Bochum'], [7.1, 51.52, 'Gelsenkirchen'], [6.44, 51.19, 'Mönchengladbach'], [6.08, 50.78, 'Aachen'], [6.56, 51.33, 'Krefeld'],
        [11.97, 51.48, 'Halle (Saale)', 'Halle', 'Halle/Saale'], [8.27, 50.0, 'Mainz'], [6.85, 51.47, 'Oberhausen'], [7.47, 51.36, 'Hagen'],
    ],
    'BI': [[29.92, -3.43, 'Gitega']],
    'XK': [[21.16, 42.66, 'Pristina', 'Prishtina']],
}


def shapes(name):
    path = next(os.path.join(d, f) for d, _, files in os.walk(FOLDER) for f in files if f == name + '.shp')
    return shapefile.Reader(path, encoding='utf-8')


def plain(s):
    s = unicodedata.normalize('NFD', s.lower())
    return ''.join(c for c in s if not unicodedata.combining(c)).replace('ß', 'ss')


def rings(shape):
    ends = [*shape.parts, len(shape.points)]
    return [shape.points[a:b] for a, b in zip(ends, ends[1:])]


def area(r):
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(r, r[1:]))) / 2


def inside(x, y, r):
    odd = False
    for (xa, ya), (xb, yb) in zip(r, r[1:]):
        if (ya > y) != (yb > y) and x < (xb - xa) * (y - ya) / (yb - ya) + xa:
            odd = not odd
    return odd


def country(rec, shape):
    """Its middle, and the box around the part that lies there (without what is overseas)."""
    x, y = rec['LABEL_X'], rec['LABEL_Y']
    all_rings = rings(shape)
    r = next((r for r in sorted(all_rings, key=area, reverse=True) if inside(x, y, r)), max(all_rings, key=area))
    xs, ys = [p[0] for p in r], [p[1] for p in r]
    return [round(n, 2) for n in (x, y)] + [round(n, 1) for n in (min(xs), min(ys), max(xs), max(ys))]


out = {}
for layer in ('ne_10m_admin_0_countries', 'ne_10m_admin_0_map_subunits'):
    for sr in shapes(layer).iterShapeRecords():
        rec = sr.record.as_dict()
        rec = {k.upper(): v for k, v in rec.items()}
        code = rec['ISO_A2_EH'] if rec['ISO_A2_EH'] in CODES else rec['ISO_A2']
        # of a country in the finer layer only what the coarser one does not have (French Guiana ...)
        if code in CODES and code not in out:
            out[code] = {'at': country(rec, sr.shape), 'towns': []}

towns = {}
for rec in shapes('ne_10m_populated_places').iterRecords():
    r = rec.as_dict()
    towns.setdefault(r['ISO_A2'], []).append(r)

for code, c in out.items():
    here = sorted(towns.get(code, []), key=lambda r: -r['POP_MAX'])
    first = [r for r in here if r['ADM0CAP'] or r['FEATURECLA'] in ('Admin-0 capital', 'Admin-0 capital alt', 'Admin-0 region capital') or (code == 'DE' and r['FEATURECLA'] == 'Admin-1 capital')]
    many, least = MANY.get(code, OTHERS)
    big = [r for r in here if r not in first and r['POP_MAX'] >= least][:many]
    for r in first + big:
        de, en = r['NAME_DE'] or r['NAME'], r['NAME_EN'] or r['NAME']
        if (code, de) in RENAMED:
            de = en = RENAMED[code, de]
        # "New York City" is only called so to tell it from the state
        de, en = (r['NAME'] if n == r['NAME'] + ' City' else n for n in (de, en))
        names = [de]
        local = [r['NAME_' + l] for l, codes in LOCAL.items() if code in codes.split()]
        for n in [en, r['NAME'], *local, *MORE.get((code, de), []), *(re.sub(r'\s*(\(.*\)| im Breisgau)$', '', n) for n in (de, en))]:
            n = re.sub(r'\s+', ' ', n)
            if n and plain(n) not in map(plain, names):
                names.append(n)
        c['towns'].append([round(r['LONGITUDE'], 2), round(r['LATITUDE'], 2), *names])
    c['towns'] += [t for t in ADDED.get(code, []) if not any(t[2] in x for x in c['towns'])]

print('without a middle:', ' '.join(c for c in CODES if c not in out), file=sys.stderr)
print('without a town:', ' '.join(c for c in out if not out[c]['towns']), file=sys.stderr)
print(len(out), 'countries,', sum(len(c['towns']) for c in out.values()), 'towns', file=sys.stderr)
with open(OUT, 'w', encoding='utf-8') as f:
    lines = [f'"{code}":' + json.dumps([out[code]['at'], out[code]['towns']], ensure_ascii=False, separators=(',', ':')) for code in sorted(out)]
    f.write('{\n' + ',\n'.join(lines) + '\n}\n')
