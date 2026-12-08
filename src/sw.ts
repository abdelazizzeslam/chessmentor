/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst } from 'workbox-strategies';

declare let self: ServiceWorkerGlobalScope;

export const ENGINE_CACHE_NAME = 'chessmentor-engine-v1';

void self.skipWaiting();
clientsClaim();

cleanupOutdatedCaches();

// Precache app shell, fonts, icons, and engine manifest.json (excludes large engine binaries)
precacheAndRoute(self.__WB_MANIFEST);

// Serve cached Stockfish WASM/JS worker files from dedicated verified cache offline
registerRoute(
  ({ url }) =>
    url.origin === self.location.origin &&
    url.pathname.startsWith('/engine/') &&
    !url.pathname.endsWith('manifest.json'),
  new CacheFirst({
    cacheName: ENGINE_CACHE_NAME,
    matchOptions: {
      ignoreSearch: true,
    },
  }),
);

// SPA offline navigation fallback
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('/index.html'), {
    denylist: [/^\/engine\//],
  }),
);
