"use strict";
// A list of addresses in, an ordered route out. Everything stays on the phone.

// Common short names. Full names and former names come from the database.
const SHORT_CITY = { "תל אביב": "תל אביב יפו", "תא": "תל אביב יפו", "פת": "פתח תקוה", "ראשלצ": "ראשון לציון",
  "ראשון": "ראשון לציון", "בש": "באר שבע", "רג": "רמת גן", "י-ם": "ירושלים", "בב": "בני ברק" };

let cityNames = null, cityNamesFor = null;
function knownCities() {
  if (cityNamesFor !== core) {
    cityNames = new Map(); cityNamesFor = core;
    for (const c of core.cities) for (const n of c.aka || []) cityNames.set(n, c);
    for (const c of core.cities) cityNames.set(c.key, c);
    for (const [short, full] of Object.entries(SHORT_CITY)) {
      const c = cityNames.get(norm(full)) || core.cities.find(x => x.key.startsWith(norm(full)));
      if (c && !cityNames.has(norm(short))) cityNames.set(norm(short), c);
    }
  }
  return cityNames;
}

// Strips what is not part of the address: chat time stamps, phones, apartment and floor, list numbering.
function cleanLine(line) {
  return line.replace(/[\u200e\u200f\u2066-\u2069\u202a-\u202e]/g, "")
    .replace(/^\s*\[?\d{1,2}[./]\d{1,2}[./]\d{2,4},?\s+\d{1,2}:\d{2}(:\d{2})?\]?\s*(-\s*)?([^:]{1,40}:\s*)?/, "")
    .replace(/(\+972|\b0)[\d\- ]{7,11}\d\b/g, " ")
    .replace(/(^|[\s,])(דירה|דירת|קומה|מיקוד|ת\.?ד\.?|טלפון|טל[':])\s*\d+/g, "$1 ")
    .replace(/\b(\d{1,4})\.0\b(?!\.)/g, "$1")   // "5.0" from a spreadsheet is house 5, not 50
    .replace(/\b\d{5,}\b/g, " ")
    .replace(/^\s*\d{1,3}\s*[.)]\s+/, "")
    .replace(/(\d+)\s*(?:כניסה\s*([א-ו])|[-/]([א-ו])|([א-ו]))(?![א-תa-z0-9])/g, (m, n, a, b, c) => n + (a || b || c))
    .replace(/(\d+)\/\d+/g, "$1")   // 12/4: house 12, apartment 4
    .trim();
}

const isNumber = w => /^\d{1,4}[א-ו]?$/.test(w);
const strip = k => loose(k).split(" ").map(w => w.length > 2 && w[0] === "ה" ? w.slice(1) : w).sort().join(" ");

function streetForms(c) {
  if (!c.forms) {
    c.forms = new Map();
    const names = [...Object.keys(c.streets).filter(Boolean).map(k => [k, k]), ...Object.entries(c.alias || {})];
    for (const [form, key] of names) for (const f of [strip(form), loose(form)]) if (!c.forms.has(f)) c.forms.set(f, key);
    for (const [form, key] of names) c.forms.set(form, key);
  }
  return c.forms;
}

// Returns {city, street, num}; empty strings for what was not recognised.
// A list line often carries the recipient's name too: a street is taken from next to the house number.
function parseAddress(line, defaultCity) {
  const words = [], part = [];   // part[i]: which comma / dash separated piece word i came from
  cleanLine(line).split(/[,;|\t]|\s[-–]\s|:/).forEach((piece, p) => {
    const found = norm(piece).split(" ").filter(Boolean).filter((w, i, all) =>
      !/^(רחוב|רח|כתובת)$/.test(w) && !(/^(מספר|מס|בית|בניין|בנין)$/.test(w) && isNumber(all[i + 1] || "")));
    for (const w of found) { words.push(w); part.push(p); }
  });
  const cities = [], names = knownCities();
  for (let size = 4; size; size--)
    for (let i = 0; i + size <= words.length; i++) {
      const gram = words.slice(i, i + size).join(" ");
      const c = names.get(gram) || (i && /^[בל]/.test(gram) && size > 1 ? names.get(gram.slice(1)) : null);
      if (c) cities.push({ c, from: i, to: i + size });
    }
  // "תל אביב" inside "תל אביב יפו" is not a second candidate: "יפו" is not a street there.
  const whole = cities.filter(a => !cities.some(b => b.from <= a.from && b.to >= a.to && b.to - b.from > a.to - a.from));
  cities.splice(0, cities.length, ...whole);
  const fallback = names.get(norm(defaultCity || ""));
  if (fallback) cities.push({ c: fallback, from: -1, to: -1, fallback: true });

  let best = null;
  for (const city of cities) {
    const kept = words.map((w, i) => i).filter(i => i < city.from || i >= city.to);
    const rest = kept.map(i => words[i]), piece = kept.map(i => part[i]);
    // "word 12": the places a street name can end
    const numbered = rest.map((w, j) => j).filter(j => j && isNumber(rest[j]) && !isNumber(rest[j - 1]) && piece[j] === piece[j - 1]);
    const forms = streetForms(city.c);
    const own = !city.fallback && words.every((w, i) => (part[i] === part[city.from]) === (i >= city.from && i < city.to));
    const base = city.fallback ? 0 : (own ? 100 : 20) + (city.to - city.from) * 2 + city.from / 100 - (isNumber(words[city.to] || "") ? 10 : 0);
    let found = false;
    for (let size = Math.min(5, rest.length); size; size--)
      for (let i = 0; i + size <= rest.length; i++) {
        const gram = rest.slice(i, i + size).join(" ");
        const key = forms.get(gram) || forms.get(loose(gram)) || forms.get(strip(gram));
        if (!key) continue;
        const after = isNumber(rest[i + size] || ""), before = isNumber(rest[i - 1] || "");
        const score = base + 30 + size * 3 + (after ? 8 : before ? 4 : 0);
        const num = after ? rest[i + size] : before ? rest[i - 1] : rest.find(isNumber) || "";
        // next to no number, or only to an order number while "word 12" stands elsewhere: a name, not the street
        const touches = after || numbered.some(j => j >= i && j < i + size);
        if (!touches && (numbered.length || (rest.some(isNumber) && !before))) continue;
        found = true;
        if (!best || score > best.score) best = { score, city: city.c.name, street: city.c.streets[key][0], num };
      }
    if (!found) {   // unknown street: hand the words before the number to the locator, which suggests
      const at = numbered.length ? numbered[0] : rest.findIndex(isNumber);
      let from = at < 0 ? rest.length : at;
      const own = from && piece[from - 1];   // the piece just before the number
      while (from && piece[from - 1] === own) from--;
      const street = rest.slice(from, at < 0 ? rest.length : at).join(" ");
      const village = !Object.keys(city.c.streets).some(Boolean);
      if (!best || base > best.score) best = { score: base, city: city.c.name, street: village ? "" : street, num: at < 0 ? "" : rest[at] };
    }
  }
  return best ? { city: best.city, street: best.street, num: best.num } : { city: "", street: "", num: "" };
}

const meters = (a, b) => Math.hypot((a[0] - b[0]) * 111000, (a[1] - b[1]) * 94500);

// Order of the stops between a fixed start and a fixed end (either may be absent).
// Nearest neighbour, then local improvement (reversing a run, moving a short run), then many rounds
// of "shake the route and improve again", keeping the best. Works for one-way costs (A→B ≠ B→A).
function orderPoints(points, start, end, dist = meters, budget = 1500) {
  const n = points.length, S = n, E = n + 1;
  const D = costTable(points, start, end, dist);
  let seed = 12345;
  const random = k => (seed = seed * 48271 % 2147483647) % k;   // same list, same answer

  const left = points.map((p, i) => i), first = [S];
  let at = start ? S : null;
  while (left.length) {
    let best = 0;
    if (at !== null) for (let i = 1; i < left.length; i++) if (D[at][left[i]] < D[at][left[best]]) best = i;
    [at] = left.splice(best, 1);
    first.push(at);
  }
  first.push(E);
  let route = improveTour(D, first, n), length = tourCost(D, route);
  const until = Date.now() + budget;
  for (let idle = 0; n > 3 && idle < 40 * n && Date.now() < until; idle++) {
    const next = improveTour(D, kickTour(route, n, idle, random), n), l = tourCost(D, next);
    if (l < length - 1e-7) { route = next; length = l; idle = -1; }
  }
  return { order: route.slice(1, -1), length };
}

// Cost of every leg between stops, start (row n) and end (row n + 1). No start or end costs nothing.
function costTable(points, start, end, dist) {
  const n = points.length, node = i => i === n ? start : i === n + 1 ? end : points[i];
  return Array.from({ length: n + 2 }, (_, a) => Array.from({ length: n + 2 }, (_, b) =>
    a !== b && node(a) && node(b) ? dist(node(a), node(b)) : 0));
}

/* ---------- road travel times (openrouteservice, with the driver's own free key) ---------- */

const ORS = "https://api.heigit.org/openrouteservice/v2/matrix/driving-car";
const PAIRS = 3500;   // most origin × destination pairs in one request

const spot = p => p[0].toFixed(4) + "," + p[1].toFixed(4);   // about 10 m: the same building
let quota = null;   // requests left today, as the service reports

async function askMatrix(from, to, key) {
  let res;
  try {
    res = await fetch(ORS, { method: "POST", headers: { Authorization: key, "Content-Type": "application/json" },
      body: JSON.stringify({ locations: [...from, ...to].map(p => [p[1], p[0]]), sources: from.map((p, i) => i),
        destinations: to.map((p, i) => from.length + i), metrics: ["duration", "distance"] }), signal: AbortSignal.timeout(30000) });
  } catch (e) { throw new Error("אין חיבור לשירות זמני הנסיעה"); }
  if (res.status === 401 || res.status === 403) throw new Error("המפתח לא התקבל, בדוק שהעתקת אותו במלואו");
  if (res.status === 429) throw new Error("המכסה של שירות זמני הנסיעה נגמרה כרגע");
  if (!res.ok) throw new Error(`שירות זמני הנסיעה החזיר שגיאה ${res.status}`);
  const left = res.headers.get("x-ratelimit-remaining");
  if (left !== null) quota = +left;
  const data = await res.json();
  if (!data.durations || data.durations.length !== from.length) throw new Error("תשובה לא תקינה משירות זמני הנסיעה");
  return data;
}

// Times and distances for every leg the route could use. What was already received is kept on the
// phone for a month, so only new places are asked about. Only coordinates are sent.
async function roadTimes(from, to, key) {
  const month = 30 * 24 * 3600 * 1000;
  let saved = await get("times");
  if (!saved || Date.now() - saved.since > month || Object.keys(saved.pairs).length > 300000) saved = { since: Date.now(), pairs: {} };
  const unique = list => [...new Map(list.map(p => [spot(p), p])).values()];
  const sources = unique(from), targets = unique(to);
  const groups = new Map();   // sources that miss the same destinations go in one request
  for (const a of sources) {
    const need = targets.filter(b => spot(a) !== spot(b) && !saved.pairs[spot(a) + ">" + spot(b)]);
    if (!need.length) continue;
    const id = need.map(spot).join(";");
    if (!groups.has(id)) groups.set(id, { from: [], to: need });
    groups.get(id).from.push(a);
  }
  // many nearly equal groups cost more requests than one full table
  const size = (f, t) => Math.ceil(f / Math.max(1, Math.floor(PAIRS / t)));
  let jobs = [...groups.values()];
  if (jobs.length > 1) {
    const every = [...new Set(jobs.flatMap(j => j.from))], wanted = unique(jobs.flatMap(j => j.to));
    if (size(every.length, wanted.length) < jobs.reduce((n, j) => n + size(j.from.length, j.to.length), 0)) jobs = [{ from: every, to: wanted }];
  }
  let requests = 0;
  try {
    for (const job of jobs) {
      const step = Math.max(1, Math.floor(PAIRS / job.to.length));
      for (let i = 0; i < job.from.length; i += step) {
        const part = job.from.slice(i, i + step), data = await askMatrix(part, job.to, key);
        requests++;
        part.forEach((a, y) => job.to.forEach((b, x) => {
          saved.pairs[spot(a) + ">" + spot(b)] = [data.durations[y][x], data.distances?.[y]?.[x] ?? null];
        }));
      }
    }
  } finally { if (requests) await put("times", saved); }
  return { requests, leg: (a, b) => spot(a) === spot(b) ? [0, 0] : saved.pairs[spot(a) + ">" + spot(b)] || [null, null] };
}

// Order by driving time. A leg the service cannot route gets an estimate from the straight line.
async function orderByRoad(points, start, end, key) {
  const { leg, requests } = await roadTimes([start, ...points].filter(Boolean), [...points, end].filter(Boolean), key);
  const best = orderPoints(points, start, end, roadTime(leg));
  return { order: best.order, seconds: best.length, requests, ...measure([start, ...best.order.map(i => points[i]), end].filter(Boolean), leg) };
}

const roadTime = leg => (a, b) => leg(a, b)[0] ?? meters(a, b) * 1.4 / 8;   // seconds

// Road length of a path, and which places in it are reached by a leg the service could not route.
function measure(path, leg) {
  let km = 0;
  const estimated = [];   // places in the path reached by a leg the service could not route
  for (let i = 1; i < path.length; i++) {
    const metres = leg(path[i - 1], path[i])[1];
    if (metres === null) estimated.push(i);
    km += (metres ?? meters(path[i - 1], path[i]) * 1.4) / 1000;
  }
  return { km, estimated };
}

const minutes = seconds => {
  const m = Math.round(seconds / 60);
  return m < 60 ? `${m} דקות` : `${Math.floor(m / 60)} שעות ו־${m % 60} דקות`;
};

/* ---------- screen ---------- */

let route = { stops: [], city: "", start: "gps", startText: "", end: "last", endText: "", total: null };
const saveRoute = () => put("route", route);

async function resolveStop(stop, fixes) {
  const r = await locate(stop.city, stop.street, stop.num, fixes);
  stop.choose = r.choose ? { text: r.choose, names: r.names, field: r.field } : null;
  stop.kind = r.choose ? "fail" : r.kind;
  stop.label = r.choose ? r.choose : r.label;
  stop.point = r.choose ? null : r.point || null;
  stop.fixed = !!r.fix;
}

async function parseStop(stop, fixes) {
  Object.assign(stop, parseAddress(stop.text, route.city));
  if (!stop.city) Object.assign(stop, { kind: "fail", label: "לא זוהה יישוב. הוסף אותו לשורה, או כתוב יישוב ברירת מחדל.", point: null, choose: null });
  else await resolveStop(stop, fixes);
}

async function loadRoute() {
  route = { ...route, ...(await get("route")) };
  $("list").value = route.draft || "";
  $("defcity").value = route.city;
  $("start").value = route.start; $("startText").value = route.startText;
  $("end").value = route.end; $("endText").value = route.endText;
  $("listBox").open = !route.stops.length;
  $("depart").value = route.depart || "";
  $("dwell").value = route.dwell || "2";
  $("dwellOther").value = route.dwellOther || "";
  $("dwellOther").hidden = $("dwell").value !== "other";
  await refreshRoute();
}

async function refreshRoute() {
  if (!core) return;
  const fixes = await loadFixes();
  for (const s of route.stops) if (s.city) await resolveStop(s, fixes);
  await saveRoute();
  renderRoute();
}

async function addList(append = false) {
  append = append && route.stops.length > 0;
  if (!core) return message("קודם הורד את המאגר.");
  const all = $("list").value.split("\n").map(l => l.trim()).filter(Boolean);
  // chat chatter: no digit and no locality name in the line
  const lines = all.filter(l => /[א-ת]/.test(cleanLine(l)) && (/\d/.test(cleanLine(l)) || parseAddress(l, "").city));
  if (!lines.length) return message("הרשימה ריקה.");
  if (!append && route.stops.length && !confirm("להחליף את הרשימה הקיימת? סימוני ״נמסר״ יימחקו.")) return;
  route.city = $("defcity").value.trim();
  const fixes = await loadFixes();
  const already = new Set(append ? route.stops.map(s => s.text) : []);
  const fresh = lines.filter(l => !already.has(l)), added = [];
  if (!fresh.length) return message("כל הכתובות האלה כבר ברשימה.");
  if (!append) {
    route.stops = [];
    route.total = null;
    route.ends = null;
    route.depart = $("depart").value = "";
  }
  endDeep("הבדיקה נעצרה.");
  $("deepMsg").textContent = "";
  const waiting = [...(route.extras || [])];   // details from a table file, matched by the address line
  for (const [i, text] of fresh.entries()) {
    const at = waiting.findIndex(e => e.line === text);
    const { line, ...extra } = at < 0 ? {} : waiting.splice(at, 1)[0];
    const stop = { ...extra, id: Date.now() + i, text, done: false };
    stop.phone = stop.phone || phonesIn(text).join(", ");
    await parseStop(stop, fixes);
    added.push(stop);
  }
  route.draft = $("list").value = "";
  if (append && route.ends && !route.review) {   // a sorted route stays sorted
    for (const stop of added) insertStop(stop);
    await saveRoute();
    renderRoute();
    $("listBox").open = false;
    const number = s => route.stops.filter(x => x.point && !x.done).indexOf(s) + 1;
    const placed = added.filter(s => s.point), lost = added.length - placed.length;
    return message((placed.length ? `נוספו ${placed.length}, ושובצו בערך לפי קו אווירי: עצירה ${placed.map(number).join(", ")}. לסידור מדויק לחץ ״סדר מחדש״.` : "") +
      (lost === 1 ? " כתובת אחת לא אותרה, והיא בסוף הרשימה." : lost ? ` ${lost} כתובות לא אותרו, והן בסוף הרשימה.` : ""));
  }
  route.stops.push(...added);
  // what needs attention comes first: not found, then found only partly
  route.stops.sort((a, b) => rank(a) - rank(b));
  route.review = true;   // until the route is sorted
  await saveRoute();
  renderRoute();
  $("listBox").open = false;
  const count = n => route.stops.filter(s => rank(s) === n).length;
  const skipped = all.length - lines.length, repeated = lines.length - fresh.length;
  message(`${route.stops.length} כתובות. ` +
    (append ? `נוספו ${added.length}${repeated ? `, ${repeated} כבר היו ברשימה` : ""}. ` : "") +
    (count(0) + count(1) ? `${count(0)} לא נמצאו ו־${count(1)} לבדיקה. הן מופיעות ראשונות, בדוק אותן לפני הסידור.` : "כולן אותרו.") +
    (skipped ? ` ${skipped} שורות בלי מספר ובלי יישוב דולגו.` : ""));
  if (count(0) + count(1)) $("routeTools").scrollIntoView();
}

// Put a new stop where it adds the least distance to the sorted route.
function insertStop(stop) {
  const open = route.stops.filter(s => !s.done && s.point);
  if (!stop.point) return route.stops.push(stop);
  const delivered = route.stops.filter(s => s.done && s.point).pop();
  const path = [delivered ? delivered.point : route.ends.start, ...open.map(s => s.point), route.ends.end];
  const extra = i => (path[i] ? meters(path[i], stop.point) : 0) +
    (path[i + 1] ? meters(stop.point, path[i + 1]) - (path[i] ? meters(path[i], path[i + 1]) : 0) : 0);
  let best = 0;
  for (let i = 1; i <= open.length; i++) if (extra(i) < extra(best)) best = i;
  const at = best < open.length ? route.stops.indexOf(open[best])
    : open.length ? route.stops.indexOf(open[open.length - 1]) + 1 : route.stops.length;
  route.stops.forEach(s => delete s.estimatedFrom);
  route.stops.splice(at, 0, stop);
}

const rank = s => !s.point ? 0 : s.kind === "approx" && !s.fixed ? 1 : 2;

const phonesIn = text => (String(text || "").match(/(?:\+972|\b0)[\d\- ]{7,13}\d\b/g) || []).map(p => p.trim());

function recipient(s) {
  const box = document.createElement("div");
  box.className = "who";
  const add = (text, cls) => {
    if (!text) return;
    const line = document.createElement("div");
    line.className = cls; line.textContent = text;
    box.append(line);
  };
  add([s.name, s.hood && `שכונה: ${s.hood}`].filter(Boolean).join(", "), "name");
  add(s.note, "note");   // a door code must not be missed
  return box;
}

const phoneLinks = s => phonesIn(s.phone).map(phone => {
  const a = document.createElement("a");
  a.className = "nav second";
  a.href = "tel:" + phone.replace(/[^\d+]/g, "");
  a.textContent = "התקשר";
  a.title = phone;
  return a;
});

const message = text => { $("routeMsg").textContent = text; };

const myLocation = () => new Promise((ok, no) => navigator.geolocation.getCurrentPosition(
  p => ok([p.coords.latitude, p.coords.longitude]), () => no(new Error("לא התקבל מיקום. אשר גישה למיקום, או בחר ״כתובת״.")),
  { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }));

// A typed start or end: coordinates, a map link, or an address.
async function pointOf(text, what) {
  if (!text.trim()) throw new Error(`חסרה כתובת ${what}.`);
  const link = parseLocation(text);
  if (link.point) return link.point;
  const a = parseAddress(text, route.city);
  if (!a.city) throw new Error(`לא זוהה יישוב בכתובת ${what}.`);
  const r = await locate(a.city, a.street, a.num, await loadFixes());
  if (r.choose || !r.point) throw new Error(`כתובת ${what} לא אותרה.`);
  return r.point;
}

async function sortRoute(fromHere) {
  route.start = $("start").value; route.startText = $("startText").value;
  route.end = $("end").value; route.endText = $("endText").value;
  try {
    message("מסדר…");
    const start = fromHere || route.start === "gps" ? await myLocation() : await pointOf(route.startText, "ההתחלה");
    const end = route.end === "start" ? (route.start === "gps" ? (route.home || start) : await pointOf(route.startText, "ההתחלה"))
      : route.end === "address" ? await pointOf(route.endText, "הסיום") : null;
    if (!fromHere && route.start === "gps") route.home = start;
    const done = route.stops.filter(s => s.done);
    const open = route.stops.filter(s => !s.done && s.point), lost = route.stops.filter(s => !s.done && !s.point);
    if (!open.length) return message("אין עצירות מאותרות לסידור.");
    const points = open.map(s => s.point), key = await get("orsKey");
    let road = null, why = "";
    if (key) {
      message("מקבל זמני נסיעה…");
      try { road = await orderByRoad(points, start, end, key); } catch (e) { why = e.message; }
    }
    const best = road || orderPoints(points, start, end);
    const ordered = best.order.map(i => open[i]);
    const gaps = applyOrder(done, ordered, lost, start, end, road?.estimated);
    route.ends = { start, end };
    await saveRoute();
    history.replaceState(null, "", "#plan");   // the new order is shown first; driving starts from its button
    $("planBox").open = false;
    renderRoute();
    const how = road
      ? `כ־${minutes(road.seconds)} נסיעה, ${road.km.toFixed(1)} ק״מ (בלי עומסי תנועה ובלי זמן מסירה).` +
        (road.requests ? ` בקשות לשירות: ${road.requests}${quota === null ? "" : `, נותרו היום ${quota}`}.` : " בלי בקשה לשירות, הזמנים היו שמורים.")
      : `כ־${(best.length / 1000).toFixed(1)} ק״מ בקו אווירי (המרחק בכביש ארוך יותר).` + (why ? ` הסידור לא לפי כבישים: ${why}.` : "");
    message(`${open.length} עצירות סודרו, ${how}` +
            (lost.length === 1 ? " שים לב: כתובת אחת לא אותרה ואינה בסדר. היא בסוף הרשימה."
              : lost.length ? ` שים לב: ${lost.length} כתובות לא אותרו ואינן בסדר. הן בסוף הרשימה.` : "") +
            (gaps.length ? `\n⚠ ב־${gaps.length} קטעים אין דרך בנתוני שירות הניתוב. הזמן והמרחק בהם הם הערכה לפי מרחק אווירי, ולרוב נמוכים מהאמת:\n` +
              gaps.join("\n") : ""));
    // show the order; when something needs reading first, start from the message
    showOrder(lost.length || gaps.length ? "routeMsg" : "orderTitle");
  } catch (e) { message(e.message); }
}

// Put the stops in the new order. Returns the legs whose time is only an estimate, and marks them.
function applyOrder(done, ordered, lost, start, end, estimated) {
  route.review = false;
  route.stops = [...done, ...ordered, ...lost];
  route.stops.forEach(s => delete s.estimatedFrom);
  // "stop 19" is the number on the card
  const name = s => addressText(s.street, s.num, s.city);
  const before = done.filter(s => s.point).length;
  const path = [start && { label: "נקודת היציאה" }, ...ordered.map((s, k) => ({ s, label: `עצירה ${before + k + 1} (${name(s)})` })),
                end && { label: "נקודת הסיום" }].filter(Boolean);
  return (estimated || []).map(i => {
    if (path[i].s) path[i].s.estimatedFrom = path[i - 1].label;
    return `${path[i - 1].label} ← ${path[i].label}`;
  });
}

/* ---------- estimated hours ---------- */

const stopMinutes = () => Math.max(0, +($("dwell").value === "other" ? $("dwellOther").value : $("dwell").value) || 0);
const hour = t => new Date(t).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" });

// The number on a stop's plate: its place in the whole route, so it does not change after a delivery.
function stopNumbers() {
  let n = 0;
  return new Map(route.stops.filter(s => s.point).map(s => [s.id, ++n]));
}

const dayNo = t => Math.round(new Date(t).setHours(0, 0, 0, 0) / 864e5);
// A finish time, saying which day when it is not today.
function when(t) {
  const d = dayNo(t) - dayNo(Date.now());
  return d < 1 ? hour(t) : `${d === 1 ? "מחר" : d === 2 ? "מחרתיים" : `בעוד ${d} ימים`} ב־${hour(t)}`;
}

// When each open stop should be reached, in the order on screen. Uses only times already on the phone.
// After a delivery was marked, counting restarts from that door and that moment.
async function schedule() {
  const open = route.stops.filter(s => !s.done && s.point);
  if (!route.ends || !open.length) return null;
  const saved = (await get("times"))?.pairs || {};
  const leg = (a, b) => {
    if (!a || spot(a) === spot(b)) return { sec: 0, m: 0 };
    const pair = saved[spot(a) + ">" + spot(b)], air = meters(a, b) * 1.4;
    return { sec: pair?.[0] ?? air / 8, m: pair?.[1] ?? air, rough: pair?.[0] == null };
  };
  const done = route.stops.filter(s => s.done && s.point && Date.now() - s.doneAt < 48 * 3600 * 1000).sort((a, b) => a.doneAt - b.doneAt);
  const last = done.filter(s => Date.now() - s.doneAt < 12 * 3600 * 1000).pop();
  let from = last ? last.point : route.ends.start, t = Date.now();
  if (last) t = last.doneAt;
  else if (route.depart) t = new Date().setHours(...route.depart.split(":").map(Number), 0, 0);
  const day1 = dayNo(done.length ? done[0].doneAt : t);
  const rows = new Map(), days = [];
  const dayOf = time => {
    const no = Math.max(1, dayNo(time) - day1 + 1);
    let d = days.find(x => x.no === no);
    if (!d) days.push(d = { no, stops: 0, drive: 0, end: time });
    return d;
  };
  open.forEach((s, i) => {
    const way = leg(from, s.point);
    t += way.sec * 1000;
    if (last && !i) t = Math.max(t, Date.now());   // the next door cannot be in the past
    const day = dayOf(t);
    rows.set(s.id, { ...way, arrive: t, day: day.no, fromStart: !last && !i });
    day.stops++;
    day.drive += way.sec;
    t += stopMinutes() * 60000;
    day.end = t;
    from = s.point;
  });
  if (route.ends.end) {
    const way = leg(from, route.ends.end), day = days[days.length - 1];
    t += way.sec * 1000;
    day.drive += way.sec;
    day.end = t;
  }
  return { rows, days, end: t };
}

async function showTimes() {
  const plan = await schedule();
  const lost = route.stops.filter(s => !s.done && !s.point).length;
  for (const el of document.querySelectorAll(".eta")) {
    const row = plan?.rows.get(+el.dataset.id);
    el.textContent = row ? `הגעה ${hour(row.arrive)}` : "";
  }
  $("finish").textContent = plan ? `סיום משוער ${when(plan.end)}` + (lost ? ` (בלי ${lost === 1 ? "כתובת אחת שלא אותרה" : `${lost} כתובות שלא אותרו`})` : "") : "";

  // a route that runs past midnight: a heading where each day begins, and a line for each day
  document.querySelectorAll(".daymark").forEach(e => e.remove());
  const box = $("days"), many = plan && plan.days.length > 1;
  box.textContent = "";
  if (many) {
    const clock = sec => { const m = Math.round(sec / 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`; };
    for (const d of plan.days) {
      const line = document.createElement("div");
      line.textContent = `יום ${d.no}: ${d.stops === 1 ? "עצירה אחת" : `${d.stops} עצירות`}, ${clock(d.drive)} שעות נהיגה, סיום ${hour(d.end)}`;
      box.append(line);
    }
    let shown = 0;
    for (const card of document.querySelectorAll("#stops .stop")) {
      const row = plan.rows.get(+card.dataset.id);
      if (!row || row.day === shown) continue;
      shown = row.day;
      const title = document.createElement("h3");
      title.className = "daymark";
      title.textContent = `יום ${shown}`;
      card.before(title);
    }
  }

  const minute = stopMinutes();
  $("planLine").textContent = [route.depart ? `יציאה ${route.depart}` : "יציאה עכשיו",
    route.stops.length === 1 ? "עצירה אחת" : `${route.stops.length} עצירות`,
    minute === 1 ? "דקה לעצירה" : `${minute} דקות לעצירה`, plan && `סיום ${when(plan.end)}`].filter(Boolean).join(", ");
  if (typeof paintDrive === "function") paintDrive(plan);
}

function timingChanged() {
  route.depart = $("depart").value;
  route.dwell = $("dwell").value;
  route.dwellOther = $("dwellOther").value;
  $("dwellOther").hidden = route.dwell !== "other";
  saveRoute();
  showTimes();
}
for (const id of ["depart", "dwell", "dwellOther"]) $(id).oninput = timingChanged;
setInterval(showTimes, 60000);
document.addEventListener("visibilitychange", () => document.hidden || showTimes());

/* ---------- deep check: a long search in the background, starting from the current order ---------- */

let deep = null;   // the running check

function endDeep(text) {
  if (!deep) return;
  deep.worker.terminate();
  deep.lock?.release().catch(() => {});
  clearInterval(deep.timer);
  deep = null;
  $("dockDeep").classList.remove("on");
  $("deep").textContent = "בדיקה מעמיקה";
  if (text) $("deepMsg").textContent = text;
}

async function deepCheck() {
  if (deep) return endDeep(deep.summary() + " הבדיקה נעצרה.");
  const say = text => { $("deepMsg").textContent = text; };
  try {
    const open = route.stops.filter(s => !s.done && s.point);
    if (!route.ends || open.length < 2) return say("קודם לחץ ״סדר מסלול״.");
    const done = route.stops.filter(s => s.done), lost = route.stops.filter(s => !s.done && !s.point);
    const delivered = done.filter(s => s.point).pop();
    const start = delivered ? delivered.point : route.ends.start, end = route.ends.end;
    const points = open.map(s => s.point), n = points.length;
    say("מכין את הבדיקה…");
    let leg = null, note = "";
    const key = await get("orsKey");
    if (key) {
      try { ({ leg } = await roadTimes([start, ...points].filter(Boolean), [...points, end].filter(Boolean), key)); }
      catch (e) { note = ` (לפי קו אווירי: ${e.message})`; }
    }
    const D = costTable(points, start, end, leg ? roadTime(leg) : meters);
    const first = [n, ...points.map((p, i) => i), n + 1], before = tourCost(D, first);
    const limit = +$("deepTime").value * 60000, began = Date.now();
    const amount = v => leg ? minutes(v) : `${(v / 1000).toFixed(1)} ק״מ`;
    const ids = list => list.map(s => `${s.id}:${s.done}:${s.point}`).join("|");
    let length = before, found = began, shown = ids(route.stops), busy = Promise.resolve();
    const clock = ms => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
    const summary = () => (before - length >= (leg ? 30 : 50)
      ? `נמצא מסלול קצר ב־${amount(before - length)}${leg ? " נסיעה" : ""}. עכשיו: ${amount(length)}.`
      : `לא נמצא שיפור של ממש. המסלול: ${amount(length)}.`) + note;
    const worker = new Worker("deep.js");
    deep = { worker, summary, timer: setInterval(() => say(
      `בודק… ${clock(Date.now() - began)} מתוך ${clock(limit)}. ${summary()} שיפור אחרון לפני ${clock(Date.now() - found)}.`), 1000) };
    worker.onerror = () => endDeep("הבדיקה נכשלה. המסלול נשאר כפי שהיה.");
    worker.onmessage = ({ data }) => {
      if (ids(route.stops) !== shown) return endDeep("הרשימה השתנתה, ולכן הבדיקה נעצרה.");
      if (data.better) {
        length = data.length; found = Date.now();
        const ordered = data.order.map(i => open[i]);
        const path = [start, ...ordered.map(s => s.point), end].filter(Boolean);
        applyOrder(done, ordered, lost, start, end, leg ? measure(path, leg).estimated : []);
        shown = ids(route.stops);
        busy = saveRoute().then(renderRoute);
      }
      if (data.done) busy.then(() => endDeep(summary() + " הבדיקה הסתיימה."));
    };
    worker.postMessage({ D, n, first, ms: limit });
    $("deep").textContent = "עצור ושמור את הטוב ביותר";
    $("dockDeep").classList.add("on");
    navigator.wakeLock?.request("screen").then(lock => { if (deep) deep.lock = lock; else lock.release(); }).catch(() => {});
  } catch (e) { endDeep(); say(e.message); }
}

const openCards = new Set(), openMore = new Set();   // cards and "more" parts left open

const isRough = s => s.kind === "approx" && !s.fixed;
// the explanation of how a location was found, without the coordinates
const plainLabel = label => (label || "").replace(/[:,]?\s*[\u2066-\u2069\u200e\u200f\u202a-\u202e]*-?\d{2}\.\d+,\s*-?\d{2}\.\d+[\u2066-\u2069\u200e\u200f\u202a-\u202e]*/g, "");

// The main navigation link of a stop (Waze), and the other ways to navigate.
function stopLinks(s) {
  const links = document.createElement("div");
  if (!s.done && s.city) navLinks(links, addressText(s.street, s.num, s.city), s.point, s.fixed);
  const main = links.firstElementChild;
  if (main) { main.title = main.textContent; main.textContent = "נווט"; main.className = "nav"; main.remove(); }
  links.querySelectorAll("a").forEach(a => a.className = "nav second");
  return { main, links };
}

async function setDone(s, done) {
  s.done = done;
  s.doneAt = done ? Date.now() : 0;
  await saveRoute();
  renderRoute();
}

function renderRoute() {
  const box = $("stops");
  box.textContent = "";
  $("routeTools").hidden = !route.stops.length;
  $("deepBox").hidden = $("dockDeep").hidden = $("clear").hidden = !route.stops.length;
  $("append").hidden = !route.stops.length;
  $("addList").textContent = route.stops.length ? "החלף את הרשימה" : "אתר את הכתובות";
  $("addList").className = route.stops.length ? "second" : "";
  $("listTitle").textContent = route.stops.length ? "הוספת כתובות" : "רשימת הכתובות";
  const delivered = route.stops.filter(s => s.done).length;
  $("count").textContent = `נמסרו ${delivered} מתוך ${route.stops.length}`;
  $("delivered").value = route.stops.length ? delivered / route.stops.length : 0;
  if (route.review) route.stops.sort((a, b) => rank(a) - rank(b));   // a fixed one moves to its new group
  const numbers = stopNumbers();
  let next = !route.review, group = null;
  route.stops.forEach((s, i) => {
    if (route.review && rank(s) !== group) {   // a heading over each group, before the first sort
      group = rank(s);
      const title = document.createElement("h3");
      title.textContent = `${["לא נמצאו", "נמצאו חלקית, לבדיקה", "נמצאו"][group]} (${route.stops.filter(x => rank(x) === group).length})`;
      box.append(title);
    }
    const card = document.createElement("div");
    card.className = `stop ${s.done ? "done" : s.fixed && s.point ? "fixed" : s.kind}${openCards.has(s.id) ? " open" : ""}`;
    card.dataset.id = s.id;
    if (!s.done && s.point && next) { card.classList.add("next"); next = false; }
    const change = async fn => { fn(); await saveRoute(); renderRoute(); };

    // closed card: number, address, hour, navigate
    const head = document.createElement("div"), plate = document.createElement("span"), title = document.createElement("div");
    head.className = "head";
    head.tabIndex = 0;
    head.setAttribute("role", "button");
    head.setAttribute("aria-expanded", openCards.has(s.id));
    plate.className = "plate";
    plate.title = s.done ? "נמסר" : s.fixed && s.point ? "אימתת בעצמך" : s.kind === "ok" ? "נמצא במאגר" : s.kind === "approx" ? "מקורב" : "לא אותר";
    plate.textContent = s.done ? "✓" : s.point ? numbers.get(s.id) : "✗";
    title.className = "title";
    const known = s.city && (s.point || s.choose);   // not located: show the line as it was written
    title.textContent = known ? addressText(s.street, s.num, s.city) : s.text;
    const meta = document.createElement("div");
    meta.className = "meta";
    const add = (parent, tag, cls, text) => { const e = document.createElement(tag); e.className = cls; if (text) e.textContent = text; parent.append(e); return e; };
    if (!s.done && s.point) add(meta, "span", "eta").dataset.id = s.id;
    if (!s.done && !s.point) add(meta, "span", "tag fail", "לא אותר");
    else if (!s.done && isRough(s)) add(meta, "span", "tag", "מקורב");
    title.append(meta);
    head.append(plate, title);
    const { main, links } = stopLinks(s);
    if (main) head.append(main);
    const toggle = () => {
      const open = card.classList.toggle("open");
      head.setAttribute("aria-expanded", open);
      open ? openCards.add(s.id) : openCards.delete(s.id);
    };
    head.onclick = e => { if (!e.target.closest("a")) toggle(); };
    head.onkeydown = e => { if (e.target === head && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); toggle(); } };

    // open card
    const body = document.createElement("div");
    body.className = "body";
    body.append(recipient(s));
    if (!s.done && s.choose) {
      add(body, "p", "why", s.label);
      for (const name of s.choose.names.slice(0, 8))
        body.append(button(name, async () => {
          s[s.choose.field] = name;
          await resolveStop(s, await loadFixes());
          await change(() => {});
        }, "second small"));
    }
    const doing = document.createElement("div");
    doing.className = "row";
    doing.append(button(s.done ? "בטל נמסר" : "נמסר", () => setDone(s, !s.done), s.done ? "second" : ""));
    if (!s.done) doing.append(...phoneLinks(s));
    body.append(doing);

    const more = document.createElement("details");
    more.className = "more";
    more.open = openMore.has(s.id);
    more.ontoggle = () => more.open ? openMore.add(s.id) : openMore.delete(s.id);
    const summary = document.createElement("summary"), info = document.createElement("small");
    summary.textContent = "עוד";
    info.textContent = [!s.choose && plainLabel(s.label), `במקור: ${s.text}`, s.phone && `טלפון: ${s.phone}`,
      s.estimatedFrom && !s.done && `⚠ זמן הנסיעה מ${s.estimatedFrom} אל כאן הוא הערכה בלבד.`].filter(Boolean).join("\n");
    const row = document.createElement("div");
    row.className = "row";
    if (!s.done) {
      const move = d => change(() => {
        route.review = false;   // an order set by hand stays
        route.stops.splice(i + d, 0, ...route.stops.splice(i, 1));
        route.stops.forEach(x => delete x.estimatedFrom);
      });
      const edit = button("ערוך כתובת", async () => {
        const text = prompt("תקן את הכתובת:", s.text);
        if (!text) return;
        s.text = text;
        await parseStop(s, await loadFixes());
        await change(() => {});
      }, "second");
      const place = button("תקן מיקום", () => {
        $("single").open = true;
        $("deepBox").open = false;
        $("city").value = s.city || ""; $("street").value = s.street || ""; $("num").value = s.num || "";
        lookup();
      }, "second");
      row.append(button("▲", () => i && move(-1), "second"), button("▼", () => i < route.stops.length - 1 && move(1), "second"));
      // on a card that needs attention the two ways to fix it are in sight, not under "more"
      if (rank(s) < 2) {
        const fix = document.createElement("div");
        fix.className = "row";
        fix.append(edit, place);
        body.append(fix);
      } else row.append(edit, place);
    }
    row.append(button("הסר", () => confirm("להסיר את העצירה?") && change(() => route.stops.splice(i, 1)), "second"));
    more.append(summary, info, links, row);
    body.append(more);
    card.append(head, body);
    box.append(card);
  });
  if (typeof showView === "function") showView();
  showTimes().then(() => { if (typeof drawMap === "function" && mapOpen()) drawMap(false); });
}

$("addList").onclick = () => addList(false);
$("append").onclick = () => addList(true);
$("sort").onclick = () => { endDeep("הבדיקה נעצרה."); sortRoute(false); };
$("resort").onclick = () => { endDeep("הבדיקה נעצרה."); sortRoute(true); };
$("deep").onclick = deepCheck;
$("clear").onclick = async () => {
  if (!confirm("למחוק את כל הרשימה?")) return;
  route.stops = []; route.extras = []; route.draft = ""; route.total = null; route.home = null; route.ends = null; route.depart = $("depart").value = ""; endDeep(); $("deepMsg").textContent = ""; $("list").value = ""; $("columns").textContent = "";
  await saveRoute(); renderRoute(); message("");
  $("listBox").open = true;
};
$("list").oninput = () => { route.draft = $("list").value; saveRoute(); };
// A table file: show which columns were taken, and let them be changed. The choice is remembered.
function showColumns(rows, map) {
  const box = $("columns");
  box.textContent = "";
  const titles = map.head < 0 ? [] : rows[map.head];
  const example = rows[map.head + 1] || [];
  const width = Math.max(...rows.slice(0, 60).map(r => r.length));
  const fill = () => {
    const entries = entriesFrom(rows, map), lines = entries.map(e => e.line);
    route.extras = entries;
    $("list").value = lines.join("\n");
    $("list").oninput();
    message(`${lines.length} שורות. בדוק שהעמודות נכונות ושהשורות נראות כמו כתובות, ואז לחץ ״אתר את הכתובות״.`);
  };
  for (const [key, text] of [["street", "עמודת רחוב או כתובת"], ["num", "עמודת מספר בית (אם נפרד)"], ["city", "עמודת יישוב (אם נפרד)"],
      ["name", "עמודת שם"], ["phone", "עמודת טלפון"], ["note", "עמודת הערות"], ["hood", "עמודת שכונה"]]) {
    const label = document.createElement("label"), select = document.createElement("select");
    select.dataset.column = key;
    select.append(new Option("— אין —", -1));
    for (let i = 0; i < width; i++)
      select.append(new Option(`${titles[i] || "עמודה " + (i + 1)}${example[i] ? " (" + example[i].slice(0, 25) + ")" : ""}`, i));
    select.value = map[key];
    select.onchange = () => {
      map[key] = +select.value;
      route.columns = { ...route.columns, [titles.join("|") || width]: { ...map } };
      fill();
    };
    label.append(text, select);
    box.append(label);
  }
  fill();
}

$("file").onchange = async e => {
  const file = e.target.files[0];
  if (!file) return;
  $("columns").textContent = "";
  route.extras = [];
  message("קורא את הקובץ…");
  try {
    if (!core) throw new Error("קודם הורד את המאגר.");
    const { lines, rows, note } = await readAddressFile(file);
    if (rows) {
      if (!rows.length) throw new Error("הקובץ ריק.");
      let map = guessColumns(rows, $("defcity").value);
      const titles = map.head < 0 ? [] : rows[map.head];
      map = { ...map, ...(route.columns || {})[titles.join("|") || Math.max(...rows.slice(0, 60).map(r => r.length))] };
      showColumns(rows, map);
      if (note) message($("routeMsg").textContent + " " + note);
    } else {
      $("list").value = lines.join("\n");
      $("list").oninput();
      message(`נקראו ${lines.length} שורות.${note ? " " + note : ""} עבור עליהן ולחץ ״אתר את הכתובות״.`);
    }
  } catch (err) { message("לא הצלחתי לקרוא את הקובץ: " + err.message); }
  e.target.value = "";
};
const showKeyState = async () => {
  $("keyState").textContent = await get("orsKey") ? "מפתח שמור. הסידור לפי זמני נסיעה." : "אין מפתח. הסידור לפי מרחק אווירי.";
};
$("saveKey").onclick = async () => {
  const key = $("orsKey").value.trim();
  if (!key) return;
  $("keyState").textContent = "בודק את המפתח…";
  try {
    await askMatrix([[32.0853, 34.7818]], [[32.0684, 34.7647]], key);
    await put("orsKey", key);
    $("orsKey").value = "";
    await showKeyState();
  } catch (e) { $("keyState").textContent = e.message + ". המפתח לא נשמר."; }
};
$("dropKey").onclick = async () => { await put("orsKey", ""); await showKeyState(); };
showKeyState();
if (core) loadRoute();
