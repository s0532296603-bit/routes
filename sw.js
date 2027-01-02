const SHELL = ["./", "index.html", "app.js", "fixes.js", "files.js", "route.js", "opt.js", "deep.js", "sync.js", "map.js", "drive.js", "leaflet.js", "leaflet.css", "pdf.min.mjs", "pdf.worker.min.mjs", "manifest.webmanifest", "icon.png"];
const CACHE = "shell-v2";
const PATIENCE = 6000;   // how long opening waits for a weak network before using the saved copy

const later = ms => new Promise(done => setTimeout(done, ms));

// Download every file of the site, then save them together, so versions are never mixed.
async function download(settle) {
  const files = await Promise.all(SHELL.map(async url => {
    const r = await fetch(url, { cache: "no-cache" });
    if (!r.ok) throw new Error(url + " " + r.status);
    return [url, new Response(await r.blob(), { status: r.status, headers: r.headers })];
  }));
  await settle();
  const cache = await caches.open(CACHE);
  await Promise.all(files.map(([url, r]) => cache.put(url, r)));
}

const saved = request => caches.open(CACHE).then(c => c.match(request, { ignoreSearch: true }));

self.addEventListener("install", e => e.waitUntil(download(async () => {}).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys()
  .then(names => Promise.all(names.filter(n => n !== CACHE).map(n => caches.delete(n))))
  .then(() => self.clients.claim())));

self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.includes("/db/")) return;
  const scope = new URL(self.registration.scope).pathname;
  const name = url.pathname.slice(scope.length) || "./";

  // Opening the app: fetch the new version, but do not wait for it longer than PATIENCE.
  if (e.request.mode === "navigate" && (name === "./" || name === "index.html")) {
    let opened = false;
    // if the page already opened from the old copy, let it finish loading before replacing the files
    const update = download(() => opened ? later(10000) : Promise.resolve()).catch(() => {});
    e.waitUntil(update);
    e.respondWith(Promise.race([update, later(PATIENCE)]).then(() => { opened = true; return saved(e.request); })
      .then(r => r || fetch(e.request)));
    return;
  }
  // The files of the app come from the same saved set as the page.
  if (SHELL.includes(name)) return e.respondWith(saved(e.request).then(r => r || fetch(e.request)));
  e.respondWith(fetch(e.request).catch(() => saved(e.request)));
});
