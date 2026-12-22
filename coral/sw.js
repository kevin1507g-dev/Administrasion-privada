// Coral: guarda solo la interfaz. Los datos siempre van en vivo a Supabase.
// Comparte dominio con la app residencial: solo toca sus propias cachés.
const CACHE = "coral-nube-v4";
const SHELL = ["./", "./manifest.json", "./icon-192.png", "./apple-touch-icon.png"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys()
  .then((k) => Promise.all(k.filter((x) => x.startsWith("coral-nube-") && x !== CACHE).map((x) => caches.delete(x))))
  .then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== self.location.origin) return;
  const nav = e.request.mode === "navigate";
  e.respondWith(fetch(nav ? new Request(e.request.url, { cache: "no-store" }) : e.request)
    .then((r) => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then((k) => k.put(nav ? "./" : e.request, c)); } return r; })
    .catch(() => caches.match(nav ? "./" : e.request).then((r) => r || Response.error())));
});
