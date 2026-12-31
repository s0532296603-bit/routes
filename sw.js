const SHELL = ["./", "index.html", "app.js", "fixes.js", "files.js", "route.js", "opt.js", "deep.js", "traffic.js", "sync.js", "pdf.min.mjs", "pdf.worker.min.mjs", "manifest.webmanifest", "icon.png"];
self.addEventListener("install", e => e.waitUntil(caches.open("shell-v1").then(c => c.addAll(SHELL))));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin || new URL(e.request.url).pathname.includes("/db/")) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open("shell-v1").then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
