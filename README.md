# ChessMentor — مدرب الشطرنج الشخصي (Milestone 1)

ChessMentor is a private, single-user, offline-first chess application powered by **Stockfish 19 WASM NNUE**, **`@lichess-org/chessground`**, **`chess.js`**, and **Dexie (IndexedDB)**, built with **Arabic RTL** as the default interface and **English LTR** as an instant language switch.

> **Current Status:** Milestone 1 (M1 — Core Chess Engine & Offline PWA) complete and verified.
> Milestones M2–M6 (Teacher Mode, Post-Game Review, Optional Lichess/AI, Training Hub, Advanced Modes) are planned sequentially.

---

## Key Features Implemented in M1

- **Real Local Stockfish 19 WASM NNUE**:
  - Runs locally inside a dedicated Web Worker (zero external CDN calls).
  - Automatic capability detection: uses **Full NNUE Multi-Threaded** (`stockfish-19.wasm`, ~94.5 MiB) when `crossOriginIsolated` + `SharedArrayBuffer` are available, and seamlessly falls back to **Full NNUE Single-Threaded** (`stockfish-19-single.wasm`, ~94.6 MiB) when cross-origin isolation is absent.
  - Optional **Lite NNUE** (`stockfish-19-lite-single.wasm`, ~1.8 MiB) available only via explicit user opt-in in Settings.
  - Typed UCI handshake probing actual engine options, priority job queue, search cancellation, stale-result guard, and tab-visibility suspension.
- **Ten Difficulty Levels (L1–L10, All Unlocked)**:
  - **L1–L3** (~800 / ~1000 / ~1200 approx.): Fixed-node MultiPV search with calibrated humanized move selection (avoids out-of-range `UCI_Elo` and absurd self-mates).
  - **L4–L9** (~1500 to ~2850 approx., including **L9 Carlsen Challenge**): `UCI_LimitStrength` + clamped `UCI_Elo` with device-profile search budgets.
  - **L10 (Stockfish Max)**: Unrestricted NNUE strength (`UCI_LimitStrength = false`, `Skill Level = 20`) within user-configurable search time.
  - *Note:* Displayed ratings are approximate UI benchmarks, not guaranteed FIDE ratings.
- **Interactive Board & Normal Play**:
  - Drag-and-drop and tap-to-move, legal move dots, last-move and check highlights, promotion picker, optional move confirmation, board flip, captured pieces & material balance, move history navigation, precision chess clocks (`3+2`, `5+3`, `10+0`, `15+10`, `Unlimited`, custom), resign, draw offers, takebacks, and PGN copy/download.
  - Teacher coaching hints and evaluation bar are hidden by default in Normal Play.
- **Local Persistence & Offline PWA Readiness**:
  - Games, moves, settings, active unfinished match snapshots, and achievements stored locally in IndexedDB (`ChessMentorDB` via Dexie v4).
  - `vite-plugin-pwa` (`injectManifest` + Workbox) precaches app shell, self-hosted fonts, icons, and `engine/manifest.json`, while `chessmentor-engine-v1` Cache Storage downloads and verifies Stockfish JS/WASM with streaming progress and SHA-256 checksums.
  - Startup integrity audit re-checks Cache Storage on every boot so cache eviction is immediately surfaced rather than masked by stale flags.

---

## Requirements & Storage Layout

- **Node.js**: Verified on `v22.23.1` (`npm 10.9.8`).
  - *Note on `@lichess-org/chessground@10.5.0`*: Its package metadata declares `engines.node >= 24` for its upstream build tooling, while its published ESM/TypeScript browser bundle compiles and passes full Vite 8 + TypeScript 6 + Vitest + Playwright tests cleanly under Node `22.23.1`.
- **D: Drive Configuration**: Project `.npmrc` sets `cache=D:\npm-cache` and `save-exact=true`. For Windows environments with tight `C:` space, set `TEMP=D:\temp`, `TMP=D:\temp`, and `PLAYWRIGHT_BROWSERS_PATH=D:\playwright-browsers`.

---

## Setup & Available Scripts

```bash
npm install
npm run dev
```

| Script | Purpose |
|---|---|
| `npm run prepare:engine` | Copies Stockfish 19 WASM/JS binaries from `node_modules/stockfish/bin` to `public/engine/` and generates `public/engine/manifest.json` with exact sizes & SHA-256 digests |
| `npm run prepare:icons` | Generates local PNG and SVG PWA icons in `public/icons/` |
| `npm run dev` | Prepares engine assets and starts Vite 8 dev server |
| `npm run build` | Prepares engine assets, runs `tsc -b`, builds production bundle + `dist/sw.js` |
| `npm run preview` | Serves the production build at `http://127.0.0.1:4173` with COOP/COEP headers |
| `npm run typecheck` | Runs strict TypeScript checks (`tsc -b --noEmit`) |
| `npm run lint` | Runs ESLint 10 across TypeScript and React sources |
| `npm test` | Runs Vitest unit tests (`tests/unit/`) |
| `npm run calibrate:levels` | Runs reproducible real-Stockfish ACPL benchmarks and alternating-color L1–L4 calibration matches |
| `npm run test:e2e` | Runs Playwright desktop & mobile E2E tests against `npm run preview` (real WASM + offline PWA + eviction tests) |

---

## Preparing Offline Engine & Verifying Airplane Mode

1. Build and serve the production bundle (Service Workers are intentionally disabled in `dev` and tested on `preview`):
   ```bash
   npm run build
   npm run preview
   ```
2. Open `http://127.0.0.1:4173` in Chrome/Edge.
3. Navigate to **الإعدادات (Settings)** -> **Offline Readiness Manager (PWA)** and click **تجهيز وتنزيل المحرك أوفلاين الآن (Download & Prepare Engine Offline)**.
4. Wait for the ~94.5 MiB download and SHA-256 integrity check to finish until the header badge reads **جاهز للعمل بدون إنترنت / Offline Ready**.
5. **Airplane-Mode Test**: Disable Wi-Fi / enable Airplane Mode (or DevTools -> Network -> Offline), reload the page, confirm the startup audit still reports **Offline Ready**, and play a full match against Stockfish with zero network traffic.

### Installing as a Mobile PWA
- **Android (Chrome/Edge)**: Open the deployed HTTPS URL (or localhost port-forwarded via USB debugging), prepare offline assets in Settings, and tap **Add to Home Screen / Install App** from the browser menu.
- **iOS (Safari)**: Open in Safari, prepare offline assets in Settings, tap **Share -> Add to Home Screen**. *(Note: iOS Safari may evict large caches under device storage pressure; ChessMentor automatically checks integrity on every launch.)*

---

## Deployment & COOP/COEP Headers

To enable Multi-Threaded Stockfish (`SharedArrayBuffer`), configure your static host (Cloudflare Pages, Netlify, Vercel, Nginx) to send:
```http
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```
If your host cannot send these headers, ChessMentor automatically falls back to **Stockfish 19 Full NNUE Single-Threaded** without losing NNUE playing strength.

---

## Security & Third-Party Licensing

- **Workbox Build-Time Audit**: `npm audit --omit=dev` reports **0 runtime vulnerabilities**. `npm audit` reports 4 moderate build-time advisories inside `vite-plugin-pwa@2.0.0 -> workbox-build@7.4.1 -> glob@11.1.0 -> minimatch@10.2.6` (`No fix available` upstream without breaking changes). No blind overrides are applied; build inputs are strictly trusted local files and `dist/sw.js` precache output is verified on build.
- **License (`GPL-3.0-only`)**: Because ChessMentor bundles `stockfish@19.0.1` (`GPL-3.0`) and `@lichess-org/chessground@10.5.0` (`GPL-3.0-or-later`), the combined project is licensed under **GPL-3.0-only** ([LICENSE](./LICENSE)). See [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) for full dependency versions, SPDX licenses, and future Capacitor APK corresponding-source obligations.
