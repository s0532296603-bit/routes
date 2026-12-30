"""Municipal address point layers (public ArcGIS services). No explicit license is published for most."""
import json, re, time, concurrent.futures, urllib.request, urllib.parse

A = "https://services%s.arcgis.com/%s/arcgis/rest/services/%s"
# (label, layer URL, city or city field, street field, number fields)   street None: "street number" text
LAYERS = [
    ("tel-aviv", "https://gisn.tel-aviv.gov.il/arcgis/rest/services/IView2/MapServer/389", "תל אביב - יפו", "t_rechov", ["t_bayit_veknisa"]),
    ("haifa", "https://gisserver.haifa.muni.il/arcgiswebadaptor/rest/services/PublicSite/Haifa_Stat_Public/MapServer/0", "חיפה", "STREET_NAM", ["BLDG_NUM", "BLDG_LETTE"]),
    ("petah-tikva", A % (9, "tfeLX7LFVABzD11G", "AGOL_AI/FeatureServer/0"), "פתח תקווה", "STREET_NAMe", ["HouseNumer", "Entrance"]),
    ("holon", A % (2, "cjDo9oPmimdHxumn", "holon/FeatureServer/0"), "חולון", "STREET_NAM", ["HOUSE"]),
    ("ramat-gan", A % (8, "MdnyDq2GlaTWezhQ", "H_num1/FeatureServer/0"), "רמת גן", "STREET_NAM", ["num_lett"]),
    ("herzliya", A % (3, "9qGhZGtb39XMVQyR", "street_house/FeatureServer/2"), "הרצליה", "street_nam", ["BLDG_NUM"]),
    ("rishon", A % (9, "s6hDn3tMiljsjTFA", "house_num/FeatureServer/0"), "ראשון לציון", "Street_Nam", ["HOUSE"]),
    ("modiin-illit", A % (8, "Fq82oUDJGykXC54L", "moi_address_010123/FeatureServer/0"), "מודיעין עילית", "STREET_NAM", ["HOUSE_NUM", "HOUSE_LETT"]),
    ("harish", A % (5, "4GxvX8zjsGgYi1FH", "hrs_general_address_VIEW_ONLY_FullAddress/FeatureServer/0"), "חריש", None, ["AddressString2"]),
    ("kfar-yona", A % (8, "2wOxeFVDLd1CVcYN", "Reka_HouseNum_PsoletBeytit/FeatureServer/0"), "כפר יונה", None, ["fulladrerss"]),
    ("or-akiva", A % (9, "kStxd97qYN1pEumt", "Streets/FeatureServer/0"), "אור עקיבא", "StreetName", ["HouseNo"]),
    ("yehud", "https://services-ap1.arcgis.com/Hd4dZeYsuGvzfTDD/arcgis/rest/services/Map_WFL1/FeatureServer/68", "יהוד מונוסון", "STR_NAME", ["HOUSE_NUM", "ENTRY_LETR"]),
    ("binyamin", A % (3, "bpRpraFTxxp2yp0a", "GEN_AGOL/FeatureServer/1"), "@YISHUV_NAM", "STR_NAME", ["HOUSE_NO"]),
    ("carmiel", "https://services-eu1.arcgis.com/fMmmWYS9vQDdl2iD/arcgis/rest/services/beithakerem_GIS_WFL1/FeatureServer/1", "@SETL_NAME", "STR_NAME", ["HOUSE_NUM", "ENTRY_LETR"]),
    ("emek-yizrael", A % (7, "1ptlMSlFOlAMxpnz", "General/FeatureServer/19"), "@SETL_NAME", "STR_NAME", ["HOUSE_NUM", "ENTRY_LETR"]),
]

def parse(label, city, street_field, number_fields, feature):
    a, g = feature.get("attributes") or {}, feature.get("geometry") or {}
    text = lambda f: str(a.get(f) if a.get(f) is not None else "").strip()
    if city.startswith("@"): city = text(city[1:])
    num = "".join(text(f) for f in number_fields)
    if street_field: street = text(street_field)
    else:
        m = re.match(r"^(.*?\D)\s+(\d+[א-ת]?)$", num)
        street, num = (m.group(1).strip(), m.group(2)) if m else ("", "")
    num = num.replace(" ", "")
    lat, lon = g.get("y"), g.get("x")
    # number "0" is the municipality's point for the street itself, with no house
    if city and street and re.match(r"^([1-9]|0$)", num) and lat and lon and 29 < lat < 34 and 34 < lon < 36:
        return [city, street, num, lat, lon, label]

def query(url, **params):
    body = urllib.parse.urlencode({**params, "f": "json"}).encode()   # POST: long id lists
    r = urllib.request.Request(url + "/query", data=body, headers={"User-Agent": "routes-address-build"})
    d = json.load(urllib.request.urlopen(r, timeout=60))
    if "error" in d: raise RuntimeError(d["error"])
    return d

def read_layer(label, url, city, street, numbers):
    """Fetch by object id: works on servers without paging, and cannot loop."""
    deadline = time.time() + 1200
    ids = sorted(query(url, where="1=1", returnIdsOnly="true").get("objectIds") or [])
    out = {}
    for i in range(0, len(ids), 500):
        if time.time() > deadline: raise RuntimeError("time limit")   # no partial layers
        d = query(url, objectIds=",".join(map(str, ids[i:i+500])), outFields="*", outSR=4326)
        for f in d.get("features") or []:
            row = parse(label, city, street, numbers, f)
            if row: out.setdefault(tuple(row[:3]), row)
    return list(out.values())

def read_all():
    rows = []
    with concurrent.futures.ThreadPoolExecutor(8) as pool:
        jobs = [(layer[0], pool.submit(read_layer, *layer)) for layer in LAYERS]
        for label, job in jobs:
            try:
                got = job.result()
                print("MUNI", label, len(got), flush=True); rows += got
            except Exception as e:
                print("WARNING: municipal layer failed:", label, str(e)[:200], flush=True)
    return rows
