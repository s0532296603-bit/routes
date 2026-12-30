import json, urllib.request, urllib.parse, re
def get(u, **q):
    q["f"] = "json"
    r = urllib.request.Request(u + "?" + urllib.parse.urlencode(q), headers={"User-Agent": "routes-probe"})
    return json.load(urllib.request.urlopen(r, timeout=40))
items = {}
for term in ["ירושלים כתובות", "jerusalem address", "כתובות", "מספרי בתים", "כתובת", "addresses israel", "address points israel", "Adresses", "Ktovot"]:
    for start in (1, 101):
        try:
            res = get("https://www.arcgis.com/sharing/rest/search", q=f'{term} AND (type:"Feature Service" OR type:"Map Service")', num=100, start=start, bbox="34.2,29.4,35.95,33.4")
            for i in res.get("results", []): items[i["id"]] = i
        except Exception as e: print("ERR", term, e)
print("ITEMS", len(items))
for u in ["https://gisviewer.jerusalem.muni.il/arcgis/rest/services","https://gisserver.haifa.muni.il/arcgiswebadaptor/rest/services"]:
    try: print("ITEMS root", u, json.dumps(get(u), ensure_ascii=False)[:600])
    except Exception as e: print("ERR", u, e)
urls = {i["url"]: i for i in items.values() if i.get("url")}
urls["https://gisn.tel-aviv.gov.il/arcgis/rest/services/IView2/MapServer"] = {"title": "tlv", "owner": "tlv"}
done = 0
for url, item in urls.items():
    try:
        svc = get(url)
        layers = svc.get("layers") or [{"id": int(url.rsplit("/",1)[1])}]
        for l in layers[:600]:
            name = l.get("name", "")
            if len(layers) > 1 and not re.search(r"כתוב|address|adress|ktov|בתים|house", name + item["title"], re.I): continue
            lu = url if re.search(r"/\d+$", url) else f"{url}/{l['id']}"
            d = get(lu)
            if d.get("geometryType") not in ("esriGeometryPoint",): continue
            fields = [f["name"] for f in d.get("fields") or []]
            if not re.search(r"house|bayit|בית|num|street|rechov|רחוב|addr|כתוב|ms_", " ".join(fields), re.I): continue
            n = get(lu + "/query", where="1=1", returnCountOnly="true").get("count")
            if not n or n < 300: continue
            sample = get(lu + "/query", where="1=1", outFields="*", resultRecordCount=2, outSR=4326).get("features", [])
            pt = sample[0].get("geometry", {}) if sample else {}
            if not (34 < pt.get("x", 0) < 36 and 29 < pt.get("y", 0) < 34): continue
            lic = re.sub("<[^>]+>", " ", (item.get("licenseInfo") or "") + " | " + (item.get("accessInformation") or ""))[:160]
            print("LAYER", json.dumps({"title": item["title"], "owner": item.get("owner"), "url": lu, "name": d.get("name"), "count": n, "org": item.get("orgId"), "fields": fields, "sample": sample[0]["attributes"], "license": lic}, ensure_ascii=False)[:1500])
    except Exception as e:
        done += 1
print("FAILED", done)
