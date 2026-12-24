// Cache do aplicativo para abrir sem internet dentro do carro.
const VERSAO = "oficina-obd-v2.8";
const ARQUIVOS = [
  "./", "index.html", "style.css", "obd.js", "ble.js", "pdf.js", "app.js", "bench.js",
  "triage.js", "road.js", "garagem.js", "desempenho.js", "painel.js", "smog.js", "scanner.js", "remap.js", "inicio.js", "backup.js", "codigos.js", "manutencao.js", "central.js", "manifest.webmanifest", "icone.svg"
];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Rede primeiro (pega atualizações); sem rede, usa a cópia guardada.
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  e.respondWith(
    fetch(e.request).then((r) => {
      if (r.ok && new URL(e.request.url).origin === location.origin) {
        const copia = r.clone();
        caches.open(VERSAO).then((c) => c.put(e.request, copia));
      }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
