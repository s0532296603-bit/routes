/* Unusual traffic on the sorted route, and whether driving it the other way round is better.
   Uses the Google Routes API with the driver's own key, only when the button is pressed.
   Results are shown, never stored. Only coordinates are sent. */

const GROUTES = "https://routes.googleapis.com/directions/v2:computeRoutes";
const LEGS = 11;   // one request: up to 10 stops on the way

const latLng = p => ({ location: { latLng: { latitude: p[0], longitude: p[1] } } });

async function askGoogle(path, departure, key) {
  let res;
  const body = { origin: latLng(path[0]), destination: latLng(path[path.length - 1]), intermediates: path.slice(1, -1).map(latLng),
    travelMode: "DRIVE", routingPreference: "TRAFFIC_AWARE" };
  if (departure) body.departureTime = new Date(departure).toISOString();
  try {
    res = await fetch(GROUTES, { method: "POST", body: JSON.stringify(body), signal: AbortSignal.timeout(30000),
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": "routes.legs.duration,routes.legs.staticDuration" } });
  } catch (e) { throw new Error("אין חיבור לשירות התנועה."); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 429) throw new Error("הגעת לתקרת השימוש שהגדרת ב־Google.");
  if (!res.ok) throw new Error(`Google החזיר שגיאה ${res.status}${data.error?.message ? ": " + data.error.message : ""}`);
  const legs = data.routes?.[0]?.legs;
  if (!legs || legs.length !== path.length - 1) throw new Error("Google לא מצא דרך לחלק מהעצירות.");
  return legs.map(l => ({ now: parseFloat(l.duration) || 0, free: parseFloat(l.staticDuration) || 0 }));
}

// A whole path, a chunk at a time. Later chunks are asked for the hour we expect to get there.
async function trafficAlong(path, service, key, progress) {
  const legs = [];
  let ahead = 0;   // seconds from now
  for (let i = 0; i + 1 < path.length; i += LEGS) {
    progress(Math.floor(i / LEGS) + 1);
    const part = await askGoogle(path.slice(i, i + LEGS + 1), ahead > 60 ? Date.now() + ahead * 1000 : null, key);
    legs.push(...part);
    ahead += part.reduce((sum, l) => sum + l.now + service, 0);
  }
  return legs;
}

const jammed = l => l.now - l.free >= 300 || (l.now - l.free >= 180 && l.now >= l.free * 1.5);

function jamLines(legs, names) {
  const found = legs.map((l, i) => ({ l, i })).filter(x => jammed(x.l));
  if (!found.length) return "לא נמצאו עומסים חריגים.";
  return found.slice(0, 8).map(({ l, i }) => `⚠ ${names[i]} ← ${names[i + 1]}: עוד ${minutes(l.now - l.free)} לעומת דרך פנויה`).join("\n") +
    (found.length > 8 ? `\nועוד ${found.length - 8} קטעים.` : "");
}

let checking = false;

async function checkTraffic() {
  if (checking) return;
  const box = $("trafficResult"), say = text => { box.textContent = text; };
  checking = true;
  try {
    const key = await get("gKey");
    if (!key) { $("trafficBox").open = true; return say("צריך קודם לשמור מפתח של Google, למטה."); }
    const open = route.stops.filter(s => !s.done && s.point);
    if (open.length < 2) return say("צריך לפחות שתי עצירות שלא נמסרו.");
    endDeep("הבדיקה המעמיקה נעצרה.");
    say("מאתר את המיקום שלך…");
    let origin, from = "המיקום שלי";
    try { origin = await myLocation(); }
    catch (e) {
      const last = route.stops.filter(s => s.done && s.point).pop();
      origin = last ? last.point : route.ends?.start;
      from = last ? "העצירה האחרונה שנמסרה" : "נקודת היציאה";
      if (!origin) throw e;
    }
    const end = route.ends?.end || null;
    const service = Math.max(0, +$("service").value || 0) * 60;
    const way = list => ({ path: [origin, ...list.map(s => s.point), ...(end ? [end] : [])],
      names: [from, ...list.map(s => addressText(s.street, s.num, s.city)), ...(end ? ["נקודת הסיום"] : [])] });
    const ahead = way(open), back = way([...open].reverse());
    const total = Math.ceil((ahead.path.length - 1) / LEGS) + Math.ceil((back.path.length - 1) / LEGS);
    let asked = 0;
    const progress = () => say(`בודק תנועה… בקשה ${++asked} מתוך ${total}.`);
    const a = await trafficAlong(ahead.path, service, key, progress);
    const b = await trafficAlong(back.path, service, key, progress);
    const sum = legs => legs.reduce((n, l) => n + l.now, 0);
    const saving = sum(a) - sum(b);
    const better = saving >= Math.max(300, sum(a) * 0.03);
    say(`${jamLines(a, ahead.names)}\n\nנסיעה עם תנועה, בסדר הנוכחי: ${minutes(sum(a))}.\nבסדר הפוך: ${minutes(sum(b))}.\n` +
      (better ? `כדאי לשקול להפוך: חיסכון משוער של ${minutes(saving)}.` : "אין טעם להפוך את המסלול.") +
      `\nהמסלול ${ahead.path.length - 1} קטעים, נשלחו ${asked} בקשות. נתוני תנועה: Google Maps`);
    if (better) {
      const shown = route.stops.map(s => `${s.id}:${s.done}:${s.point}`).join("|");
      box.append(button("הפוך את המסלול", async () => {
        if (route.stops.map(s => `${s.id}:${s.done}:${s.point}`).join("|") !== shown) return say("הרשימה השתנתה. בדוק שוב.");
        applyOrder(route.stops.filter(s => s.done), [...open].reverse(), route.stops.filter(s => !s.done && !s.point), route.ends?.start, end, []);
        await saveRoute();
        renderRoute();
        say("המסלול נהפך.");
      }));
    }
  } catch (e) { say(e.message); } finally { checking = false; }
}

const showGKey = async () => { $("gKeyState").textContent = await get("gKey") ? "מפתח שמור." : "אין מפתח."; };
$("traffic").onclick = checkTraffic;
$("saveGKey").onclick = async () => {
  const key = $("gKey").value.trim();
  if (!key) return;
  await put("gKey", key);
  $("gKey").value = "";
  $("trafficResult").textContent = "";
  await showGKey();
};
$("dropGKey").onclick = async () => { await put("gKey", ""); await showGKey(); };
$("service").onchange = () => put("service", $("service").value);
get("service").then(v => { if (v !== undefined) $("service").value = v; }).catch(() => {});
showGKey().catch(() => {});
