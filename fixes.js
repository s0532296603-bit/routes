"use strict";
// Manual corrections: saved on the phone only, and they override the database.
const inIsrael = p => p[0] > 29.4 && p[0] < 33.4 && p[1] > 34.2 && p[1] < 35.9;

function geohash(hash) {
  const base = "0123456789bcdefghjkmnpqrstuvwxyz", box = [[-90, 90], [-180, 180]];
  let lon = true;
  for (const ch of hash) {
    const value = base.indexOf(ch);
    if (value < 0) return null;
    for (let bit = 16; bit; bit >>= 1) {
      const range = box[lon ? 1 : 0];
      range[value & bit ? 0 : 1] = (range[0] + range[1]) / 2;
      lon = !lon;
    }
  }
  return [(box[0][0] + box[0][1]) / 2, (box[1][0] + box[1][1]) / 2];
}

// Returns {point, warning} or {error}
function parseLocation(text) {
  let t = text.trim();
  try { t = decodeURIComponent(t); } catch (e) { /* keep as typed */ }
  const pair = "(-?\\d{1,2}\\.\\d{3,})\\s*,\\s*(-?\\d{1,3}\\.\\d{3,})";
  const tries = [[/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/], [new RegExp("(?:[?&](?:ll|q|query|destination|daddr|latlng)=|to=ll\\.)\\s*" + pair)],
                 [new RegExp("^" + pair + "$")], [new RegExp("/(?:search|place|dir)/" + pair)],
                 [new RegExp("@" + pair), "זו נקודת מרכז המפה ולא בהכרח הסיכה. בדוק היטב."]];
  for (const [re, warning] of tries) {
    const m = t.match(re);
    if (m) {
      const point = [+m[1], +m[2]];
      return inIsrael(point) ? { point, warning } : { error: "המיקום מחוץ לישראל." };
    }
  }
  const short = t.match(/waze\.com\/ul\/h([0-9a-z]{6,12})/);
  if (short) {
    const point = geohash(short[1]);
    if (point && inIsrael(point)) return { point };
  }
  if (/goo\.gl|maps\.app|g\.co\//.test(t))
    return { error: "אי אפשר לקרוא קישור מקוצר של Google. לחץ לחיצה ארוכה על המקום ב־Google Maps והדבק את המספרים שמופיעים." };
  return { error: "לא זוהה מיקום. הדבק קישור Waze או Google Maps, או שני מספרים כמו 32.0853, 34.7818." };
}

const loadFixes = async () => (await get("fixes")) || {};
async function setFix(key, value) {
  const fixes = await loadFixes();
  if (value) fixes[key] = value; else delete fixes[key];
  await put("fixes", fixes);
}

function button(text, onclick, className) {
  const b = document.createElement("button");
  b.textContent = text; b.onclick = onclick;
  if (className) b.className = className;
  return b;
}

function fixPanel(key, existing) {
  const box = $("fix");
  box.textContent = "";
  const info = document.createElement("p"), pending = document.createElement("div");
  const offer = (point, warning) => {
    pending.textContent = "";
    info.textContent = ltr(`${point[0].toFixed(5)}, ${point[1].toFixed(5)}`) + (warning ? ` — ${warning}` : "");
    const map = document.createElement("a");
    map.className = "nav second"; map.target = "_blank"; map.rel = "noopener";
    map.textContent = "בדוק במפה לפני שמירה";
    map.href = `https://www.google.com/maps/search/?api=1&query=${point[0]},${point[1]}`;
    pending.append(map, button("שמור את התיקון", async () => { await setFix(key, point); lookup(); }));
  };
  if (existing) box.append(button("מחק את התיקון", async () => { await setFix(key, null); lookup(); }, "second"));
  const title = document.createElement("h3");
  title.textContent = "תיקון מיקום";
  const input = document.createElement("input");
  input.placeholder = "קישור Waze / Google Maps או קואורדינטות";
  box.append(title, input,
    button("קרא את הקישור", () => {
      const r = parseLocation(input.value);
      if (r.error) { pending.textContent = ""; info.textContent = r.error; } else offer(r.point, r.warning);
    }, "second"),
    button("אני בכתובת עכשיו — קח את המיקום שלי", () => {
      info.textContent = "מאתר…";
      navigator.geolocation.getCurrentPosition(
        p => offer([p.coords.latitude, p.coords.longitude],
                   `דיוק ה־GPS כ־${Math.round(p.coords.accuracy)} מטר` + (p.coords.accuracy > 30 ? ", לא מדויק מספיק. נסה שוב בחוץ." : "")),
        () => info.textContent = "לא התקבל מיקום. אשר לאפליקציה גישה למיקום.",
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
    }, "second"),
    info, pending);
}

async function exportFixes() {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(await loadFixes())], { type: "application/json" }));
  a.download = "tikunim.json";
  a.click();
}

async function importFixes(file) {
  try {
    const data = JSON.parse(await file.text());
    const good = Object.entries(data).filter(([, p]) => Array.isArray(p) && inIsrael(p));
    await put("fixes", { ...(await loadFixes()), ...Object.fromEntries(good) });
    $("backup").textContent = `נטענו ${good.length} תיקונים.`;
  } catch (e) { $("backup").textContent = "הקובץ לא תקין."; }
}
