import json, urllib.request, urllib.parse
def api(a, **q):
    r = urllib.request.Request(f"https://data.gov.il/api/3/action/{a}?" + urllib.parse.urlencode(q), headers={"User-Agent": "datagov-external-client"})
    return json.load(urllib.request.urlopen(r, timeout=90))["result"]
seen = {}
for term in ["כתובות", "כתובת", "addresses", "address", "מספרי בתים", "adresses"]:
    try:
        for p in api("package_search", q=term, rows=200)["results"]: seen[p["name"]] = p
    except Exception as e: print("ERR", term, e)
print("FOUND", len(seen))
for name, p in sorted(seen.items()):
    for res in p.get("resources", []):
        fields, total = None, None
        if res.get("datastore_active"):
            try:
                d = api("datastore_search", resource_id=res["id"], limit=1)
                fields, total = [f["id"] for f in d["fields"]], d.get("total")
            except Exception as e: fields = str(e)
        label = f"{p.get('title')} {res.get('name')} {fields}".lower()
        if any(w in label for w in ["כתוב", "address", "adress", "house", "בית"]):
            print("RES", json.dumps([name, p.get("title"), res.get("format"), res["id"], total, fields], ensure_ascii=False))
