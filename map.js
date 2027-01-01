/* The route on a map. Map pictures: OpenStreetMap, needs a connection.
   The lines only show the order of the stops, they do not follow the roads. */

let map = null, marks = null, me = null, fitted = false;
const mapOpen = () => location.hash === "#map";

function makeMap() {
  map = L.map("map", { zoomControl: false }).setView([31.9, 35], 8);
  L.control.zoom({ position: "bottomright" }).addTo(map);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
  map.attributionControl.setPrefix(false);
  marks = L.layerGroup().addTo(map);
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

// Draw the stops as they are on the screen now. fit: move the map so that all of them show.
function drawMap(fit) {
  if (!map) return;
  marks.clearLayers();
  const located = route.stops.filter(s => s.point), open = located.filter(s => !s.done);
  const sorted = !!route.ends && !route.review;
  const delivered = located.filter(s => s.done).sort((a, b) => (a.doneAt || 0) - (b.doneAt || 0)).pop();
  const start = sorted ? delivered?.point || route.ends.start : null, end = sorted ? route.ends.end : null;
  if (sorted && open.length) {
    L.polyline([start, ...open.map(s => s.point), end].filter(Boolean), { color: "#1f5fc0", weight: 4, opacity: .75 }).addTo(marks);
    if (start) L.marker(start, { icon: pin("●", "start"), title: "התחלה" }).addTo(marks);
    if (end) L.marker(end, { icon: pin("■", "start"), title: "סיום" }).addTo(marks);
  }
  let number = 0;
  for (const s of located) {
    const kind = s.done ? "done" : s.fixed ? "fixed" : s.kind, n = s.done ? "✓" : ++number;
    L.marker(s.point, { icon: pin(n, kind, sorted && n === 1), title: addressText(s.street, s.num, s.city),
      zIndexOffset: s.done ? 0 : 1000 - number }).bindPopup(() => popupOf(s)).addTo(marks);
  }
  const lost = route.stops.filter(s => !s.point && !s.done).length;
  $("mapNote").textContent = (sorted ? "הקווים מראים את סדר העצירות, לא את הדרך בכביש." : "המסלול עוד לא סודר, ולכן אין קווים.") +
    (lost === 1 ? " כתובת אחת לא אותרה ואינה על המפה." : lost ? ` ${lost} כתובות לא אותרו ואינן על המפה.` : "");
  const all = [...located.map(s => s.point), start, end].filter(Boolean);
  if ((fit || !fitted) && all.length) { map.fitBounds(all, { padding: [30, 30], maxZoom: 17 }); fitted = true; }
}

function showMap() {
  if (!mapOpen()) return;
  if (!map) makeMap();
  map.invalidateSize();
  drawMap(true);
}

$("showMap").onclick = () => { location.hash = "map"; };
$("closeMap").onclick = () => history.back();
$("whereAmI").onclick = async () => {
  try {
    const here = await myLocation();
    if (me) me.remove();
    me = L.circleMarker(here, { radius: 9, color: "#fff", weight: 3, fillColor: "#e0245e", fillOpacity: 1 }).addTo(map);
    map.setView(here, Math.max(map.getZoom(), 16));
  } catch (e) { $("mapNote").textContent = "לא התקבל מיקום. אשר לאפליקציה גישה למיקום."; }
};
addEventListener("hashchange", showMap);
