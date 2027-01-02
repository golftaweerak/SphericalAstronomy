const CACHE_NAME = 'spherical-astronomy-v92';
const IS_LOCAL_DEV = self.location.hostname === 'localhost' || self.location.hostname === '127.0.0.1';

const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './styles/tokens.css',
  './styles/main.css',
  './js/math-render.js',
  './js/catalogs.js',
  './js/stars-mag6.js',
  './js/astronomy.js',
  './js/polaris-hunt.js',
  './js/sphere3d.js',
  './js/charts.js',
  './js/lessons-quiz.js',
  './js/glossary.js',
  './share/tooltip.js',
  './js/app.js',
  './assets/icon.svg',
  './share/aurora-shell.css',
  './share/aurora-sidebar.js',
  './share/math-core.js',
  './share/sims-catalog.js',
  './share/sim-gamification.js',
  './share/sim-bridge.js',
  './share/vendor/three.module.min.js',
  './share/vendor/three.core.min.js',
  './share/vendor/d3-geo.min.js',
  './share/vendor/topojson-client.min.js',
  './share/geo/world-110m.topo.json',
  './share/realworld/diorama-core.js',
  './share/realworld/cartography-engine.js',
  './share/realworld/astro-bodies-3d.js',
  './share/realworld/solar-system-atlas.js',
  './share/realworld/luminous-corona-kit.js',
  './share/realworld/astro-canvas-2d.js',
  './share/realworld/physics-solvers.js',
  './share/canvas-labels.js',
  './share/fonts/kanit-500-thai.woff2',
  './share/fonts/kanit-500-latin.woff2',
  './share/fonts/kanit-600-thai.woff2',
  './share/fonts/kanit-600-latin.woff2',
  './share/fonts/kanit-700-thai.woff2',
  './share/fonts/kanit-700-latin.woff2',
  './share/fonts/sarabun-400-thai.woff2',
  './share/fonts/sarabun-400-latin.woff2',
  './share/fonts/sarabun-500-thai.woff2',
  './share/fonts/sarabun-500-latin.woff2',
  './share/fonts/sarabun-600-thai.woff2',
  './share/fonts/sarabun-600-latin.woff2',
  './share/fonts/sarabun-700-thai.woff2',
  './share/fonts/sarabun-700-latin.woff2',
];

// Deferred warm-cache for heavy sky/planet textures (keeps OfflineFirstLoad < 2000ms)
const DEFERRED_IMAGE_URLS = [
  './assets/milkyway-gaia.jpg',
  './share/assets/planets/earth_day.webp',
  './share/assets/planets/earth_night.webp',
];

function isCodeAsset(pathname) {
  return pathname.endsWith('/') || /\.(?:html|css|js|webmanifest)$/i.test(pathname);
}

function isCacheable(res) {
  return Boolean(res && res.status === 200 && (res.type === 'basic' || res.type === 'cors'));
}

function matchCurrentCache(req, opts) {
  return caches.open(CACHE_NAME).then((cache) => cache.match(req, opts));
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        PRECACHE_URLS.map((u) => {
          const req = isCodeAsset(u) ? new Request(u, { cache: 'no-cache' }) : u;
          return fetch(req).then((res) => {
            if (isCacheable(res)) {
              return cache.put(u, res);
            }
            return undefined;
          });
        })
      )
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('spherical-') && key !== CACHE_NAME)
            .map((oldKey) => caches.delete(oldKey))
        )
      )
      .then(() => self.clients.claim())
      .then(() => {
        setTimeout(() => {
          caches.open(CACHE_NAME).then((cache) => {
            Promise.allSettled(
              DEFERRED_IMAGE_URLS.map((u) =>
                cache.match(u, { ignoreSearch: true }).then((hit) =>
                  hit ? null : fetch(u).then((res) => (isCacheable(res) ? cache.put(u, res) : null)).catch(() => null)
                )
              )
            );
          }).catch(() => {});
        }, 3500);
      })
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request, { cache: IS_LOCAL_DEV ? 'no-store' : 'no-cache' })
        .then((response) => {
          if (isCacheable(response)) {
            const copy = response.clone();
            event.waitUntil(
              caches.open(CACHE_NAME)
                .then((cache) => cache.put('./index.html', copy))
                .catch(() => {})
            );
          }
          return response;
        })
        .catch(() =>
          matchCurrentCache('./index.html', { ignoreSearch: true })
            .then((cached) => cached || Response.error())
        )
    );
    return;
  }

  if (IS_LOCAL_DEV || isCodeAsset(url.pathname)) {
    event.respondWith(
      fetch(request, { cache: IS_LOCAL_DEV ? 'no-store' : 'no-cache' })
        .then((response) => {
          if (isCacheable(response)) {
            const copy = response.clone();
            event.waitUntil(
              caches.open(CACHE_NAME)
                .then((cache) => cache.put(url.pathname, copy))
                .catch(() => {})
            );
          }
          return response;
        })
        .catch(() =>
          matchCurrentCache(request, { ignoreSearch: true })
            .then((cached) => cached || Response.error())
        )
    );
    return;
  }

  event.respondWith(
    matchCurrentCache(request, { ignoreSearch: true }).then((cached) => {
      if (cached) {
        return cached;
      }
      return fetch(request).then((response) => {
        if (isCacheable(response)) {
          const copy = response.clone();
          event.waitUntil(
            caches.open(CACHE_NAME)
              .then((cache) => cache.put(url.pathname, copy))
              .catch(() => {})
          );
        }
        return response;
      }).catch(() => Response.error());
    })
  );
});
