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
    for res in p.get("resources", []):
        if not res.get("datastore_active"): continue
        try: d = api("datastore_search", resource_id=res["id"], limit=2)
        except Exception: continue
        f = " ".join(x["id"] for x in d["fields"]); total = d.get("total") or 0
        if total > 20000 and re.search(r"\b(lat|lon|lng|x|y|X|Y|latitude|longitude)\b|קו רוחב|קו אורך|נ\.צ|coord", f, re.I):
            print("INFO HIT", json.dumps({"pkg": n, "title": p.get("title"), "org": (p.get("organization") or {}).get("title"), "license": p.get("license_title"), "modified": res.get("last_modified") or res.get("created"), "res": res["id"], "total": total, "sample": d["records"], "notes": (p.get("notes") or "")[:500]}, ensure_ascii=False))
