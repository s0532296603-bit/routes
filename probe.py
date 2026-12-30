import json, gzip, urllib.request
B="https://s0532296603-bit.github.io/routes/db/"
def load(f):
    d=urllib.request.urlopen(B+f,timeout=120).read()
    if d[:2]==b"\x1f\x8b": d=gzip.decompress(d)
    return json.loads(d)
core=load("core.gz"); print("INFO",core["version"])
for c in core["cities"]:
    if "יקנעם" in c["name"]: print("INFO city",c["name"],c.get("aka"),len(c["streets"]))
    if c["name"]=="אפרת": print("INFO efrat",c["streets"].get("הזורעים"),load(c["houses"]).get("הזורעים"))
    if c["name"]=="גבעון החדשה": print("INFO givon",load(c["houses"]).get("מבוא השקמה",{}).get("1"))
