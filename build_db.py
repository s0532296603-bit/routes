#!/usr/bin/env python3
"""Builds the nationwide address DB and coverage report.
Usage: build_db.py israel.osm.pbf OUTDIR   |   build_db.py --fixture raw.json OUTDIR"""
import sys, os, re, csv, json, gzip, math, time, html, urllib.request, urllib.parse, collections

STREETS_RESOURCE = os.environ.get("STREETS_RESOURCE", "bf185c7f-1a4e-4662-88c5-fa118a244bda")

# Government files with house coordinates: (locality, data.gov.il resource)
GOV_ADDRESSES = [("באר שבע", "66755b06-bf71-4e4e-989b-e6ee98cffb68")]

# OpenStreetMap house numbers reported as wrong in the field. The street itself stays.
EXCLUDE = {("אפרת", "הזורעים")}

def loose(key):
    """Street key without type word and leading ה. Keep identical to app.js."""
    k = re.sub(r"^(שדרות|שד|דרך|סמטת|סמטה|סמ|שביל) ", "", key)
    return k[1:] if len(k) > 3 and k.startswith("ה") else k

def norm(s):
    s = re.sub(r"[\"'`׳״.]", "", s or "")
    s = re.sub(r"[-־–,()]", " ", s)
    s = re.sub(r"^(רחוב|רח) ", "", " ".join(s.split()))
    return s.replace("יי", "י").replace("וו", "ו").lower()

# ---------- reading ----------
def read_pbf(path):
    import osmium
    raw = {"places": [], "boundaries": [], "streets": [], "addresses": []}
    he = lambda t: t.get("name:he") or t.get("name")
    def address(t, lat, lon):
        num = t.get("addr:housenumber")
        street = t.get("addr:street") or ""
        city = t.get("addr:city") or t.get("addr:place") or ""
        if num: raw["addresses"].append([street, num, lat, lon, city])
    class H(osmium.SimpleHandler):
        def node(self, n):
            t = n.tags
            if t.get("place") in ("city","town","village","hamlet","suburb","neighbourhood","quarter") and he(t):
                raw["places"].append([he(t), n.location.lat, n.location.lon, t.get("place")])
            if "addr:housenumber" in t: address(t, n.location.lat, n.location.lon)
        def way(self, w):
            t = w.tags
            named_road = "highway" in t and he(t)
            if not (named_road or "addr:housenumber" in t): return
            pts = [(x.location.lat, x.location.lon) for x in w.nodes if x.location.valid()]
            if not pts: return
            if named_road: raw["streets"].append([he(t), *pts[len(pts)//2]])
            if "addr:housenumber" in t:
                address(t, sum(p[0] for p in pts)/len(pts), sum(p[1] for p in pts)/len(pts))
        def area(self, a):
            t = a.tags
            is_city = t.get("boundary") == "administrative" and t.get("admin_level") == "8" and he(t)
            rel_addr = not a.from_way() and "addr:housenumber" in t
            if not (is_city or rel_addr): return
            rings = [[(x.lat, x.lon) for x in r] for r in a.outer_rings()]
            if not rings: return
            if is_city:
                holes = [[(x.lat, x.lon) for x in r] for o in a.outer_rings() for r in a.inner_rings(o)]
                raw["boundaries"].append([he(t), rings + holes])
            if rel_addr:
                p = rings[0]; address(t, sum(x[0] for x in p)/len(p), sum(x[1] for x in p)/len(p))
    H().apply_file(path, locations=True)
    return raw

def fetch(resource):
    offset = 0
    while True:
        q = urllib.parse.urlencode({"resource_id": resource, "limit": 32000, "offset": offset})
        req = urllib.request.Request("https://data.gov.il/api/3/action/datastore_search?" + q,
                                     headers={"User-Agent": "datagov-external-client"})
        rows = json.load(urllib.request.urlopen(req, timeout=120))["result"]["records"]
        if not rows: return
        yield from rows
        offset += len(rows)

def read_gov():
    """[[locality, street, number, lat, lon]]"""
    out = []
    for city, resource in GOV_ADDRESSES:
        for r in fetch(resource):
            try: lat, lon = float(r["lat"]), float(r["lon"])
            except (TypeError, ValueError): continue
            num = str(r.get("HouseNuber") or "").strip() + str(r.get("letter") or "").strip()
            street = str(r.get("streetName") or "").strip()
            if street and num and 29 < lat < 34 and 34 < lon < 36: out.append([city, street, num, lat, lon])
    return out

def itm_to_wgs84(x, y):
    """Israeli TM grid (EPSG:2039) to WGS84 lat, lon."""
    a, f = 6378137.0, 1/298.257222101
    e2 = f*(2-f); ep2 = e2/(1-e2); k0 = 1.0000067
    lat0, lon0 = math.radians(31.73439361111111), math.radians(35.20451694444445)
    def arc(p):
        return a*((1-e2/4-3*e2**2/64-5*e2**3/256)*p - (3*e2/8+3*e2**2/32+45*e2**3/1024)*math.sin(2*p)
                  + (15*e2**2/256+45*e2**3/1024)*math.sin(4*p) - (35*e2**3/3072)*math.sin(6*p))
    mu = (arc(lat0) + (y-626907.39)/k0) / (a*(1-e2/4-3*e2**2/64-5*e2**3/256))
    e1 = (1-math.sqrt(1-e2))/(1+math.sqrt(1-e2))
    p1 = mu + (3*e1/2-27*e1**3/32)*math.sin(2*mu) + (21*e1**2/16-55*e1**4/32)*math.sin(4*mu) + (151*e1**3/96)*math.sin(6*mu)
    c, t = ep2*math.cos(p1)**2, math.tan(p1)**2
    n = a/math.sqrt(1-e2*math.sin(p1)**2); r = a*(1-e2)/(1-e2*math.sin(p1)**2)**1.5
    d = (x-219529.584)/(n*k0)
    lat = p1 - (n*math.tan(p1)/r)*(d**2/2 - (5+3*t+10*c-4*c**2-9*ep2)*d**4/24 + (61+90*t+298*c+45*t**2-252*ep2-3*c**2)*d**6/720)
    lon = lon0 + (d - (1+2*t+c)*d**3/6 + (5-2*c+28*t-3*c**2+8*ep2+24*t**2)*d**5/120)/math.cos(p1)
    # datum shift to WGS84 (position vector)
    n = a/math.sqrt(1-e2*math.sin(lat)**2)
    X, Y, Z = n*math.cos(lat)*math.cos(lon), n*math.cos(lat)*math.sin(lon), n*(1-e2)*math.sin(lat)
    rx, ry, rz = (math.radians(v/3600) for v in (-0.33009, -1.85269, 1.66969)); s = 1 + 5.4248e-6
    X, Y, Z = (-24.0024 + s*(X - rz*Y + ry*Z), -17.1032 + s*(rz*X + Y - rx*Z), -17.8444 + s*(-ry*X + rx*Y + Z))
    a, f = 6378137.0, 1/298.257223563; e2 = f*(2-f); h = math.hypot(X, Y)
    lat = math.atan2(Z, h*(1-e2))
    for _ in range(5): lat = math.atan2(Z + e2*a/math.sqrt(1-e2*math.sin(lat)**2)*math.sin(lat), h)
    return math.degrees(lat), math.degrees(math.atan2(Y, X))

def meters(p, q):
    return math.hypot((p[0]-q[0])*111000, (p[1]-q[1])*94500)

def words(name):
    """Word set that ignores order, leading ה and the letters אוי (spelling variants)."""
    return frozenset(re.sub("[אוי]", "", w) or w for w in
                     (w[1:] if len(w) > 2 and w.startswith("ה") else w for w in norm(name).split()))

def repair_rows(rows):
    """Some list rows carry the street name inside the number ("שלמה בובר 34"). Returns
    (clean rows, repaired rows, number of rows dropped because the two names disagree)."""
    clean, broken, streets = [], [], {}
    for r in rows:
        if re.fullmatch(r"\d+\s?[א-ת]?", r[2]):
            clean.append(r); streets.setdefault((r[0], words(r[1])), r[1])
        else: broken.append(r)
    fixed, dropped = [], 0
    for city, col, num, x, y in broken:
        m = re.fullmatch(r"(.*?[א-ת].*?|ה)\s+(\d+\s?[א-ת]?)", num)
        name = None
        if m:
            text, num = m.group(1), m.group(2).replace(" ", "")
            a, b = words(text), words(col)
            if text in ("דרך", "שדרות", "שד", "סמטת", "שביל"): name = text + " " + col
            elif text == "ה" or a <= b or norm(col).startswith(norm(text)): name = col
            elif b < a: name = streets.get((city, a), col)
            else: name = streets.get((city, a | b))
        if name: fixed.append([city, name, num, x, y])
        else: dropped += 1
    return clean, fixed, dropped

def read_list(path):
    """Third-party list (odata.org.il, CC BY, 2024). Conflicting or far-off points are dropped, never guessed."""
    with gzip.open(path, "rt", encoding="utf-8", newline="") as fh:
        clean, fixed, dropped = repair_rows(csv.reader(fh))
    groups = collections.defaultdict(list)
    for city, street, num, x, y in clean:
        groups[city, street, num].append(itm_to_wgs84(float(x), float(y)))
    repaired = collections.defaultdict(list)   # only fills numbers the clean rows do not have
    for city, street, num, x, y in fixed:
        if (city, street, num) not in groups:
            repaired[city, street, num].append(itm_to_wgs84(float(x), float(y)))
    groups.update(repaired)
    by_city = collections.defaultdict(list)
    for k, pts in groups.items(): by_city[k[0]].append(pts[0])
    mid = {c: (sorted(p[0] for p in v)[len(v)//2], sorted(p[1] for p in v)[len(v)//2]) for c, v in by_city.items()}
    out, bad = [], collections.Counter(list_repaired=len(repaired), list_unrepairable=dropped)
    for (city, street, num), pts in groups.items():
        if any(meters(pts[0], p) > 200 for p in pts): bad["list_conflicting"] += 1
        elif meters(pts[0], mid[city]) > 15000: bad["list_far_from_city"] += 1
        else: out.append([city, street, num, *pts[0]])
    return out, bad

def read_official():
    """({locality: [official streets]}, {locality: [[synonym, official street]]}) from data.gov.il"""
    rows = [{k: str(v).strip() for k, v in r.items()} for r in fetch(STREETS_RESOURCE)]
    names = {(r["city_code"], r["official_code"]): r["street_name"] for r in rows if r["street_name_status"] == "official"}
    streets, synonyms = collections.defaultdict(list), collections.defaultdict(list)
    for r in rows:
        if r["street_name_status"] == "official": streets[r["city_name"]].append(r["street_name"])
        elif (r["city_code"], r["official_code"]) in names:
            synonyms[r["city_name"]].append([r["street_name"], names[r["city_code"], r["official_code"]]])
    return dict(streets), dict(synonyms)

# ---------- locality assignment ----------
def in_rings(lat, lon, rings):
    inside = False  # even-odd rule, so holes are excluded
    for r in rings:
        for (a, b), (c, d) in zip(r, r[1:] + r[:1]):
            if (a > lat) != (c > lat) and lon < (d-b)*(lat-a)/(c-a) + b:
                inside = not inside
    return inside

class Locator:
    STEP = 0.05
    def __init__(self, raw):
        self.grid = collections.defaultdict(list)
        for name, rings in raw["boundaries"]:
            la = [p[0] for r in rings for p in r]; lo = [p[1] for r in rings for p in r]
            box = (min(la), min(lo), max(la), max(lo))
            size = (box[2]-box[0])*(box[3]-box[1])
            for i in range(int(box[0]/self.STEP), int(box[2]/self.STEP)+1):
                for j in range(int(box[1]/self.STEP), int(box[3]/self.STEP)+1):
                    self.grid[i, j].append((size, name, box, rings))
        self.points = collections.defaultdict(list)
        for name, lat, lon, kind in raw["places"]:
            if kind in ("city","town","village","hamlet"):
                self.points[int(lat/self.STEP), int(lon/self.STEP)].append((name, lat, lon))
    def find(self, lat, lon):
        """(locality, exact): exact=False means nearest place point, not a boundary."""
        i, j = int(lat/self.STEP), int(lon/self.STEP)
        for _, name, b, rings in sorted(self.grid.get((i, j), []), key=lambda x: x[0]):
            if b[0] <= lat <= b[2] and b[1] <= lon <= b[3] and in_rings(lat, lon, rings):
                return name, True
        best = None
        for di in (-1,0,1):
            for dj in (-1,0,1):
                for name, a, o in self.points.get((i+di, j+dj), []):
                    d = math.hypot((a-lat)*111, (o-lon)*94)
                    if d <= 2 and (not best or d < best[0]): best = (d, name)
        return (best[1], False) if best else (None, False)

# ---------- quality pass ----------
# House value: [lat, lon] verified source, [lat, lon, 1] 2024 list, [lat, lon, 2] suspect
SUSPECT = 2
def suspect(pt): return pt[:2] + [SUSPECT]

def signature(key): return " ".join(sorted(loose(key).split()))

# The same locality under an old or partial name
CITY_ALIASES = {"נצרת עילית": "נוף הגליל", "יקנעם עילית": "יוקנעם עילית", "בנימינה": "בנימינה-גבעת עדה", "עופרים": "בית אריה",
                "שהם": "שוהם", "כוכב יאיר": "כוכב יאיר-צור יגאל", "עפרה": "עופרה",
                "אדם": "גבע בנימין", "מכמש": "מעלה מכמש", "Modiin Ilit": "מודיעין עילית"}

def fix_name(name):
    """Some official locality names arrive with reversed parentheses."""
    name = re.sub(r"\)([^()]*)\(", r"(\1)", name)
    name = CITY_ALIASES.get(name, name)
    return {"מושב מרחביה": "מרחביה (מושב)", "קיבוץ מרחביה": "מרחביה (קיבוץ)"}.get(name, name)

def merge_variants(c, official_keys, stats):
    """Merge spellings of one street only when their shared house numbers agree."""
    groups = collections.defaultdict(list)
    for k in c["streets"]: groups[signature(k)].append(k)
    for keys in groups.values():
        if len(keys) < 2: continue
        keys.sort(key=lambda k: (k not in official_keys, -len(c["houses"].get(k, {})), k))
        main = keys[0]
        for other in keys[1:]:
            a, b = c["houses"].get(main, {}), c["houses"].get(other, {})
            shared = [h for h in a if h in b]
            far = [h for h in shared if meters(a[h], b[h]) > 200]
            for h in far:
                a[h], b[h] = suspect(a[h]), suspect(b[h]); stats["variant_conflicts"] += 1
            if other in official_keys or far or not shared: continue
            if any(meters(a[h], b[h]) > 100 for h in shared): continue
            for h, pt in b.items(): a.setdefault(h, pt)
            c["houses"].pop(other, None); c["streets"].pop(other)
            c["alias"][other] = main
            for alias, target in list(c["alias"].items()):
                if target == other: c["alias"][alias] = main
            stats["variants_merged"] += 1

def flag_outliers(c, stats):
    for key, houses in c["houses"].items():
        if not key: continue
        nums = [(int(m.group()), h) for h in houses if (m := re.match(r"\d+", h))]
        bad = []
        for n, h in nums:
            near = [houses[x] for v, x in nums if v != n and abs(v - n) <= 6]
            if len(near) < 3: continue
            mid = [sorted(q[i] for q in near)[len(near)//2] for i in (0, 1)]
            if meters(houses[h], mid) > 500: bad.append(h)
        for h in bad:   # flagged after the scan, so the result does not depend on order
            houses[h] = suspect(houses[h]); stats["outliers"] += 1

def set_street_points(c):
    """A street with known houses is represented by its most central verified house."""
    for key, houses in c["houses"].items():
        pts = [p for p in houses.values() if len(p) < 3 or p[2] != SUSPECT]
        if not key or not pts: continue
        mid = [sorted(p[i] for p in pts)[len(pts)//2] for i in (0, 1)]
        c["streets"][key]["pt"] = min(pts, key=lambda p: meters(p, mid))[:2]

# ---------- build ----------
def build(raw, official, out, gov=(), extra=(), synonyms=None):
    loc = Locator(raw)
    cities = {}
    def city(name):
        name = fix_name(name)
        k = norm(name)
        if k not in cities:
            cities[k] = {"name": name, "official": False, "streets": {}, "alias": {}, "loose": {}, "hoods": [], "houses": {}, "center": None}
        return cities[k]
    def skey(c, name):
        """Existing street for this name: exact, official synonym, or the single loose match."""
        k = norm(name)
        if k in c["streets"]: return k
        if k in c["alias"]: return c["alias"][k]
        same = c["loose"].get(loose(k), ())
        return next(iter(same)) if len(same) == 1 else k
    def street(c, name):
        k = skey(c, name)
        if k not in c["streets"]:
            c["streets"][k] = {"name": name, "pt": None}
            c["loose"].setdefault(loose(k), set()).add(k)
        return k
    official_keys = collections.defaultdict(set)
    def official_street(c, name):   # official names are never merged into one another
        k = norm(name)
        official_keys[norm(c["name"])].add(k)
        c["streets"].setdefault(k, {"name": name, "pt": None})
        c["loose"].setdefault(loose(k), set()).add(k)
    for name, streets in (official or {}).items():
        c = city(name); c["name"], c["official"] = fix_name(name), True
        for s in streets:
            if s and norm(s) != norm(name): official_street(c, s)
    for name, pairs in (synonyms or {}).items():
        c, targets = city(name), collections.defaultdict(set)
        for alias, target in pairs:
            if norm(target) in c["streets"]: targets[norm(alias)].add(norm(target))
        for alias, found in targets.items():
            if alias not in c["streets"] and len(found) == 1:   # ambiguous synonyms are not guessed
                t = next(iter(found))
                c["alias"][alias] = t
                c["loose"].setdefault(loose(alias), set()).add(t)
    stats = collections.Counter()
    for name, lat, lon, kind in raw["places"]:
        if kind in ("city","town","village","hamlet"):
            city(name)["center"] = [lat, lon]
        else:
            owner, _ = loc.find(lat, lon)
            if owner: city(owner)["hoods"].append([name, round(lat,5), round(lon,5)])
    for name, lat, lon in raw["streets"]:
        owner, _ = loc.find(lat, lon)
        if not owner: stats["streets_without_city"] += 1; continue
        c = city(owner)
        c["streets"][street(c, name)]["pt"] = [round(lat,5), round(lon,5)]
    for sname, num, lat, lon, tagged in raw["addresses"]:
        owner, exact = loc.find(lat, lon)
        if tagged:
            if exact and norm(tagged) != norm(owner):
                stats["city_tag_conflicts"] += 1   # never guess between tag and boundary
                continue
            owner = tagged
        if not owner: stats["addresses_without_city"] += 1; continue
        if not tagged and not exact: stats["addresses_city_by_distance"] += 1; continue
        if (owner, sname) in EXCLUDE: stats["excluded_reported"] += 1; continue
        c = city(owner)
        key = street(c, sname) if sname else ""
        c["houses"].setdefault(key, {})[num.strip()] = [round(lat,5), round(lon,5)]
        stats["address_points"] += 1

    compare = collections.defaultdict(list)
    for name, sname, num, lat, lon in extra:   # fills gaps only; third element marks the source
        c = city(name)
        key = street(c, sname)
        pt = [round(lat,5), round(lon,5)]
        old = c["houses"].setdefault(key, {}).get(num)
        if old:
            compare["osm"].append(meters(old, pt))
            if meters(old, pt) > 200:
                c["houses"][key][num] = suspect(old); stats["source_conflicts"] += 1
            continue
        c["houses"][key][num] = pt + [1]
        if not c["streets"][key]["pt"]: c["streets"][key]["pt"] = pt
        stats["list_points"] += 1

    street_only = [r for r in gov if r[2] == "0"]   # a point for the street, no house number
    gov = [r for r in gov if r[2] != "0"]
    sources = collections.defaultdict(list)
    for row in gov: sources[row[5] if len(row) > 5 else "city_file"].append(row[:5])
    for label, rows in sources.items():
        d = []
        for name, sname, num, lat, lon in rows:
            c = cities.get(norm(fix_name(name)))
            old = c and c["houses"].get(skey(c, sname), {}).get(num)
            if old: d.append(meters(old, (lat, lon)))
        if d: compare[label] = d
        if len(d) >= 50 and sorted(d)[len(d)//2] > 100:
            print("REJECTED source (disagrees with existing data):", label); continue
        for name, sname, num, lat, lon in rows:   # official points override other sources
            c = city(name)
            key = street(c, sname)
            pt = [round(lat,5), round(lon,5)]
            old = c["houses"].setdefault(key, {}).get(num)
            if old and meters(old, pt) > 200:
                pt = suspect(pt); stats["source_conflicts"] += 1
            c["houses"][key][num] = pt
            if not c["streets"][key]["pt"]: c["streets"][key]["pt"] = pt
            stats["official_points"] += 1

    for name, sname, _, lat, lon, *_ in street_only:   # only fills streets that have no location
        c = cities.get(norm(fix_name(name)))
        entry = c and c["streets"].get(skey(c, sname))
        if entry and not entry["pt"]:
            entry["pt"] = [round(lat,5), round(lon,5)]; stats["muni_street_points"] += 1

    for label, d in compare.items():
        d.sort()
        print(f"ACCURACY {label} vs existing: n={len(d)} median={d[len(d)//2]:.0f}m p90={d[len(d)*9//10]:.0f}m "
              f"under50m={sum(x<=50 for x in d)*100/len(d):.0f}% over500m={sum(x>500 for x in d)*100/len(d):.1f}%")
    for k, c in cities.items():
        merge_variants(c, official_keys[k], stats)
        flag_outliers(c, stats)
        set_street_points(c)
    print("QUALITY", {x: stats[x] for x in ("variants_merged", "variant_conflicts", "source_conflicts", "outliers")})
    os.makedirs(out + "/db", exist_ok=True)
    version = time.strftime("%Y-%m-%dT%H%M")
    core, report, total = {"version": version, "cities": []}, [], 0
    def write(name, obj):
        data = gzip.compress(json.dumps(obj, ensure_ascii=False, separators=(",",":")).encode(), 9)
        open(f"{out}/db/{name}", "wb").write(data)
        return len(data)
    for i, (k, c) in enumerate(sorted(cities.items())):
        points = sum(len(v) for v in c["houses"].values())
        nstreets = len(c["streets"])
        covered = sum(1 for s in c["streets"] if c["houses"].get(s))
        aka = [norm(old) for old, new in CITY_ALIASES.items() if norm(new) == k]
        entry = {"name": c["name"], "key": k, "aka": aka, "center": c["center"], "hoods": c["hoods"], "alias": c["alias"],
                 "streets": {s: [v["name"], v["pt"]] for s, v in c["streets"].items()}, "houses": None}
        if points:
            entry["houses"] = f"h{i}.gz"; total += write(entry["houses"], c["houses"])
        core["cities"].append(entry)
        report.append({"city": c["name"], "official": c["official"], "streets": nstreets,
                       "streets_with_numbers": covered, "points": points})
    total += write("core.gz", core)
    manifest = {"version": version, "bytes": total, "files": ["core.gz"] + [c["houses"] for c in core["cities"] if c["houses"]],
                "points": sum(r["points"] for r in report), "cities": len(report), "official_loaded": bool(official), "stats": stats}
    json.dump(manifest, open(f"{out}/db/manifest.json", "w"), ensure_ascii=False)
    write_report(report, manifest, out + "/report.html")
    return manifest

def write_report(rows, m, path):
    rows = sorted(rows, key=lambda r: (-r["streets"], r["city"]))
    pct = lambda r: round(100*r["streets_with_numbers"]/r["streets"]) if r["streets"] else 0
    body = "".join(f"<tr><td>{html.escape(r['city'])}{'' if r['official'] else ' *'}</td><td>{r['streets']}</td>"
                   f"<td>{pct(r)}%</td><td>{r['points']}</td></tr>" for r in rows)
    warn = "" if m["official_loaded"] else "<p><b>אזהרה: רשימת הרחובות הרשמית לא נטענה. הנתונים מ־OpenStreetMap בלבד, והאחוזים גבוהים מהמציאות.</b></p>"
    s = m["stats"]
    open(path, "w", encoding="utf-8").write(f"""<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>דוח כיסוי</title>
<style>body{{font-family:sans-serif;margin:12px}}table{{border-collapse:collapse;width:100%}}td,th{{border:1px solid #999;padding:4px}}</style>
<h1>דוח כיסוי {m['version']}</h1>{warn}
<p>נקודות כתובת: {m['points']:,}. גודל המאגר להורדה: {m['bytes']/1e6:.1f}MB.</p>
<p>נפסלו: {s.get('city_tag_conflicts',0)} כתובות שהעיר שלהן סותרת את הגבול, {s.get('addresses_city_by_distance',0)} ו־{s.get('addresses_without_city',0)} בלי יישוב ודאי.</p>
<p>"כיסוי" הוא אחוז הרחובות שיש בהם לפחות מספר בית אחד. זה לא אחוז הבתים. * יישוב שאינו ברשימה הרשמית.</p>
<table><tr><th>יישוב</th><th>רחובות</th><th>כיסוי</th><th>מספרי בית</th></tr>{body}</table>""")

def main():
    args = sys.argv[1:]
    if args[0] == "--fixture":
        data = json.load(open(args[1], encoding="utf-8"))
        build(data["raw"], data["official"], args[2], data.get("gov", []), data.get("extra", []), data.get("synonyms")); return
    try: official, synonyms = read_official()
    except Exception as e:
        print("WARNING: official street list failed:", e); official = synonyms = None
    try: gov = read_gov()
    except Exception as e:
        print("WARNING: government address file failed:", e); gov = []
    raw = read_pbf(args[0])
    import muni
    gov += muni.read_all()
    extra, bad = read_list(os.path.join(os.path.dirname(os.path.abspath(__file__)), "addresses_odata.csv.gz"))
    print("LIST", len(extra), dict(bad))
    m = build(raw, official, args[1], gov, extra, synonyms)
    print(json.dumps(m["stats"]), m["points"], m["bytes"])
    if m["points"] == 0: sys.exit("no addresses found, refusing to publish")

if __name__ == "__main__": main()
