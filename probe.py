import json, gzip, urllib.request
B="https://s0532296603-bit.github.io/routes/db/"
def load(f):
    d=urllib.request.urlopen(B+f,timeout=120).read()
    if d[:2]==b"\x1f\x8b": d=gzip.decompress(d)
    return json.loads(d)
core=load("core.gz")
q="https://data.gov.il/api/3/action/datastore_search?resource_id=bf185c7f-1a4e-4662-88c5-fa118a244bda&limit=5000&q=9000"
off={r["city_name"].strip() for r in json.load(urllib.request.urlopen(urllib.request.Request(q,headers={"User-Agent":"datagov-external-client"}),timeout=90))["result"]["records"]}
have={c["name"] for c in core["cities"]}
rows=[]
for c in core["cities"]:
    n=sum(len(v) for v in load(c["houses"]).values()) if c["houses"] else 0
    rows.append((c["name"],n,len(c["streets"])))
official=[r for r in rows if r[0] in off]
print("INFO official_loaded", len(off), "matched", len(official))
for name,n,s in sorted(rows,key=lambda r:-r[1]):
    if name not in off and n>=30:
        sim=[(a,b) for a,b,_ in official if a!=name and (set(a.replace("-"," ").split()) & set(name.replace("-"," ").split()) or a.replace("ו","")==name.replace("ו",""))][:6]
        print("INFO extra", name, n, s, "| similar:", sim)
for w in ["נוף הגליל","נצרת","בנימינה","בית אריה","שהם","שוהם"]:
    print("INFO", w, [(a,b,a in off) for a,b,_ in rows if w in a])
