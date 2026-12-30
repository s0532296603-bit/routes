"""Municipal address point layers (public ArcGIS services). No explicit license is published for most."""
import json, re, urllib.request, urllib.parse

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
    if city and street and re.match(r"^[1-9]\d*", num) and lat and lon and 29 < lat < 34 and 34 < lon < 36:
        return [city, street, num, lat, lon, label]

def query(url, offset):
    q = urllib.parse.urlencode({"where": "1=1", "outFields": "*", "outSR": 4326, "f": "json",
                                "resultOffset": offset, "resultRecordCount": 1000})
    r = urllib.request.Request(url + "/query?" + q, headers={"User-Agent": "routes-address-build"})
    d = json.load(urllib.request.urlopen(r, timeout=120))
    if "error" in d: raise RuntimeError(d["error"])
    return d

def read_layer(label, url, city, street, numbers):
    out, offset = {}, 0
    while True:
        d = query(url, offset)
        features = d.get("features") or []
        for f in features:
            row = parse(label, city, street, numbers, f)
            if row: out.setdefault(tuple(row[:3]), row)
        offset += len(features)
        if not features or not d.get("exceededTransferLimit"): return list(out.values())

def read_all():
    rows = []
    for layer in LAYERS:
        try:
            got = read_layer(*layer)
            print("MUNI", layer[0], len(got)); rows += got
        except Exception as e:
            print("WARNING: municipal layer failed:", layer[0], str(e)[:200])
    return rows
