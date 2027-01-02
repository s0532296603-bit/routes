/* The route on a map. Map pictures: OpenStreetMap, needs a connection.
   With an openrouteservice key the line follows the roads; without it, it only shows the order. */

let map = null, marks = null, lines = null, me = null, whole = false;
const mapOpen = () => location.hash === "#map";

/* ---------- the line along the roads ---------- */

const ORS_LINE = "https://api.heigit.org/openrouteservice/v2/directions/driving-car/geojson";
const PER_LINE = 50;   // places in one request
let shapes = null, fetching = false, lineProblem = "";
const noRoad = new Set();   // legs the service could not route, not asked again until the next opening
const legId = (a, b) => spot(a) + ">" + spot(b);

// The road shape of each leg between these places, in one request. A stop it cannot reach fails
// the whole request, so then each half is asked by itself until the bad leg is alone.
async function askShapes(places, key) {
  const res = await fetch(ORS_LINE, { method: "POST", signal: AbortSignal.timeout(30000),
    headers: { Authorization: key, "Content-Type": "application/json" },
    body: JSON.stringify({ coordinates: places.map(p => [p[1], p[0]]), instructions: false }) });
  if (res.status === 400 || res.status === 404 || res.status === 500) {
    if (places.length === 2) return void noRoad.add(legId(...places));
    const half = Math.ceil(places.length / 2);
    await askShapes(places.slice(0, half), key);
    return askShapes(places.slice(half - 1), key);
  }
  if (!res.ok) throw new Error(res.status === 429 ? "נגמרה כרגע מכסת הבקשות" : `השירות החזיר שגיאה ${res.status}`);
  const route_ = (await res.json()).features[0], all = route_.geometry.coordinates, at = route_.properties.way_points;
  for (let i = 1; i < places.length; i++)
    shapes[legId(places[i - 1], places[i])] = all.slice(at[i - 1], at[i] + 1).map(c => [+c[1].toFixed(5), +c[0].toFixed(5)]);
}

// Fetch the legs that are not on the phone yet. Returns true when something new arrived.
async function fetchShapes(path, key) {
  const runs = [];
  for (let i = 1; i < path.length; i++) {
    const id = legId(path[i - 1], path[i]);
    if (shapes[id] || noRoad.has(id)) continue;
    const run = runs[runs.length - 1];
    if (run && run.end === i - 1 && run.places.length < PER_LINE) { run.places.push(path[i]); run.end = i; }
    else runs.push({ places: [path[i - 1], path[i]], end: i });
  }
  if (!runs.length) return false;
  try { for (const run of runs) await askShapes(run.places, key); }
  finally {
    const used = path.slice(1).map((p, i) => legId(path[i], p));   // keep only the current route
    await put("shapes", Object.fromEntries(used.filter(id => shapes[id]).map(id => [id, shapes[id]])));
  }
  return true;
}

// A solid line where the road is known, a dashed straight one where it is not.
async function drawLine(places) {
  const path = places.filter((p, i) => !i || spot(p) !== spot(places[i - 1]));
  shapes = shapes || (await get("shapes")) || {};
  const key = await get("orsKey");
  lines.clearLayers();
  let straight = 0;
  for (let i = 1; i < path.length; i++) {
    const road = shapes[legId(path[i - 1], path[i])];
    if (!road) straight++;
    L.polyline(road || [path[i - 1], path[i]], { color: "#1f5fc0", weight: road ? 5 : 3, opacity: .8, dashArray: road ? null : "6 8" }).addTo(lines);
  }
  $("lineNote").textContent = !straight ? "הקו עוקב אחרי הכבישים."
    : !key ? "הקווים ישרים ומראים רק את הסדר. לקו לפי כבישים צריך מפתח זמני נסיעה בהגדרות."
    : fetching ? "טוען את הדרך בכבישים…"
    : `בקטעים המקווקווים אין קו לפי כבישים${lineProblem ? `: ${lineProblem}` : ""}.`;
  if (!straight || !key || fetching) return;
  fetching = true; lineProblem = "";
  let arrived = false;
  try { arrived = await fetchShapes(path, key); }
  catch (e) { lineProblem = e.name === "Error" ? e.message : "אין חיבור לשירות"; arrived = true; }
  fetching = false;
  // redraw from the list as it is now; a failure is not retried until the list or the map is opened again
  if (arrived && mapOpen()) lineProblem ? drawStraightNote() : drawMap(false);
}

const drawStraightNote = () => { $("lineNote").textContent = `בקטעים המקווקווים אין קו לפי כבישים: ${lineProblem}.`; };

// The map pictures. First choice: a drawn-on-the-phone map (OpenFreeMap) with the names in Hebrew.
// If it cannot load, the ordinary OpenStreetMap pictures, with each place's local name.
const STYLE = "https://tiles.openfreemap.org/styles/liberty";
const loadScript = src => new Promise((ok, no) => {
  const s = document.createElement("script");
  s.src = src; s.onload = ok; s.onerror = () => { s.remove(); no(new Error(src)); };
  document.head.append(s);
});

function hebrewNames(style) {
  for (const layer of style.layers) {
    const field = layer.layout?.["text-field"];
    if (field && /name/.test(JSON.stringify(field)))
      layer.layout["text-field"] = ["coalesce", ["get", "name:he"], ["get", "name"]];
  }
  return style;
}

async function addBase() {
  try {
    if (!document.createElement("canvas").getContext("webgl2")) throw new Error("no WebGL");
    if (!window.maplibregl) {
      const css = document.createElement("link");
      css.rel = "stylesheet"; css.href = "maplibre-gl.css";
      document.head.append(css);
      await loadScript("maplibre-gl.js");
    }
    if (maplibregl.getRTLTextPluginStatus() === "unavailable")   // without it Hebrew is written backwards
      await maplibregl.setRTLTextPlugin(new URL("mapbox-gl-rtl-text.min.js", location.href).href, false);
    if (!L.maplibreGL) await loadScript("leaflet-maplibre-gl.js");
    const res = await fetch(STYLE, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(res.status);
    L.maplibreGL({ style: hebrewNames(await res.json()) }).addTo(map);
    map.attributionControl.addAttribution('<a href="https://openfreemap.org">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/">OpenMapTiles</a>');
  } catch (e) {
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19 }).addTo(map);
  }
}

function makeMap() {
  map = L.map("map", { zoomControl: false, maxZoom: 19 }).setView([31.9, 35], 8);
  L.control.zoom({ position: "bottomright" }).addTo(map);
  map.attributionControl.setPrefix(false);
  map.attributionControl.addAttribution('© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, © <a href="https://openrouteservice.org">openrouteservice.org</a> by HeiGIT');
  lines = L.layerGroup().addTo(map);
  marks = L.layerGroup().addTo(map);
  addBase();
}

const pin = (text, kind, next) => L.divIcon({ className: "", iconSize: [32, 32], iconAnchor: [16, 16],
  html: `<span class="pin ${kind}${next ? " next" : ""}">${text}</span>` });

function popupOf(s) {
  const box = document.createElement("div");
  box.dir = "rtl";
  const add = (tag, text) => { const e = document.createElement(tag); e.textContent = text; box.append(e); return e; };
  const address = addressText(s.street, s.num, s.city);
  add("b", address);
  if (s.name) add("div", s.name);
  if (s.note) add("div", s.note);
  const time = document.querySelector(`.eta[data-id="${s.id}"]`)?.textContent;
  if (time && !s.done) add("div", time);
  if (!s.done) {
    const links = document.createElement("div");
    navLinks(links, address, s.point, s.fixed);
    const waze = links.firstElementChild;
    waze.textContent = "נווט";
    waze.className = "nav";
    box.append(waze);
  }
  box.append(button(s.done ? "בטל נמסר" : "נמסר", async () => {
    s.done = !s.done; s.doneAt = s.done ? Date.now() : 0;
    map.closePopup();
    await saveRoute();
    renderRoute();
  }, "second"));
  return box;
}

// Draw the stops as they are on the screen now. fit: move the map, to the next stop or to the whole route.
function drawMap(fit) {
  if (!map) return;
  marks.clearLayers();
  lines.clearLayers();
  $("lineNote").textContent = "";
  const located = route.stops.filter(s => s.point), open = located.filter(s => !s.done);
  const sorted = !!route.ends && !route.review;
  const delivered = located.filter(s => s.done).sort((a, b) => (a.doneAt || 0) - (b.doneAt || 0)).pop();
  const start = sorted ? delivered?.point || route.ends.start : null, end = sorted ? route.ends.end : null;
  if (sorted && open.length) {
    drawLine([start, ...open.map(s => s.point), end].filter(Boolean));
    if (start) L.marker(start, { icon: pin("●", "start"), title: "התחלה" }).addTo(marks);
    if (end) L.marker(end, { icon: pin("■", "start"), title: "סיום" }).addTo(marks);
  }
  const numbers = stopNumbers(), next = sorted ? open[0] : null;
  for (const s of located) {
    const kind = s.done ? "done" : s.fixed ? "fixed" : s.kind, n = numbers.get(s.id);
    L.marker(s.point, { icon: pin(s.done ? "✓" : n, kind, s === next), title: addressText(s.street, s.num, s.city),
      zIndexOffset: s === next ? 2000 : s.done ? 0 : 1000 - n }).bindPopup(() => popupOf(s)).addTo(marks);
  }
  const lost = route.stops.filter(s => !s.point && !s.done).length;
  $("mapCount").textContent = (sorted ? "" : "המסלול עוד לא סודר, ולכן אין קווים.") +
    (lost === 1 ? " כתובת אחת לא אותרה ואינה על המפה." : lost ? ` ${lost} כתובות לא אותרו ואינן על המפה.` : "");
  const all = [...located.map(s => s.point), start, end].filter(Boolean);
  $("wholeRoute").hidden = !next;
  $("wholeRoute").textContent = whole ? "העצירה הבאה" : "כל המסלול";
  if (!fit || !all.length) return;
  if (next && !whole) map.setView(next.point, 16, { animate: false });
  else map.fitBounds(all, { padding: [30, 30], maxZoom: 17 });
}

function showMap() {
  if (!mapOpen()) return;
  if (!map) makeMap();
  map.invalidateSize();
  whole = false;
  drawMap(true);
}

$("showMap").onclick = () => { location.hash = "map"; };
$("wholeRoute").onclick = () => { whole = !whole; drawMap(true); };
$("closeMap").onclick = () => history.back();
$("whereAmI").onclick = async () => {
  try {
    const here = await myLocation();
    if (me) me.remove();
    me = L.circleMarker(here, { radius: 9, color: "#fff", weight: 3, fillColor: "#e0245e", fillOpacity: 1 }).addTo(map);
    map.setView(here, Math.max(map.getZoom(), 16));
  } catch (e) { $("mapCount").textContent = "לא התקבל מיקום. אשר לאפליקציה גישה למיקום."; }
};
addEventListener("hashchange", showMap);
