import json, gzip, urllib.request, math, subprocess, collections, osmium
import build_db as B
U="https://s0532296603-bit.github.io/routes/db/"
def load(f):
    d=urllib.request.urlopen(U+f,timeout=120).read()
    if d[:2]==b"\x1f\x8b": d=gzip.decompress(d)
    return json.loads(d)
subprocess.run("curl -fsL --retry 3 -o /tmp/i.pbf https://download.geofabrik.de/asia/israel-and-palestine-latest.osm.pbf || curl -fsL --retry 3 -o /tmp/i.pbf https://download.openstreetmap.fr/extracts/asia/israel_and_palestine-latest.osm.pbf",shell=True,check=True)
lines=[]; bounds=[]; places=[]
class H(osmium.SimpleHandler):
    def node(s,n):
        t=n.tags
        if t.get("place") in ("city","town","village","hamlet") and (t.get("name:he") or t.get("name")): places.append([t.get("name:he") or t.get("name"),n.location.lat,n.location.lon,t.get("place")])
    def way(s,w):
        name=w.tags.get("name:he") or w.tags.get("name")
        if "highway" in w.tags and name:
            p=[(x.location.lat,x.location.lon) for x in w.nodes if x.location.valid()]
            if p: lines.append((name,p))
    def area(s,a):
        t=a.tags; n=t.get("name:he") or t.get("name")
        if t.get("boundary")=="administrative" and t.get("admin_level")=="8" and n:
            r=[[(x.lat,x.lon) for x in o] for o in a.outer_rings()]
            if r: bounds.append([n,r+[[(x.lat,x.lon) for x in i] for o in a.outer_rings() for i in a.inner_rings(o)]])
H().apply_file("/tmp/i.pbf",locations=True)
loc=B.Locator({"boundaries":bounds,"places":places})
core=load("core.gz"); cities={c["key"]:c for c in core["cities"]}
G=collections.defaultdict(list)
for name,p in lines:
    owner,_=loc.find(*p[len(p)//2])
    if not owner: continue
    ck=B.norm(B.fix_name(owner)); c=cities.get(ck)
    if not c: continue
    k=B.norm(name)
    if k not in c["streets"]:
        k=c["alias"].get(k) or next((x for x in [ [s for s in c["streets"] if B.loose(s)==B.loose(k)] ] if len(x)==1),[None])[0]
    if k: G[ck,k]+=list(zip(p,p[1:])) or [(p[0],p[0])]
def dist(q,segs):
    best=1e9
    for a,b in segs:
        ax,ay=(a[1]-q[1])*94500,(a[0]-q[0])*111000; bx,by=(b[1]-q[1])*94500,(b[0]-q[0])*111000
        dx,dy=bx-ax,by-ay; L=dx*dx+dy*dy
        t=max(0,min(1,-(ax*dx+ay*dy)/L)) if L else 0
        best=min(best,math.hypot(ax+t*dx,ay+t*dy))
    return best
C=collections.Counter(); ex=[]
for ck,c in cities.items():
    if not c["houses"]: continue
    for k,st in load(c["houses"]).items():
        segs=G.get((ck,k))
        if not segs or not st: continue
        d={h:dist(p,segs) for h,p in st.items()}
        C["streets"]+=1; C["houses"]+=len(d)
        for t in (150,200,250,400):
            C["h>%d"%t]+=sum(v>t for v in d.values())
            if min(d.values())>t:
                C["all>%d streets"%t]+=1; C["all>%d houses"%t]+=len(d)
        if (min(d.values())>200 and len(d)>=3 and C["ex"]<25): C["ex"]+=1; ex.append((c["name"],k,len(d),round(min(d.values())),round(max(d.values()))))
        if (c["name"],k) in (("אפרת","הזורעים"),("גבעון החדשה","מבוא השקמה"),("גבעון החדשה","השקמה")): print("INFO TARGET",c["name"],k,{h:round(v) for h,v in d.items()})
print("INFO",dict(C))
for e in ex: print("INFO ex",e)
