"use strict";
// Manual corrections are kept in the driver's own PRIVATE GitHub repository, so they survive a lost
// phone and reach every phone that has the token. Recipient lists are never sent.
const DATA_REPO = "s0532296603-bit/routes-data";
const DATA_API = "https://api.github.com/repos/" + DATA_REPO;

async function github(path, token, options = {}) {
  try {
    return await fetch(DATA_API + path, { ...options, cache: "no-store", signal: AbortSignal.timeout(20000),
      headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json" } });
  } catch (e) { throw new Error("אין חיבור ל־GitHub"); }
}

const fromBase64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, "")), c => c.charCodeAt(0)));
const toBase64 = s => btoa(Array.from(new TextEncoder().encode(s), b => String.fromCharCode(b)).join(""));

// Corrections as {key: {p: [lat, lon] or null when deleted, t: time of the change}}
async function localEntries() {
  const fixes = await loadFixes(), stamps = (await get("fixStamps")) || {}, out = {};
  for (const key of new Set([...Object.keys(fixes), ...Object.keys(stamps)])) out[key] = { p: fixes[key] || null, t: stamps[key] || 1 };
  return out;
}

const validEntry = e => e && typeof e.t === "number" && (e.p === null || Array.isArray(e.p) && inIsrael(e.p));
function newest(a, b) {
  const out = { ...a };
  for (const [key, e] of Object.entries(b)) if (validEntry(e) && (!out[key] || e.t > out[key].t)) out[key] = e;
  return out;
}

async function storeEntries(entries) {
  const fixes = {}, stamps = {};
  for (const [key, e] of Object.entries(entries)) { if (e.p) fixes[key] = e.p; stamps[key] = e.t; }
  await put("fixes", fixes);
  await put("fixStamps", stamps);
}

async function checkRepository(token) {
  const res = await github("", token);
  if (res.status === 401) throw new Error("המפתח לא התקבל או שפג תוקפו");
  if (res.status === 403 || res.status === 404) throw new Error("המפתח לא מגיע למאגר routes-data. בדוק שיצרת אותו ובחרת בו כשיצרת את המפתח");
  if (!res.ok) throw new Error(`GitHub החזיר שגיאה ${res.status}`);
  if ((await res.json()).private !== true) throw new Error("המאגר routes-data ציבורי. שנה אותו ל־Private ב־GitHub, ואז נסה שוב");
}

// Merge both ways: for every address the newer change wins.
async function syncOnce(token) {
  await checkRepository(token);
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await github("/contents/fixes.json", token);
    if (!res.ok && res.status !== 404) throw new Error(`קריאת הגיבוי נכשלה (${res.status})`);
    const file = res.ok ? await res.json() : null;
    const remote = file ? JSON.parse(fromBase64(file.content)) : {};
    const before = await localEntries(), merged = newest(before, remote);
    await storeEntries(merged);
    const changedHere = JSON.stringify(await loadFixes()) !== JSON.stringify(Object.fromEntries(Object.entries(before).filter(([, e]) => e.p).map(([k, e]) => [k, e.p])));
    const changedThere = Object.entries(merged).some(([k, e]) => !remote[k] || remote[k].t < e.t);
    if (changedThere) {
      const put_ = await github("/contents/fixes.json", token, { method: "PUT", body: JSON.stringify({
        message: "Corrections from the phone", content: toBase64(JSON.stringify(merged, null, 1)), ...(file ? { sha: file.sha } : {}) }) });
      if (put_.status === 409 || put_.status === 422) continue;   // another phone saved meanwhile
      if (put_.status === 403 || put_.status === 404) throw new Error("למפתח אין הרשאת כתיבה. צריך Contents: Read and write");
      if (!put_.ok) throw new Error(`שמירת הגיבוי נכשלה (${put_.status})`);
    }
    return { count: Object.values(merged).filter(e => e.p).length, changedHere };
  }
  throw new Error("הגיבוי עסוק, ינוסה שוב");
}

let syncQueue = Promise.resolve();
function sync() {   // one at a time
  return syncQueue = syncQueue.then(async () => {
    const token = await get("ghToken");
    if (!token) { $("syncState").textContent = "אין גיבוי אוטומטי. התיקונים נשמרים רק בטלפון הזה."; return; }
    try {
      const r = await syncOnce(token);
      $("syncState").textContent = `מגובה. ${r.count} תיקונים, עודכן ב־${new Date().toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" })}.`;
      if (r.changedHere && typeof refreshRoute === "function") await refreshRoute();
    } catch (e) {
      $("syncState").textContent = `לא מגובה כרגע: ${e.message}. התיקונים שמורים בטלפון, וינוסה שוב.`;
    }
  });
}

async function saveBackup() {
  const data = { kind: "routes-backup", fixes: await localEntries(), route: await get("route") };
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
  a.download = `gibui-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
}

// Takes a full backup file, or the older file that holds only corrections.
async function restoreBackup(file) {
  try {
    const data = JSON.parse(await file.text());
    const entries = data.kind === "routes-backup" ? data.fixes
      : Object.fromEntries(Object.entries(data).map(([k, p]) => [k, { p, t: Date.now() }]));
    const good = Object.fromEntries(Object.entries(entries).filter(([, e]) => validEntry(e)));
    await storeEntries(newest(await localEntries(), good));
    let text = `נטענו ${Object.values(good).filter(e => e.p).length} תיקונים.`;
    if (data.route?.stops?.length && confirm("בקובץ יש גם רשימת הפצה. להחליף בה את הרשימה הנוכחית?")) {
      await put("route", data.route);
      await loadRoute();
      text += ` נטענו ${data.route.stops.length} עצירות.`;
    }
    $("backup").textContent = text;
    await refreshRoute();
    sync();
  } catch (e) { $("backup").textContent = "הקובץ לא תקין."; }
}

$("saveToken").onclick = async () => {
  const token = $("ghToken").value.trim();
  if (!token) return;
  $("syncState").textContent = "בודק את המפתח…";
  try {
    await checkRepository(token);
    await put("ghToken", token);
    $("ghToken").value = "";
    await sync();
  } catch (e) { $("syncState").textContent = e.message + ". המפתח לא נשמר."; }
};
$("dropToken").onclick = async () => { await put("ghToken", ""); await sync(); };
$("syncNow").onclick = () => sync();
$("export").onclick = saveBackup;
$("import").onchange = e => { if (e.target.files[0]) restoreBackup(e.target.files[0]); e.target.value = ""; };
window.addEventListener("online", () => sync());
navigator.storage?.persist?.();   // ask the browser not to clear the data when space runs low
sync();
