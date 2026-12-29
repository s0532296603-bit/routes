import json, urllib.request, urllib.parse
def api(a, **q):
    r = urllib.request.Request(f"https://data.gov.il/api/3/action/{a}?" + urllib.parse.urlencode(q), headers={"User-Agent": "datagov-external-client"})
    return json.load(urllib.request.urlopen(r, timeout=90))["result"]
seen = {}
for q in [dict(q=t) for t in ["מפה","מפות","שכבה","שכבות","GIS","מבנים","בנטל","מיפוי","כתובות"]] + [dict(fq=f"res_format:{f}") for f in ["SHP","GeoJSON","GEOJSON","KML","KMZ","GDB","ZIP"]]:
    try:
        for p in api("package_search", rows=300, **q)["results"]: seen[p["name"]] = p
    except Exception as e: print("ERR", q, e)
print("FOUND", len(seen))
for n, p in sorted(seen.items()):
    fm = sorted({r.get("format","") for r in p.get("resources", [])})
    if any(f.upper() in ("SHP","GEOJSON","KML","KMZ","GDB","GPKG","ZIP","WMS","WFS") for f in fm):
        print("MAP", n, "|", p.get("title"), "|", (p.get("organization") or {}).get("title"), "|", ",".join(fm))
