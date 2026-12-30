import json, urllib.request, urllib.parse, collections
def api(a, **q):
    r = urllib.request.Request(f"https://data.gov.il/api/3/action/{a}?" + urllib.parse.urlencode(q), headers={"User-Agent": "datagov-external-client"})
    return json.load(urllib.request.urlopen(r, timeout=90))["result"]
for p in api("package_search", q="רחובות", rows=30)["results"]:
    for res in p["resources"]:
        if res.get("datastore_active") and "רחוב" in p["title"]:
            d = api("datastore_search", resource_id=res["id"], limit=3)
            print("INFO", p["title"], "|", p.get("license_title"), "|", res["name"], res["id"], d["total"], [f["id"] for f in d["fields"]])
            print("INFO sample", json.dumps(d["records"], ensure_ascii=False)[:600])
            st = [f["id"] for f in d["fields"] if "status" in f["id"].lower() or "סטט" in f["id"]]
            if st:
                e = api("datastore_search", resource_id=res["id"], limit=40, q="רגר")
                for x in e["records"][:15]: print("INFO ex", json.dumps(x, ensure_ascii=False))
