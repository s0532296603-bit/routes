import subprocess, osmium, muni
L=next(l for l in muni.LAYERS if l[0]=="herzliya")
try:
    R=muni.read_layer(*L); print("INFO muni rows",len(R),[r[:5] for r in R if "אפיק" in r[1]][:8])
except Exception as e: print("INFO muni failed",e)
d=muni.query(L[1],where="street_nam LIKE '%אפיק%'",outFields="*",outSR=4326)
print("INFO muni raw",[(f["attributes"],f.get("geometry")) for f in d.get("features",[])][:5])
subprocess.run("curl -fsL --retry 3 -o /tmp/i.pbf https://download.geofabrik.de/asia/israel-and-palestine-latest.osm.pbf || curl -fsL --retry 3 -o /tmp/i.pbf https://download.openstreetmap.fr/extracts/asia/israel_and_palestine-latest.osm.pbf",shell=True,check=True)
class H(osmium.SimpleHandler):
    def node(s,n): s.see("node",n.tags,n.location)
    def way(s,w):
        p=[x.location for x in w.nodes if x.location.valid()]
        if p: s.see("way",w.tags,p[len(p)//2])
    def see(s,k,t,l):
        text=" ".join(t.get(x,"") for x in ("name","name:he","alt_name","addr:street"))
        if "אפיק" in text and 32.14<l.lat<32.21 and 34.78<l.lon<34.87: print("INFO OSM",k,round(l.lat,5),round(l.lon,5),dict(t))
H().apply_file("/tmp/i.pbf",locations=True)
