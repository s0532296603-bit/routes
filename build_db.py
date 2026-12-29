#!/usr/bin/env python3
"""Builds the nationwide address DB and coverage report.
Usage: build_db.py israel.osm.pbf OUTDIR   |   build_db.py --fixture raw.json OUTDIR"""
import sys, os, re, json, gzip, math, time, html, urllib.request, urllib.parse, collections

STREETS_RESOURCE = os.environ.get("STREETS_RESOURCE", "9ad3862c-8391-4b2f-84a4-2d4c68625f4b")

# Government files with house coordinates: (locality, data.gov.il resource)
GOV_ADDRESSES = [("באר שבע", "66755b06-bf71-4e4e-989b-e6ee98cffb68")]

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

def read_official():
    """{locality: [streets]} from data.gov.il"""
    out, offset = collections.defaultdict(list), 0
    while True:
        q = urllib.parse.urlencode({"resource_id": STREETS_RESOURCE, "limit": 32000, "offset": offset})
        req = urllib.request.Request("https://data.gov.il/api/3/action/datastore_search?" + q,
                                     headers={"User-Agent": "datagov-external-client"})
        rows = json.load(urllib.request.urlopen(req, timeout=120))["result"]["records"]
        if not rows: return dict(out)
        for r in rows:
            r = {k.strip(): str(v).strip() for k, v in r.items()}
            out[r["שם_ישוב"]].append(r["שם_רחוב"])
        offset += len(rows)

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

# ---------- build ----------
def build(raw, official, out, gov=()):
    loc = Locator(raw)
    cities = {}
    def city(name):
        k = norm(name)
        if k not in cities:
            cities[k] = {"name": name, "official": False, "streets": {}, "hoods": [], "houses": {}, "center": None}
        return cities[k]
    def skey(c, name):
        """Existing key for this name; merges a spelling variant only if it is the single candidate."""
        k = norm(name)
        if k in c["streets"]: return k
        same = [x for x in c["streets"] if loose(x) == loose(k)]
        return same[0] if len(same) == 1 else k
    def street(c, name):
        k = skey(c, name)
        c["streets"].setdefault(k, {"name": name, "pt": None})
        return k
    for name, streets in (official or {}).items():
        c = city(name); c["name"], c["official"] = name, True
        for s in streets:
            if s and norm(s) != norm(name): street(c, s)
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
        c = city(owner)
        key = street(c, sname) if sname else ""
        c["houses"].setdefault(key, {})[num.strip()] = [round(lat,5), round(lon,5)]
        stats["address_points"] += 1

    for name, sname, num, lat, lon in gov:   # government points override OpenStreetMap
        c = city(name)
        key = street(c, sname)
        pt = [round(lat,5), round(lon,5)]
        c["houses"].setdefault(key, {})[num] = pt
        if not c["streets"][key]["pt"]: c["streets"][key]["pt"] = pt
        stats["gov_points"] += 1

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
        entry = {"name": c["name"], "key": k, "center": c["center"], "hoods": c["hoods"],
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
        build(data["raw"], data["official"], args[2], data.get("gov", [])); return
    try: official = read_official()
    except Exception as e:
        print("WARNING: official street list failed:", e); official = None
    try: gov = read_gov()
    except Exception as e:
        print("WARNING: government address file failed:", e); gov = []
    raw = read_pbf(args[0])
    m = build(raw, official, args[1], gov)
    print(json.dumps(m["stats"]), m["points"], m["bytes"])
    if m["points"] == 0: sys.exit("no addresses found, refusing to publish")

if __name__ == "__main__": main()
