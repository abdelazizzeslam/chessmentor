import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

function normalizeBase(raw: string): string {
  const withLeading = raw.startsWith('/') ? raw : `/${raw}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_');
  const basePath = normalizeBase(env.VITE_BASE_URL || '/');

  return {
    base: basePath,
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        registerType: 'autoUpdate',
        injectRegister: 'auto',
        injectManifest: {
          globPatterns: ['**/*.{js,css,html,svg,png,woff,woff2,json,ico}'],
          globIgnores: ['**/engine/*.wasm', '**/engine/*.js'],
          maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
        },
        manifest: {
          id: basePath,
          name: 'ChessMentor — مدرب الشطرنج الشخصي',
          short_name: 'ChessMentor',
          description:
            'Offline-first personal chess game, Stockfish 19 opponent, and training suite.',
          dir: 'rtl',
          lang: 'ar',
          start_url: basePath,
          scope: basePath,
          display: 'standalone',
          orientation: 'any',
          background_color: '#0b1120',
          theme_color: '#0f172a',
          icons: [
            {
              src: `${basePath}icons/icon-192.png`,
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${basePath}icons/icon-512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${basePath}icons/icon-maskable-512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
            {
              src: `${basePath}icons/icon.svg`,
              sizes: 'any',
              type: 'image/svg+xml',
              purpose: 'any',
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
    ],
    server: {
      headers: isolationHeaders,
    },
    preview: {
      host: '127.0.0.1',
      port: 4173,
      headers: isolationHeaders,
    },
  };
});
