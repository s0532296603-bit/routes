import json, urllib.request, urllib.parse, re
def api(a, **q):
    r = urllib.request.Request(f"https://www.odata.org.il/api/3/action/{a}?" + urllib.parse.urlencode(q), headers={"User-Agent": "Mozilla/5.0 routes-probe"})
    return json.load(urllib.request.urlopen(r, timeout=90))["result"]
seen = {}
for t in ["כתובות","כתובת","קואורדינטות","נקודות ציון","מספרי בתים","geocode","addresses","גיאוקוד","מען"]:
    try:
        for p in api("package_search", q=t, rows=300)["results"]: seen[p["name"]] = p
    except Exception as e: print("INFO ERR", t, e)
print("INFO found", len(seen))
for n, p in seen.items():
    res = p.get("resources", [])
    print("INFO PKG", n, "|", (p.get("title") or "")[:90], "|", p.get("license_title"), "|", "; ".join(f"{r.get('name','')[:40]} [{r.get('format')}] {r.get('size')} {r.get('datastore_active')}" for r in res[:4]))
