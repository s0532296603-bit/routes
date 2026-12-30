import json, gzip, math, collections, urllib.request
B="https://s0532296603-bit.github.io/routes/db/"
def load(f):
    d=urllib.request.urlopen(B+f,timeout=120).read()
    if d[:2]==b"\x1f\x8b": d=gzip.decompress(d)
    return json.loads(d)
def m(p,q): return math.hypot((p[0]-q[0])*111000,(p[1]-q[1])*94500)
def clusters(pts, gap):
    left=set(range(len(pts))); out=[]
    while left:
        st=[left.pop()]; comp=[]
        while st:
            i=st.pop(); comp.append(i)
            near=[j for j in left if m(pts[i],pts[j])<=gap]
            for j in near: left.discard(j)
            st+=near
        out.append(comp)
    return sorted(out,key=len,reverse=True)
core=load("core.gz"); cities={c["name"]:c for c in core["cities"]}

cache={}
for city,street in json.load(open("suspects.json")):
    c=cities.get(city)
    k=next((k for k,v in c["streets"].items() if v[0]==street),None) if c else None
    if k is None or not c["houses"]: print("INFO MISSING",city,street, c and [v[0] for v in c["streets"].values() if street[:3] in v[0]][:4]); continue
    H=cache.get(city) or cache.setdefault(city,load(c["houses"]))
    v=H.get(k,{}); n=list(v); P=list(v.values()); cl=clusters(P,500)
    if len(cl[0])/len(P)>=0.8: continue
    out=[]
    for comp in cl[:3]:
        nums=sorted(int(n[i]) for i in comp if n[i].isdigit())
        fl=collections.Counter(P[i][2] if len(P[i])>2 else 0 for i in comp)
        mid=[round(sum(P[i][j] for i in comp)/len(comp),4) for j in (0,1)]
        out.append("n=%d nums=%s-%s f=%s @%s"%(len(comp),nums[:1],nums[-1:],dict(fl),mid))
    print("INFO SPLIT",city,"|",street,"|",len(cl),"|"," ; ".join(out))
