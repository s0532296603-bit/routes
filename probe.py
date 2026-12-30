import json, gzip, urllib.request, math, subprocess, sys, osmium
B="https://s0532296603-bit.github.io/routes/db/"
def load(f):
    d=urllib.request.urlopen(B+f,timeout=120).read()
    if d[:2]==b"\x1f\x8b": d=gzip.decompress(d)
    return json.loads(d)
core=load("core.gz"); pts={}
for name,st in [("אפרת","הזורעים"),("גבעון החדשה","השקמה")]:
    c=next(c for c in core["cities"] if c["name"]==name)
    H=load(c["houses"])
    keys=[k for k in c["streets"] if st in k or st[1:] in k]
    for k in keys:
        v=H.get(k,{}); print("INFO DB",name,"|",k,c["streets"][k],len(v))
        for n in sorted(v,key=lambda n:(len(n),n)): print("INFO   ",n,v[n])
        pts.update({(name,n):p for n,p in v.items()})
try:
    import muni
    L=next(l for l in muni.LAYERS if l[0]=="binyamin")
    for r in muni.read_layer(*L):
        if "השקמה" in r[1] and "גבעון" in r[0]: print("INFO MUNI",r[:5])
except Exception as e: print("INFO muni failed",e)
subprocess.run("curl -fsL --retry 3 -o /tmp/i.pbf https://download.geofabrik.de/asia/israel-and-palestine-latest.osm.pbf || curl -fsL --retry 3 -o /tmp/i.pbf https://download.openstreetmap.fr/extracts/asia/israel_and_palestine-latest.osm.pbf",shell=True,check=True)
def near(la,lo): return (31.645<la<31.675 and 35.13<lo<35.18) or (31.835<la<31.865 and 35.14<lo<35.18)
class H(osmium.SimpleHandler):
    def show(s,kind,o,la,lo):
        t=dict(o.tags)
        if ("הזורעים" in t.get("addr:street","")+t.get("name","")) or ("השקמה" in t.get("addr:street","")+t.get("name","")):
            print("INFO OSM",kind,o.id,round(la,5),round(lo,5),o.timestamp.date(),{k:v for k,v in t.items() if k.startswith(("addr","building","source","name","highway"))})
    def node(s,n):
        if "addr:housenumber" in n.tags and near(n.location.lat,n.location.lon): s.show("node",n,n.location.lat,n.location.lon)
    def way(s,w):
        p=[(x.location.lat,x.location.lon) for x in w.nodes if x.location.valid()]
        if p and near(*p[len(p)//2]) and ("addr:housenumber" in w.tags or "highway" in w.tags or "addr:interpolation" in w.tags):
            s.show("way",w,sum(a for a,b in p)/len(p),sum(b for a,b in p)/len(p))
            if "addr:interpolation" in w.tags: print("INFO INTERP",w.id,dict(w.tags),p[:3])
H().apply_file("/tmp/i.pbf",locations=True)
