import json, gzip, urllib.request
B="https://s0532296603-bit.github.io/routes/db/"
def load(f):
    d=urllib.request.urlopen(B+f,timeout=120).read()
    if d[:2]==b"\x1f\x8b": d=gzip.decompress(d)
    return json.loads(d)
core=load("core.gz"); print("INFO",core["version"])
for c in core["cities"]:
    if c["name"]=="חולון":
        H=load(c["houses"])
        print("INFO 38:",H.get("סולד הנריטה",{}).get("38"),"nums",len(H.get("סולד הנריטה",{})))
        print("INFO aliases:",{k:v for k,v in c["alias"].items() if "סולד" in v or "סאלד" in k})
