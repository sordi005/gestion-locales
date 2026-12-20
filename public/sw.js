// Service worker de Vendí (C-35). Guarda en el teléfono SOLO archivos públicos e
// iguales para todos: los estáticos de Next (su nombre cambia con el contenido) y
// los íconos. Nunca páginas, API, Server Actions ni nada de Supabase: esos pedidos
// ni pasan por acá, así que no puede mostrar datos de otra sesión ni una pantalla
// vieja. No hay modo sin conexión (DD-31).
//
// Plan B si un worker publicado queda mal: publicar un `sw.js` que borre sus
// cachés y llame a `self.registration.unregister()`. Borrar el archivo NO
// desinstala un worker ya registrado.

// Subir la versión si cambian los íconos: `/icons/` se responde desde la caché.
const CACHE = "vendi-static-v2";
const PREFIXES = ["/_next/static/", "/icons/"];
// En `next dev` se registra con `?cache=off`: los estáticos cambian sin cambiar
// de nombre y se serviría JavaScript viejo.
const OFF = new URLSearchParams(self.location.search).get("cache") === "off";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names.filter((name) => name !== CACHE).map((n) => caches.delete(n)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (OFF || request.method !== "GET" || request.mode === "navigate") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (!PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) return;

  event.respondWith(cacheFirst(request));
});

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;

  const response = await fetch(request);
  if (response.status === 200 && response.type === "basic") {
    // Si el teléfono no tiene lugar, se responde igual: guardar es opcional.
    await cache.put(request, response.clone()).catch(() => {});
  }
  return response;
}
