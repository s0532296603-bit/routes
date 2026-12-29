import json, urllib.request, urllib.parse, io, math, collections, re, openpyxl
H={"User-Agent":"Mozilla/5.0 routes-probe"}
def get(u): return urllib.request.urlopen(urllib.request.Request(u,headers=H),timeout=300).read()
p=json.loads(get("https://www.odata.org.il/api/3/action/package_show?id=ac1ae1fa-6d43-4685-8434-9953e950ca9b"))["result"]
print("INFO title", p["title"], "|", p.get("license_title"), "|", p.get("metadata_created"), p.get("metadata_modified"))
print("INFO notes", " ".join((p.get("notes") or "").split())[:1500])
print("INFO author", p.get("author"), p.get("url"), (p.get("organization") or {}).get("title"), [x for x in p.get("extras",[])])
r=p["resources"][0]; print("INFO res", r["url"], r.get("description"))
wb=openpyxl.load_workbook(io.BytesIO(get(r["url"])), read_only=True)
print("INFO sheets", wb.sheetnames)
rows=[]
for ws in wb.worksheets:
    it=ws.iter_rows(values_only=True); head=next(it); print("INFO head", head)
    n=0
    for row in it:
        rows.append(row); n+=1
        if n<=4: print("INFO row", row)
    print("INFO count", ws.title, n)
json.dump(None, open("/tmp/x","w"))
cols=len(rows[0])
for i in range(cols):
    vals=[r[i] for r in rows[:200000] if r[i] not in (None,"")]
    print("INFO col", i, "filled", len(vals), "distinct", len(set(map(str,vals))), collections.Counter(map(str,vals)).most_common(3))
for name in ["באר שבע","שוהם","גדרה","בית שמש","ביתר עילית","ירושלים","בני עיש","בני עי\"ש","קריית עקרון","מזכרת בתיה","מודיעין עילית","תל אביב - יפו","חיפה","פתח תקווה","ראשון לציון","עפולה","אשדוד","אשקלון","נתניה"]:
    k=sum(1 for r in rows if any(str(c).strip()==name for c in r))
    print("INFO city", name, k)
open("probe_rows.json","w").write(json.dumps([[str(c) for c in r] for r in rows if any(str(c).strip()=="באר שבע" for c in r)][:30], ensure_ascii=False))
for x in json.load(open("probe_rows.json"))[:8]: print("INFO bs", x)
