import subprocess, math, collections, osmium
subprocess.run("curl -fsL --retry 3 -o /tmp/i.pbf https://download.geofabrik.de/asia/israel-and-palestine-latest.osm.pbf || curl -fsL --retry 3 -o /tmp/i.pbf https://download.openstreetmap.fr/extracts/asia/israel_and_palestine-latest.osm.pbf",shell=True,check=True)
def shape(p):
    la0=sum(a for a,b in p)/len(p); lo0=sum(b for a,b in p)/len(p)
    q=[((b-lo0)*94500,(a-la0)*111000) for a,b in p]
    area=abs(sum(q[i][0]*q[i+1][1]-q[i+1][0]*q[i][1] for i in range(len(q)-1)))/2
    sides=tuple(sorted(round(math.dist(q[i],q[i+1])) for i in range(len(q)-1)))
    return len(q)-1,round(area),sides,(round(la0,5),round(lo0,5))
W=[]
class H(osmium.SimpleHandler):
    def way(s,w):
        t=w.tags
        if "addr:housenumber" in t and "building" in t:
            p=[(x.location.lat,x.location.lon) for x in w.nodes if x.location.valid()]
            if len(p)>3: W.append((w.id,t.get("addr:city",""),t.get("addr:street",""),t.get("addr:housenumber"),w.version,w.timestamp.date(),shape(p)))
    def relation(s,r): pass
H().apply_file("/tmp/i.pbf",locations=True)
for r in W:
    if 718055594<=r[0]<=718055602 or r[0]==657871199: print("INFO T",r[0],r[3],"v",r[4],r[5],r[6])
E=[r for r in W if r[1]=="אפרת"]
print("INFO efrat buildings with number",len(E),"distinct sides",len({r[6][2] for r in E}),"by year",sorted(collections.Counter(r[5].year for r in E).items()),"median area",sorted(r[6][1] for r in E)[len(E)//2])
g=collections.Counter(r[6][1] for r in E); print("INFO efrat common areas",g.most_common(6))
