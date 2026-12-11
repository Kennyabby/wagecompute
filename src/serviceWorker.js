// serviceWorker.js
// self is this worker's own global scope, which is what a service worker
// is meant to use; the rule exists to catch the browser-window case.
/* eslint-disable no-restricted-globals */
self.addEventListener('install', (event) => {
    self.skipWaiting(); // Forces the new version to activate immediately
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((cacheNames) => {
            return Promise.all(
                cacheNames.map((cacheName) => caches.delete(cacheName))
            );
        })
    );
});

self.addEventListener('fetch', (event) => {
    event.respondWith(
        caches.match(event.request).then((response) => {
            return response || fetch(event.request);
        })
    );
});
