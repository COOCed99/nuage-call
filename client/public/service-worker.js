// Nuage Call Mobile PWA Service Worker - MVP Version
// Focused on installability and basic offline UI support
// Does NOT cache API responses to avoid multi-tenant data leakage
const CACHE_NAME = 'nuagecall-mobile-v3';

// Critical files to precache for offline app shell
const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icons/icon-192.png',
  '/icons/icon-512.png'
];

// Install event - precache app shell for offline support
self.addEventListener('install', (event) => {
  console.log('[Service Worker] Install event - precaching app shell');
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => {
        console.log('[Service Worker] Precaching:', PRECACHE_URLS);
        return cache.addAll(PRECACHE_URLS);
      })
      .then(() => {
        console.log('[Service Worker] Precache complete');
        // Skip waiting to activate immediately
        return self.skipWaiting();
      })
      .catch((error) => {
        console.error('[Service Worker] Precache failed:', error);
      })
  );
});

// Activate event - clean up old caches
self.addEventListener('activate', (event) => {
  console.log('[Service Worker] Activate event');
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cacheName) => {
          if (cacheName !== CACHE_NAME) {
            console.log('[Service Worker] Deleting old cache:', cacheName);
            return caches.delete(cacheName);
          }
        })
      );
    })
  );
  self.clients.claim();
});

// Fetch event - minimal interception for PWA requirements
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Only intercept GET requests - let POST/PUT/DELETE go directly to network
  if (request.method !== 'GET') {
    return;
  }

  // DO NOT cache API requests to avoid multi-tenant data leakage
  // All API calls go directly to network
  if (url.pathname.startsWith('/api/')) {
    return;
  }

  // For navigation requests (HTML pages), try network first, then fallback to /index.html
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .catch(() => {
          // If offline, return the app shell
          return caches.match('/index.html').then((response) => {
            if (response) {
              return response;
            }
            // If no cached index.html, fetch it
            return fetch('/index.html');
          });
        })
    );
    return;
  }

  // For all other resources (JS, CSS, images, etc.) - network first, cache fallback
  event.respondWith(
    fetch(request)
      .then((response) => {
        // Cache successful responses for offline use
        if (response && response.status === 200) {
          const responseToCache = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(request, responseToCache);
          });
        }
        return response;
      })
      .catch(() => {
        // Network failed, try cache
        return caches.match(request);
      })
  );
});

// Background sync for offline actions (future enhancement)
self.addEventListener('sync', (event) => {
  if (event.tag === 'sync-calls') {
    console.log('[Service Worker] Background sync: sync-calls');
    // Handle offline call queue
  }
  if (event.tag === 'sync-messages') {
    console.log('[Service Worker] Background sync: sync-messages');
    // Handle offline message queue
  }
});
