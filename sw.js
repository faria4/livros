// Com internet, usa a versão nova e atualiza a cópia. Sem internet, ou se ela demorar, usa a cópia.
const CACHE = 'livros-v1';
const BASE = [
  './', 'css/app.css', 'js/app.js', 'js/estado.js', 'js/pdf.js', 'manifest.webmanifest',
  'icones/icone.svg', 'icones/icone-180.png', 'icones/icone-192.png', 'icones/icone-512.png',
  'vendor/pdfjs/pdf.min.mjs', 'vendor/pdfjs/pdf.worker.min.mjs',
  ...['FoxitDingbats.pfb', 'FoxitFixed.pfb', 'FoxitFixedBold.pfb', 'FoxitFixedBoldItalic.pfb', 'FoxitFixedItalic.pfb',
    'FoxitSerif.pfb', 'FoxitSerifBold.pfb', 'FoxitSerifBoldItalic.pfb', 'FoxitSerifItalic.pfb', 'FoxitSymbol.pfb',
    'LiberationSans-Bold.ttf', 'LiberationSans-BoldItalic.ttf', 'LiberationSans-Italic.ttf', 'LiberationSans-Regular.ttf',
  ].map(f => 'vendor/pdfjs/standard_fonts/' + f),
];

self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(CACHE);
  const indice = await fetch('livros/index.json', { cache: 'no-cache' });
  const livros = (await indice.clone().json()).livros.map(l => 'livros/' + l.arquivo);
  await c.put('livros/index.json', indice);
  await c.addAll([...BASE, ...livros].map(u => new Request(u, { cache: 'no-cache' })));
  await self.skipWaiting();
})()));

self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('livros-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || !url.href.startsWith(self.registration.scope)) return;
  const chave = e.request.mode === 'navigate' ? './' : url.origin + url.pathname;
  const fixo = /\/(vendor|icones)\//.test(url.pathname);
  const daRede = async c => {
    const r = await fetch(e.request.mode === 'navigate' ? e.request : new Request(e.request, { cache: 'no-cache' }));
    if (r.ok) await c.put(chave, r.clone());
    return r;
  };
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const copia = await c.match(chave);
    if (!copia) return daRede(c);
    if (fixo) return copia;
    const rede = daRede(c).then(r => (r.ok ? r : copia)).catch(() => copia);
    e.waitUntil(rede);
    return Promise.race([rede, new Promise(ok => setTimeout(ok, 2500, copia))]);
  })());
});
