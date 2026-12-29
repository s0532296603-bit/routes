import json, urllib.request
H={"User-Agent":"datagov-external-client"}
def get(u): return urllib.request.urlopen(urllib.request.Request(u,headers=H),timeout=90).read()
p=json.loads(get("https://data.gov.il/api/3/action/package_show?id=833"))["result"]
print("INFO", p.get("title"), "|", (p.get("notes") or "")[:400])
for r in p["resources"]:
    print("INFO res", r.get("name"), r.get("format"), r.get("size"))
    if r.get("format","").lower()=="geojson":
        try:
            g=json.loads(get(r["url"]).decode("utf-8-sig"))
            f=g["features"]; print("INFO features", len(f), f[0]["geometry"]["type"])
            for x in f[:4]: print("INFO props", json.dumps(x["properties"],ensure_ascii=False))
        except Exception as e: print("INFO ERR", e)
