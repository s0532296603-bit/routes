import json, gzip, urllib.request, collections, math, re, itertools
B="https://s0532296603-bit.github.io/routes/db/"
def load(f):
    d=urllib.request.urlopen(B+f,timeout=120).read()
    if d[:2]==b"\x1f\x8b": d=gzip.decompress(d)
    return json.loads(d)
def loose(k):
    k=re.sub(r"^(שדרות|שד|דרך|סמטת|סמטה|סמ|שביל) ","",k)
    return k[1:] if len(k)>3 and k.startswith("ה") else k
def m(p,q): return math.hypot((p[0]-q[0])*111000,(p[1]-q[1])*94500)
core=load("core.gz")
tot=0; c=collections.Counter(); ex=collections.defaultdict(list)
def note(k,s):
    c[k]+=1
    if len(ex[k])<8: ex[k].append(s)
names={x["key"] for x in core["cities"]}
for city in core["cities"]:
    H=load(city["houses"]) if city["houses"] else {}
    n=sum(len(v) for v in H.values()); tot+=n
    st=city["streets"]; nm=lambda k: st[k][0] if k in st else k
    # same street under several names
    groups=collections.defaultdict(set)
    for k in st: groups[" ".join(sorted(loose(k).split()))].add(k)
    for g in groups.values():
        if len(g)<2: continue
        note("street_variant_groups", f"{city['name']}: {[nm(k) for k in g]}")
        for a,b in itertools.combinations(sorted(g),2):
            shared=set(H.get(a,{}))&set(H.get(b,{}))
            for h in shared:
                d=m(H[a][h],H[b][h])
                c["dup_address_pairs"]+=1
                if d>200: note("contradicting_pairs_over200m", f"{city['name']}: {nm(a)} / {nm(b)} {h} {d:.0f}m")
    pts=collections.defaultdict(set)
    for s,v in H.items():
        nums=[(int(re.match(r'\d+',h).group()),h,p) for h,p in v.items() if re.match(r'\d+',h)]
        for h,p in v.items(): pts[p[0],p[1]].add((s,h))
        for num,h,p in nums:
            near=[q for x,_,q in nums if x!=num and abs(x-num)<=6]
            if len(near)>=3:
                mid=(sorted(q[0] for q in near)[len(near)//2], sorted(q[1] for q in near)[len(near)//2])
                if s and m(p,mid)>500: note("outliers_over500m_from_neighbours", f"{city['name']}: {nm(s)} {h} {m(p,mid):.0f}m")
    for p,a in pts.items():
        if len({s for s,_ in a})>=4: note("same_point_4plus_streets", f"{city['name']}: {len(a)} addresses at {p}")
    if not H.get("") is None: c["numbers_without_street"]+=len(H[""])
    for a,f in city.get("alias",{}).items():
        if a in H: note("alias_key_has_own_houses", f"{city['name']}: {a}->{nm(f)}")
loosec=collections.defaultdict(list)
for x in core["cities"]: loosec[" ".join(sorted(x["key"].replace("-"," ").split()))].append(x["name"])
for g in loosec.values():
    if len(g)>1: note("duplicate_city_names", str(g))
print("INFO total", tot, "version", core["version"])
for k,v in c.items():
    print("INFO", k, v)
    for e in ex[k]: print("INFO    ", e)
