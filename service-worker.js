/*
 * Service Worker for Pharmacy Expiry Tracker PWA
 *
 * Caches the core assets of the application so it can run offline. A simple
 * cache-first strategy is used for application shell files (index.html, CSS,
 * JS, manifest, icon and the product database). For any other requests,
 * the service worker will simply fetch from the network. This approach
 * ensures that the user always receives the latest data when online while
 * maintaining offline functionality.
 */

const CACHE_NAME = 'pharmacy-expiry-cache-v1';
const ASSETS = [
  '/',
  '/index.html',
  '/style.css',
  '/app.js',
  '/manifest.json',
  '/products.json',
  '/icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS);
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    })
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // For navigation requests or requests to our origin, try cache first
  if (url.origin === location.origin) {
    event.respondWith(
      caches.match(request).then((cachedResponse) => {
        return (
          cachedResponse ||
          fetch(request).catch(() => {
            // If network fails and there is no cached response, just return
            // a fallback response. Here we return the cached home page.
            return caches.match('/index.html');
          })
        );
      })
    );
  } else {
    // For external requests, bypass caching (network-only)
    event.respondWith(fetch(request));
  }
});