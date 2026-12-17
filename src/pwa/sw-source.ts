/**
 * Service worker of the installed app (PWA), generated at build time (see vite.config.ts).
 *
 * It keeps a copy of the app's own files (the page, scripts, styles, fonts, the RDKit
 * WebAssembly binary, icons) so that CSZ starts and works without internet. It handles only
 * GET requests to the app's own origin: drawings are never sent anywhere or stored by it, and
 * requests to other hosts (the online structure search on an explicit click) pass through
 * untouched. A new version is fetched in the background; it takes over at the next start
 * (when nothing would be lost) or when the user chooses "Reload" in the update bar.
 */
/** Files in public/ (copied as they are into the build), kept for offline use too. */
export const PUBLIC_FILES = ['icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/icon.svg'];

export function serviceWorkerSource(version: string, files: readonly string[]): string {
  const cache = `csz-${version}-${hashFiles(files)}`;
  return `/* CSZ ${version} service worker (generated). Caches only the app's own files. */
const CACHE = ${JSON.stringify(cache)};
const FILES = ${JSON.stringify(['./', ...files.filter((f) => f !== 'index.html')])};

self.addEventListener('install', (event) => {
  // cache: 'reload' skips the browser's HTTP cache: GitHub Pages lets it keep index.html for
  // 10 minutes, and a stale page in the new cache would start the old version for good.
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('csz-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// The page asks for the waiting new version to take over (after the user chose to reload).
self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    // The app is one page: start it from the cache, also when the network is down.
    event.respondWith(caches.match('./', { cacheName: CACHE, ignoreVary: true }).then((hit) => hit || fetch(req)));
    return;
  }
  event.respondWith(caches.match(req, { cacheName: CACHE, ignoreSearch: true, ignoreVary: true }).then((hit) => hit || fetch(req)));
});
`;
}

/** Short stable hash of the file list (file names carry content hashes), for the cache name. */
export function hashFiles(files: readonly string[]): string {
  let h = 0x811c9dc5;
  for (const ch of [...files].sort().join('\n')) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/** Web app manifest: name, icons, standalone window, and the file types CSZ opens. */
export function webManifest(version: string): string {
  return JSON.stringify(
    {
      name: 'CSZ – chemical structure drawing',
      short_name: 'CSZ',
      description: 'Draw correct, beautiful chemical structures. Runs entirely on this device, also offline.',
      id: './',
      start_url: './',
      scope: './',
      display: 'standalone',
      display_override: ['window-controls-overlay', 'standalone'],
      orientation: 'any',
      background_color: '#f4f5f7',
      theme_color: '#ffffff',
      version,
      icons: [
        { src: 'icons/icon.svg', sizes: 'any', type: 'image/svg+xml' },
        { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
        { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
      // Installed on a desktop, CSZ can be chosen to open these files (they are read locally).
      file_handlers: [
        {
          action: './',
          accept: {
            'application/x-csz+json': ['.csz'],
            'chemical/x-cdxml': ['.cdxml'],
            'chemical/x-cdx': ['.cdx'],
            'chemical/x-mdl-molfile': ['.mol'],
          },
        },
      ],
      launch_handler: { client_mode: 'focus-existing' },
    },
    null,
    2,
  );
}
