"use strict";
const $ = id => document.getElementById(id);
const norm = s => (s || "").replace(/["'`׳״.]/g, "").replace(/[-־–,()]/g, " ").split(/\s+/).filter(Boolean).join(" ")
  .replace(/^(רחוב|רח) /, "").replace(/יי/g, "י").replace(/וו/g, "ו").toLowerCase();
const loose = k => { k = k.replace(/^(שדרות|שד|דרך|סמטת|סמטה|סמ|שביל) /, ""); return k.length > 3 && k[0] === "ה" ? k.slice(1) : k; };
const ltr = s => "\u2066" + s + "\u2069";   // keeps "lat, lon" in order inside Hebrew text
let core = null;

const db = () => new Promise((ok, no) => {
  const r = indexedDB.open("routes", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("files");
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
async function store(mode, fn) {
  const d = await db();
  return new Promise((ok, no) => {
    const t = d.transaction("files", mode), req = fn(t.objectStore("files"));
    t.oncomplete = () => ok(req && req.result); t.onerror = t.onabort = () => no(t.error);
  });
}
const get = k => store("readonly", s => s.get(k));
const put = (k, v) => store("readwrite", s => s.put(v, k));
async function unpack(buf) {
  let bytes = new Uint8Array(buf);
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {   // some servers already decompress
    const st = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    return JSON.parse(await new Response(st).text());
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function refresh() {
  const m = await get("manifest");
  document.body.classList.toggle("has-db", !!m);
  $("dbBox").open = !m;
  if (m) $("closeSettings").after($("dbBox"));
  else document.querySelector("header").after($("dbBox"));
  if (!m) { $("status").textContent = "המאגר עוד לא הורד."; return; }
  $("dl").textContent = "הורד מחדש את המאגר";
  core = await unpack(await get(m.version + "/core.gz"));
  houseCache.clear();
  $("status").textContent = `מאגר ${m.version}: ${(m.bytes / 1e6).toFixed(1)}MB, ${m.points.toLocaleString("he")} מספרי בית, ${m.cities.toLocaleString("he")} יישובים.`;
  $("bar").value = 1;
  if (typeof loadRoute === "function") await loadRoute();
}

async function download() {
  $("dl").disabled = true;
  document.body.classList.add("loading");
  const started = performance.now();
  try {
    if (navigator.storage && navigator.storage.persist) await navigator.storage.persist();
    const m = await (await fetch("db/manifest.json", { cache: "no-store" })).json();
    for (let i = 0; i < m.files.length; i += 8) {
      await Promise.all(m.files.slice(i, i + 8).map(async f => {
        const r = await fetch("db/" + f + "?v=" + m.version);
        if (!r.ok) throw new Error(f + " " + r.status);
        await put(m.version + "/" + f, await r.arrayBuffer());
      }));
      $("bar").value = Math.min(1, (i + 8) / m.files.length);
      $("status").textContent = "מוריד…";
    }
    await put("manifest", m);   // written last: a partial download never replaces a full one
    const keys = await store("readonly", s => s.getAllKeys());
    for (const k of keys) if (!["manifest", "fixes", "route", "orsKey", "times", "fixStamps", "ghToken", "shapes"].includes(k) && !k.startsWith(m.version + "/")) await store("readwrite", s => s.delete(k));
    await refresh();
    $("update").hidden = true;
    $("out").textContent = `ההורדה נמשכה ${((performance.now() - started) / 1000).toFixed(1)} שניות.`;
  } catch (e) {
    $("status").textContent = "ההורדה נכשלה: " + e.message + ". נסה שוב.";
  }
  $("dl").disabled = false;
  document.body.classList.remove("loading");
}

// A notice when the site has address data at least a week newer than the phone's.
// Every build gets a new version, so a smaller difference is not worth a download.
let later = false;   // "not now" holds until the app is opened again
const dayOf = version => Date.parse(version.slice(0, 10));
async function checkUpdate() {
  const mine = await get("manifest");
  if (!mine || later || document.body.classList.contains("loading")) return;
  let m;
  try { m = await (await fetch("db/manifest.json", { cache: "no-store", signal: AbortSignal.timeout(15000) })).json(); }
  catch (e) { return; }   // no reception: ask again next time
  const old = dayOf(m.version) - dayOf(mine.version) >= 6 * 24 * 3600 * 1000;
  $("update").hidden = !old;
  if (old) $("updateText").textContent = `יש מאגר כתובות מעודכן מ־${new Date(dayOf(m.version)).toLocaleDateString("he-IL")}. ` +
    `שלך מ־${new Date(dayOf(mine.version)).toLocaleDateString("he-IL")}. ההורדה ${(m.bytes / 1e6).toFixed(0)}MB, והתיקונים שלך נשמרים.`;
}

async function updateNow() {
  const before = (await get("manifest"))?.version;
  $("updateNow").disabled = $("updateLater").disabled = true;
  $("updateText").textContent = "מוריד את המאגר המעודכן…";
  await download();
  $("updateNow").disabled = $("updateLater").disabled = false;
  if ((await get("manifest"))?.version !== before) $("update").hidden = true;
  else $("updateText").textContent = $("status").textContent;   // why it failed
}

// "97 כניסה ב", "97-ב", "97B" and "97ב" are the same house number.
const houseKey = h => String(h).replace(/כניסה/g, "").replace(/[\s'"`׳״]/g, "").replace(/[-/](?=[א-תa-z])/gi, "")
  .replace(/[a-f]$/i, c => "אבגדהו"["abcdef".indexOf(c.toLowerCase())]);

// Navigation by address text uses the navigation app's own data; "by point" uses ours.
const addressText = (street, num, city) => [[street.trim(), houseKey(num)].filter(Boolean).join(" "), city].filter(Boolean).join(", ");
function navLinks(box, address, point, fixed) {
  const q = encodeURIComponent(address);
  const links = [["ניווט ב־Waze לפי הכתובת", `https://waze.com/ul?q=${q}&navigate=yes`],
                 ["ניווט ב־Google Maps לפי הכתובת", `https://www.google.com/maps/dir/?api=1&destination=${q}&travelmode=driving`]];
  if (point) {
    const ll = point[0] + "," + point[1];
    links.push(["Waze לנקודה שלנו", `https://waze.com/ul?ll=${ll}&navigate=yes`],
               ["Google Maps לנקודה שלנו", `https://www.google.com/maps/dir/?api=1&destination=${ll}&travelmode=driving`]);
  }
  if (fixed) links.push(...links.splice(0, 2));   // a manual fix beats the text search
  for (const [text, url] of links) {
    const a = document.createElement("a");
    a.className = url.includes("ll=") || /destination=-?\d+\.\d+,/.test(url) ? "nav second" : "nav";
    a.textContent = text; a.href = url; a.target = "_blank"; a.rel = "noopener";
    box.append(a);
  }
}

function choices(text, names, field) {
  $("nav").textContent = "";
  $("fix").textContent = "";
  $("out").textContent = text;
  const add = from => {
    for (const name of names.slice(from, from + 12)) {
      const btn = document.createElement("button");
      btn.textContent = name;
      btn.onclick = () => { $(field).value = name; lookup(); };
      $("out").append(btn);
    }
    if (names.length <= from + 12) return;
    const more = document.createElement("button");
    more.textContent = `עוד (${names.length - from - 12})`;
    more.onclick = () => { more.remove(); add(from + 12); };
    $("out").append(more);
  };
  add(0);
}

// Two far-apart areas (over 500 m) whose house numbers overlap: probably two streets with one name.
function twoAreas(street) {
  const left = Object.entries(street).filter(([h]) => parseInt(h, 10)).map(([h, p]) => [parseInt(h, 10), p]);
  const near = (p, q) => Math.hypot((p[0] - q[0]) * 111000, (p[1] - q[1]) * 94500) <= 500;
  const ranges = [];
  while (left.length) {
    const area = [left.pop()];
    for (let i = 0; i < area.length; i++)
      for (let j = left.length - 1; j >= 0; j--)
        if (near(area[i][1], left[j][1])) area.push(...left.splice(j, 1));
    if (area.length >= 3) ranges.push([Math.min(...area.map(x => x[0])), Math.max(...area.map(x => x[0]))]);
  }
  return ranges.some((a, i) => ranges.slice(i + 1).some(b => a[0] <= b[1] && b[0] <= a[1]));
}

const houseCache = new Map();
async function cityHouses(c) {
  if (!c.houses) return {};
  const version = (await get("manifest")).version, file = version + "/" + c.houses;
  if (!houseCache.has(file)) houseCache.set(file, await unpack(await get(file)));
  return houseCache.get(file);
}

// The one place that turns (city, street, number) into a point. kind: ok | approx | fail
async function locate(cityText, streetText, numText, fixes) {
  let note = "";
  let found = null;   // the located locality
  let split = false;
  let street_ = norm(streetText);   // resolved street, for the fix key
  const say = (s, point, kind = point ? "approx" : "fail") => {
    const key = [found ? found.key : norm(cityText), street_, houseKey(numText)].join("|");
    const fix = fixes[key];
    if (fix) { s = `מדויק — תוקן ידנית: ${ltr(fix.join(", "))}`; point = fix; kind = "ok"; }
    else if (split) { s += "\nשים לב: ברחוב הזה יש שני אזורים מרוחקים עם מספרים חופפים. ודא שכונה לפני הנסיעה."; kind = point ? "approx" : "fail"; }
    return { text: note + s, label: s, point: point && point.slice(0, 2), kind, key, fix, found, street: street_ };
  };

  const cq = norm(cityText);
  if (!cq) return say("חסר שם יישוב.");
  let c = core.cities.find(x => x.key === cq);
  if (!c) {
    c = core.cities.find(x => (x.aka || []).includes(cq));
    if (c) note += `יישוב: ${c.name}\n`;
  }
  if (!c) {
    const near = core.cities.filter(x => x.key.startsWith(cq + " "));
    if (near.length > 1) return { choose: "לאיזה יישוב התכוונת?", names: near.map(x => x.name), field: "city" };
    if (!near.length) return say("היישוב לא נמצא.");
    c = near[0]; note += `יישוב: ${c.name}\n`;
  }

  found = c;
  let sk = norm(streetText);
  if (sk && !c.streets[sk]) {
    const alias = c.alias || {};
    const names = [...Object.keys(c.streets).map(k => [k, k]), ...Object.entries(alias)];   // [written form, street]
    const find = test => [...new Set(names.filter(([form]) => test(loose(form))).map(n => n[1]))];
    const want = loose(sk);
    const order = f => f.split(" ").map(w => w.length > 2 && w[0] === "ה" ? w.slice(1) : w).sort().join(" ");   // "חיים הלר" = "הלר חיים"
    let same = alias[sk] ? [alias[sk]] : find(f => f === want);
    if (!same.length) same = find(f => order(f) === order(want));
    if (same.length === 1) { sk = same[0]; note += `רחוב: ${c.streets[sk][0]}\n`; }
    else {
      let part = same.length ? same : find(f => ` ${f} `.includes(` ${want} `));
      const bones = f => order(f).replace(/[אוי]/g, "");   // "סאלד" ~ "סולד": offered, never chosen for you
      if (!part.length) part = find(f => bones(f) === bones(want));
      if (part.length) return { choose: "לאיזה רחוב התכוונת?", names: part.map(k => c.streets[k][0]), field: "street", found: c };
      return say(`הרחוב לא נמצא ב${c.name}.`);
    }
  }

  street_ = sk;
  const num = houseKey(numText);
  const houses = await cityHouses(c);
  const street = houses[sk] || {};
  split = !!sk && twoAreas(street);
  const where = p => ltr(p.slice(0, 2).join(", "));
  const labels = ["מספר הבית נמצא במאגר", "מספר הבית נמצא ברשימת כתובות מ־2024", "לבדיקה — המיקום חשוד (המקורות חלוקים או רחוק מהבתים הסמוכים)"];
  const written = Object.keys(street).find(h => houseKey(h) === num);
  const exact = written && street[written];
  if (exact) return say(`${labels[exact[2] || 0]}: ${where(exact)}`, exact, exact[2] === 2 ? "approx" : "ok");
  const building = /^\d+(?=[א-ת]$)/.exec(num);   // entrance not listed: use the building
  const base = building && street[building[0]];
  if (base) return say(`כניסה ${num.slice(-1)} לא רשומה בנפרד. מוצג בניין ${building[0]} (${labels[base[2] || 0]}): ${where(base)}`, base);
  const signature = k => loose(k).split(" ").sort().join(" ");
  const twins = sk ? Object.keys(c.streets).filter(k => k !== sk && signature(k) === signature(sk) && Object.keys(houses[k] || {}).some(h => houseKey(h) === num)) : [];
  if (twins.length && !fixes[[c.key, sk, num].join("|")]) return { choose: "המספר קיים ברחוב בשם דומה. לאיזה התכוונת?", names: twins.map(k => c.streets[k][0]), field: "street", found: c };
  const n = parseInt(num, 10);
  if (sk && n) {
    const known = Object.keys(street).filter(h => street[h][2] !== 2).map(h => [h, parseInt(h, 10)]).filter(h => h[1]);
    known.sort((x, y) => (Math.abs(x[1] - n) % 2) - (Math.abs(y[1] - n) % 2) || Math.abs(x[1] - n) - Math.abs(y[1] - n));
    const all = known.map(h => h[1]), low = Math.min(...all), high = Math.max(...all);
    if (known.length && (n > high + 4 || n < low - 4))
      return say(`שים לב: מספר ${num} מחוץ לטווח המוכר ברחוב (${low} עד ${high}). בדוק את הכתובת. מקורב — מוצגת נקודה על הרחוב: ${where(c.streets[sk][1])}`, c.streets[sk][1]);
    if (known.length) return say(`מקורב — אין מספר ${num}, מוצג בית ${known[0][0]} באותו רחוב: ${where(street[known[0][0]])}`, street[known[0][0]]);
  }
  const pt = sk ? c.streets[sk][1] : c.center;
  return say(pt ? `מקורב — ${sk ? "אין מספרי בית מתאימים, מוצגת נקודה על הרחוב" : "מרכז היישוב"}: ${ltr(pt.join(", "))}`
         : sk ? "הרחוב קיים ברשימה הרשמית, אבל אין לנו את המיקום שלו. אפשר לנווט לפי הכתובת." : "אין במאגר מיקום לכתובת הזו.", pt);
}

async function lookup() {
  if (!core) { $("out").textContent = "קודם הורד את המאגר."; return; }
  const t = performance.now();
  $("nav").textContent = "";
  $("fix").textContent = "";
  const r = await locate($("city").value, $("street").value, $("num").value, await loadFixes());
  if (r.choose) return choices(r.choose, r.names, r.field);
  $("out").textContent = r.text + `\nזמן: ${(performance.now() - t).toFixed(0)} אלפיות שנייה`;
  if (!$("city").value.trim()) return;
  const address = addressText($("street").value, $("num").value, r.found ? r.found.name : $("city").value.trim());
  navLinks($("nav"), address, r.point, !!r.fix);
  fixPanel(r.key, r.fix);
  if (typeof refreshRoute === "function") await refreshRoute();
}

$("dl").onclick = download;
$("updateNow").onclick = updateNow;
$("updateLater").onclick = () => { later = true; $("update").hidden = true; };
document.addEventListener("visibilitychange", () => document.hidden || checkUpdate());
$("go").onclick = lookup;
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
refresh().catch(e => $("status").textContent = "המאגר פגום, הורד מחדש. " + e.message).then(checkUpdate);
