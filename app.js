"use strict";
const $ = id => document.getElementById(id);
const norm = s => (s || "").replace(/["'`׳״.]/g, "").replace(/[-־–,()]/g, " ").split(/\s+/).filter(Boolean).join(" ")
  .replace(/^(רחוב|רח) /, "").replace(/יי/g, "י").replace(/וו/g, "ו").toLowerCase();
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
  if (!m) { $("status").textContent = "המאגר עוד לא הורד."; return; }
  core = await unpack(await get(m.version + "/core.gz"));
  $("status").textContent = `מאגר ${m.version}: ${(m.bytes / 1e6).toFixed(1)}MB, ${m.points.toLocaleString("he")} מספרי בית, ${m.cities.toLocaleString("he")} יישובים.`;
  $("bar").value = 1;
}

async function download() {
  $("dl").disabled = true;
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
    for (const k of keys) if (k !== "manifest" && !k.startsWith(m.version + "/")) await store("readwrite", s => s.delete(k));
    await refresh();
    $("out").textContent = `ההורדה נמשכה ${((performance.now() - started) / 1000).toFixed(1)} שניות.`;
  } catch (e) {
    $("status").textContent = "ההורדה נכשלה: " + e.message + ". נסה שוב.";
  }
  $("dl").disabled = false;
}

async function lookup() {
  if (!core) { $("out").textContent = "קודם הורד את המאגר."; return; }
  const t = performance.now(), say = s => $("out").textContent = s + `\nזמן: ${(performance.now() - t).toFixed(0)} אלפיות שנייה`;
  const c = core.cities.find(x => x.key === norm($("city").value));
  if (!c) return say("היישוב לא נמצא.");
  const sk = norm($("street").value), num = $("num").value.trim();
  if (sk && !c.streets[sk]) return say(`הרחוב לא נמצא ב${c.name}.`);
  const houses = c.houses ? await unpack(await get((await get("manifest")).version + "/" + c.houses)) : {};
  const exact = (houses[sk] || {})[num];
  if (exact) return say(`מדויק (לפי OpenStreetMap): ${exact.join(", ")}`);
  const near = sk ? c.streets[sk][1] : c.center;
  say(near ? `מקורב — ${sk ? "אין מספר כזה ברחוב, מוצגת נקודה על הרחוב" : "מרכז היישוב"}: ${near.join(", ")}`
           : "אין במאגר מיקום לכתובת הזו.");
}

$("dl").onclick = download;
$("go").onclick = lookup;
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
refresh().catch(e => $("status").textContent = "המאגר פגום, הורד מחדש. " + e.message);
