import json,gzip,urllib.request
d=urllib.request.urlopen("https://s0532296603-bit.github.io/routes/db/core.gz").read()
if d[:2]==b"\x1f\x8b": d=gzip.decompress(d)
c=next(c for c in json.loads(d)["cities"] if c["name"]=="חולון")
print("INFO",[k for k in c["streets"] if "הרצל" in k],[(k,v) for k,v in c["alias"].items() if "הרצל" in k],len(c["streets"]))
