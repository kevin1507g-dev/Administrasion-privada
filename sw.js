const APP_CACHE = "privada-beteles-v78-aniversario-quincena";
const APP_SHELL = [
  "./",
  "./index.html",
  "./ui-modern.css",
  "./tema-beteles.css",
  "./mp-sandbox.js",
  "./mp-sandbox.css",
  "./manifest.webmanifest",
  "./pwa-icon.svg",
  "./logo-beteles.svg"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(APP_CACHE)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => key !== APP_CACHE)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;

  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Siempre consultar la red para HTML: evita que la PWA de iPhone conserve menús antiguos.
  const isDocument = request.mode === "navigate" || url.pathname.endsWith("/index.html") || url.pathname.endsWith("/repartidor.html");
  const isAppStylesheet = url.pathname.endsWith("/ui-modern.css");
  const isAssistantAsset = /\/asistente-ia(?:-modern[o]|-voces|-pro|-coral)?\.(?:js|css)$/.test(url.pathname);
  const isInterfonAsset = /\/interfon-[^/]+\.js$/.test(url.pathname) || /\/aviso-privacidad-interfon(?:-borrador)?\.html$/.test(url.pathname);
  // Treat HTML, UI CSS and interfon assets as network-first, bypassing iOS HTTP caches.
  const isPrivacyAsset = /\/aviso-privacidad-interfon[^/]*\.html$/.test(url.pathname) || /\/panel-admin-secciones\.js$/.test(url.pathname);
  const networkRequest = (isDocument || isAppStylesheet || isAssistantAsset || isInterfonAsset || isPrivacyAsset) ? new Request(request, {cache:"no-store"}) : request;
  event.respondWith(
    fetch(networkRequest)
      .then(response => {
        const copy = response.clone();
        caches.open(APP_CACHE).then(cache => cache.put(request, copy));
        return response;
      })
      .catch(() =>
        caches.match(request)
          .then(cached => cached || (isDocument ? caches.match("./index.html") : Response.error()))
      )
  );
});

self.addEventListener("push", event => {
  let data = {};

  try {
    data = event.data ? event.data.json() : {};
  } catch (_) {
    data = {
      title: "My Condominio",
      body: event.data ? event.data.text() : "Nueva notificación"
    };
  }

  const title = data.title || "My Condominio";

  const options = {
    body: data.body || "Tienes una nueva notificación",
    icon: "./icon-192.png",
    badge: "./icon-192.png",
    data: {
      url: data.url || "./"
    },
    vibrate: [200, 100, 200]
  };

  event.waitUntil(
    self.registration.showNotification(title, options)
  );
});

self.addEventListener("notificationclick", event => {
  event.notification.close();

  const url = event.notification.data?.url || "./";

  event.waitUntil(
    clients.matchAll({
      type: "window",
      includeUncontrolled: true
    }).then(windowClients => {

      for (const client of windowClients) {
        if ("focus" in client) {
          client.navigate(url);
          return client.focus();
        }
      }

      if (clients.openWindow) {
        return clients.openWindow(url);
      }
    })
  );
});
