// Guarda toda la aplicación para usarla sin conexión.
// IMPORTANTE: al cambiar cualquier archivo hay que subir VERSION; las tablets
// se actualizan al cerrar la aplicación y volver a abrirla con internet.
const VERSION = 'acta-14';
const ARCHIVOS = [
  './', 'manifest.webmanifest', 'css/base.css', 'css/tema.css', 'css/torneo.css', 'css/noche.css', 'js/app.js', 'js/registro.js', 'js/copias.js', 'js/pdf.js',
  'vendor/jspdf.umd.min.js', 'vendor/jspdf.plugin.autotable.min.js', 'fonts/BebasNeue-Regular.woff2',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(ARCHIVOS.map(u => new Request(u, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('acta-') && k != VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method != 'GET' || new URL(e.request.url).origin != location.origin) return;
  e.respondWith(caches.open(VERSION).then(c => c.match(e.request.mode == 'navigate' ? './' : e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
