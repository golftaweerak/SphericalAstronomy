/**
 * GGieSimulations — Shared Classic Service Worker Core for Physics 3D Labs
 * Loaded via importScripts('<shareBase>sw-core.js') — pass shareBase explicitly
 * (e.g., './share/' in Hub, rewritten to './share/' in Standalone).
 */
(function initGGieSwCore(globalScope) {
  const CORE_PHYSICS_SHARE_REL_URLS = [
    'aurora-shell.css',
    'aurora-sidebar.js',
    'sims-catalog.js',
    'canvas-labels.js',
    'math-core.js',
    'tooltip.js',
    'sim-bridge.js',
    'sim-gamification.js',
    'physics-charts-core.js',
    'physics-lab-shell.css',
    'physics-lab-shell.js',
    'sw-core.js',
    'vendor/three.module.min.js',
    'vendor/three.core.min.js',
    'realworld/diorama-core.js',
    'realworld/physics-lab-core.js',
    'realworld/tikz-diagram-core.js',
    'realworld/physics-solvers.js',
    'fonts/kanit-500-thai.woff2',
    'fonts/kanit-500-latin.woff2',
    'fonts/kanit-600-thai.woff2',
    'fonts/kanit-600-latin.woff2',
    'fonts/kanit-700-thai.woff2',
    'fonts/kanit-700-latin.woff2',
    'fonts/sarabun-400-thai.woff2',
    'fonts/sarabun-400-latin.woff2',
    'fonts/sarabun-500-thai.woff2',
    'fonts/sarabun-500-latin.woff2',
    'fonts/sarabun-600-thai.woff2',
    'fonts/sarabun-600-latin.woff2',
    'fonts/sarabun-700-thai.woff2',
    'fonts/sarabun-700-latin.woff2'
  ];

  function isCacheable(res) {
    return Boolean(res && res.status === 200 && (res.type === 'basic' || res.type === 'cors'));
  }

  function isCodeAsset(pathname) {
    return pathname.endsWith('/') || /\.(?:html|css|js|mjs|webmanifest)$/i.test(pathname);
  }

  function initLabServiceWorker({ cachePrefix, cacheName, shareBase = './share/', labUrls = [] }) {
    const shareUrls = CORE_PHYSICS_SHARE_REL_URLS.map((rel) => `${shareBase}${rel}`);
    const PRECACHE_URLS = [...labUrls, ...shareUrls];
    const matchCurrentCache = (req, opts) => caches.open(cacheName).then((cache) => cache.match(req, opts));

    globalScope.addEventListener('install', (event) => {
      event.waitUntil(
        caches.open(cacheName).then(async (cache) => {
          await Promise.all(
            PRECACHE_URLS.map(async (u) => {
              const req = isCodeAsset(u) ? new Request(u, { cache: 'no-cache' }) : u;
              const res = await fetch(req);
              if (!res.ok) throw new Error(`Failed to precache ${u}: ${res.status}`);
              await cache.put(u, res);
            })
          );
        }).then(() => globalScope.skipWaiting())
      );
    });

    globalScope.addEventListener('activate', (event) => {
      event.waitUntil(
        caches.keys().then((keys) =>
          Promise.all(
            keys
              .filter((k) => k.startsWith(cachePrefix) && k !== cacheName)
              .map((k) => caches.delete(k))
          )
        ).then(() => globalScope.clients.claim())
      );
    });

    globalScope.addEventListener('fetch', (event) => {
      const req = event.request;
      if (req.method !== 'GET') return;
      const url = new URL(req.url);
      if (url.origin !== globalScope.location.origin) return;

      if (req.mode === 'navigate') {
        event.respondWith(
          fetch(req, { cache: 'no-cache' })
            .then((res) => {
              if (isCacheable(res)) {
                const clone = res.clone();
                caches.open(cacheName).then((cache) => cache.put('./index.html', clone));
              }
              return res;
            })
            .catch(() =>
              matchCurrentCache(req, { ignoreSearch: true })
                .then((cached) => cached || matchCurrentCache('./index.html', { ignoreSearch: true }))
                .then((cached) => cached || Response.error())
            )
        );
        return;
      }

      if (isCodeAsset(url.pathname)) {
        event.respondWith(
          fetch(req, { cache: 'no-cache' })
            .then((res) => {
              if (isCacheable(res)) {
                const clone = res.clone();
                caches.open(cacheName).then((cache) => cache.put(req, clone));
              }
              return res;
            })
            .catch(() =>
              matchCurrentCache(req, { ignoreSearch: true }).then((cached) => cached || Response.error())
            )
        );
        return;
      }

      event.respondWith(
        matchCurrentCache(req, { ignoreSearch: true }).then((cached) => {
          if (cached) return cached;
          return fetch(req).then((res) => {
            if (isCacheable(res)) {
              const clone = res.clone();
              caches.open(cacheName).then((cache) => cache.put(req, clone));
            }
            return res;
          });
        })
      );
    });
  }

  globalScope.GGieSwCore = {
    CORE_PHYSICS_SHARE_REL_URLS,
    initLabServiceWorker
  };
})(self);
