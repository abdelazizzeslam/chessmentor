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

const scopeUrl = new URL(self.registration.scope);
const enginePrefixPath = new URL('engine/', scopeUrl).pathname;
const indexPath = new URL('index.html', scopeUrl).pathname;
const escapedEnginePrefix = enginePrefixPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Precache app shell, fonts, icons, datasets, and engine manifest.json (excludes large engine binaries)
precacheAndRoute(self.__WB_MANIFEST);

// Serve cached Stockfish WASM/JS worker files from dedicated verified cache offline
registerRoute(
  ({ url }) =>
    url.origin === self.location.origin &&
    url.pathname.startsWith(enginePrefixPath) &&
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
  new NavigationRoute(createHandlerBoundToURL(indexPath), {
    denylist: [new RegExp(`^${escapedEnginePrefix}`)],
  }),
);
