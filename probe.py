import json, gzip, math, collections, urllib.request, re
B="https://s0532296603-bit.github.io/routes/db/"
def load(f):
    d=urllib.request.urlopen(B+f,timeout=120).read()
    if d[:2]==b"\x1f\x8b": d=gzip.decompress(d)
    return json.loads(d)
core=load("core.gz"); print("INFO version",core["version"])
def two(st):
    left=[(int(re.match(r"\d+",h).group()),p) for h,p in st.items() if re.match(r"\d+",h) and int(re.match(r"\d+",h).group())]
    near=lambda p,q: math.hypot((p[0]-q[0])*111000,(p[1]-q[1])*94500)<=500
    R=[]
    while left:
        a=[left.pop()]; i=0
        while i<len(a):
            for j in range(len(left)-1,-1,-1):
                if near(a[i][1],left[j][1]): a.append(left.pop(j))
            i+=1
        if len(a)>=3: R.append((min(x[0] for x in a),max(x[0] for x in a)))
    return any(a[0]<=b[1] and b[0]<=a[1] for i,a in enumerate(R) for b in R[i+1:])
C=collections.Counter(); ex=[]
for c in core["cities"]:
    if not c["houses"]: continue
    H=load(c["houses"])
    for k,st in H.items():
        if not k: continue
        C["streets"]+=1
        if two(st): C["two_areas"]+=1
        for h in st:
            C["keys"]+=1
            if not h.isdigit():
                C["nondigit"]+=1
                if re.search(r"[א-ת]{2,}.*\d",h): C["name_in_number"]+=1
                if len(ex)<15 and C["nondigit"]%500==1: ex.append((c["name"],k,h))
    for city,st,n in [("תל אביב - יפו","בובר שלמה","34"),("תל אביב - יפו","שלמה המלך","93"),("חולון","סאלד הנריטה","38"),("חולון","הנרייטה סאלד","38"),("אזור","השבעה","9")]:
        if c["name"]==city: print("INFO",city,st,n,H.get(st,{}).get(n), "keys:",[x for x in H if st.split()[0][:3] in x][:5])
print("INFO",dict(C)); print("INFO",ex)
