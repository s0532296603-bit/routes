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
S=collections.Counter(); cache={}
for city,street in json.load(open("suspects.json")):
    c=cities.get(city)
    k=next((k for k,v in c["streets"].items() if v[0]==street),None) if c else None
    if k is None or not c["houses"]: S["not_found"]+=1; continue
    H=cache.get(city) or cache.setdefault(city,load(c["houses"]))
    v=H.get(k,{}); P=list(v.values()); 
    if not P: S["not_found"]+=1; continue
    cl=clusters(P,500); share=len(cl[0])/len(P)
    pt=c["streets"][k][1]
    sus=sum(1 for p in P if len(p)>2 and p[2]==2)
    kind="continuous" if len(cl)==1 else ("one_main_80" if share>=0.8 else "split")
    S[kind]+=1
    if S[kind]<=10: print("INFO ex",kind,city,street,len(P),"suspect",sus,"clusters",[len(x) for x in cl[:5]],"pt_to_main",round(min(m(pt,P[i]) for i in cl[0])))
print("INFO", dict(S))
