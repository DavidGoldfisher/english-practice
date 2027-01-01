// Service worker: lets the app open without an internet connection.
//
// The page itself is fetched from the network first, so a new index.html shows
// up on the next launch with no version number to bump here. The cached copy is
// used only when the network fails or is too slow.
// Word data is not handled here; it lives in localStorage and Firestore.

const CACHE = 'ep-beta-v1';
const PAGE = './';
const PAGE_TIMEOUT_MS = 3000;
const ASSETS = [
    'manifest.webmanifest',
    'icons/icon-192.png',
    'icons/icon-512.png',
    'icons/icon-maskable-512.png',
    'icons/apple-touch-icon.png',
    '../vendor/firebase-10.7.1/firebase-app-compat.js',
    '../vendor/firebase-10.7.1/firebase-auth-compat.js',
    '../vendor/firebase-10.7.1/firebase-firestore-compat.js'
];

self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE);
        await cache.addAll([PAGE, ...ASSETS].map(url => new Request(url, { cache: 'no-cache' })));
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        // github.io hosts every project of the account on one origin, so only
        // delete caches that belong to this app.
        const names = await caches.keys();
        await Promise.all(names
            .filter(name => name.startsWith('ep-beta-') && name !== CACHE)
            .map(name => caches.delete(name)));
        await self.clients.claim();
    })());
});

function isAppPage(url) {
    const scope = new URL(self.registration.scope);
    return url.origin === scope.origin &&
        (url.pathname === scope.pathname || url.pathname === scope.pathname + 'index.html');
}

async function fetchPage() {
    const response = await fetch(PAGE, { cache: 'no-cache' });
    if (!response.ok || response.redirected) throw new Error('Unexpected page response: ' + response.status);
    const cache = await caches.open(CACHE);
    await cache.put(PAGE, response.clone());
    return response;
}

async function pageResponse(network) {
    const timeout = new Promise(resolve => setTimeout(resolve, PAGE_TIMEOUT_MS));
    const fresh = await Promise.race([network.catch(() => null), timeout]);
    if (fresh) return fresh;
    const cached = await (await caches.open(CACHE)).match(PAGE);
    return cached || network;
}

async function assetResponse(request) {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
}

self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);

    if (request.mode === 'navigate') {
        if (!isAppPage(url)) return;
        const network = fetchPage();
        event.waitUntil(network.catch(() => {}));
        event.respondWith(pageResponse(network));
        return;
    }

    // Icons and libraries: their content never changes under the same path.
    // Everything else (Firebase, Google Translate) goes straight to the network.
    const scopePath = new URL(self.registration.scope).pathname;
    const isAsset = url.origin === self.location.origin &&
        (url.pathname.startsWith(scopePath + 'icons/') ||
         url.pathname.startsWith(new URL('../vendor/', self.registration.scope).pathname) ||
         url.pathname === scopePath + 'manifest.webmanifest');
    if (isAsset) event.respondWith(assetResponse(request));
});
