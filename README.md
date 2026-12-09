# ChessMentor — مدرب الشطرنج الشخصي (M1–M6 Complete)

ChessMentor is a private, single-user, offline-first personal chess game, **Stockfish 19 WASM NNUE** engine opponent, Grandmaster-style coach, and personal training system powered by **`@lichess-org/chessground`**, **`chess.js`**, and **Dexie (IndexedDB)** — defaulting to **Arabic RTL (`dir="rtl"`)** with instant **English LTR (`dir="ltr"`)** and **Dark / Light** theme switching.

---

## Implemented Features (M1–M6)

- **Real Local Stockfish 19 WASM NNUE Engine (`src/engine/`)**:
  - Dedicated Web Worker with zero external CDN calls.
  - Automatic capability detection: **Full NNUE Multi-Threaded** (`stockfish-19.wasm`, ~94.5 MiB) when `crossOriginIsolated` + `SharedArrayBuffer` are available; seamless **Full NNUE Single-Threaded** (`stockfish-19-single.wasm`, ~94.6 MiB) fallback; optional explicit-opt-in **Lite NNUE** (`stockfish-19-lite-single.wasm`, ~1.8 MiB).
  - Typed UCI capability handshake, priority queue (`user_move` > `hint` > `candidate` > `postgame`), search cancellation, stale-result guard, and visibility pause.
- **10 Calibrated Difficulty Levels & Game Modes (`PlayPage`)**:
  - **L1–L3** (~800 / ~1000 / ~1200 approx.): Fixed-node MultiPV search with calibrated move selection (avoids out-of-range `UCI_Elo` and self-mates).
  - **L4–L9** (~1500 to ~2850 approx., including **L9 Carlsen Challenge**): `UCI_LimitStrength` + clamped `UCI_Elo` and configurable search profiles.
  - **L10 (Stockfish Max)**: Unrestricted NNUE strength (`UCI_LimitStrength = false`, `Skill Level = 20`) within configurable search time (`1000–10000 ms`).
  - **Normal Play**, **Teacher Mode**, **Carlsen Challenge**, **Stockfish Max**, **Piece Odds Mode** (`knight`, `rook`, `queen`), and **Blindfold Mode** (pieces hidden while coordinates and legal targets stay visible).
  - *Note:* Displayed ratings are approximate UI benchmarks calibrated for consistency, not official human/FIDE ratings.
- **Live Interactive Teacher Mode (`M2`)**:
  - Real Stockfish MultiPV top 3–5 candidate moves, Expected Score % evaluation bar, deterministic rule-based Arabic/English tactical & positional feature explanations (`offlineExplainer`), non-mutating **What-If Variation Preview** (`3–6` plies), **Progressive 3-Level Hints**, **Blunder Guard** confirmation dialog (threshold configurable), live **ECO Opening Recognition** (3,865 verified ECO entries + 12 bilingual opening guides), and honest **5-gate Brilliant** classification alongside Expected Score % move categories.
- **Post-Game Review & Personal Progress Dashboard (`M3`)**:
  - Cancellable Stockfish post-game batch analysis computing White/Black Expected Score % accuracy, interactive SVG evaluation swing graph, move classification tallies, critical moments, automatic **Mistake Bank** extraction, **Retry Mistakes** interactive drills, personal position notes, and long-term **Progress Dashboard** (recent accuracy trends, accuracy by opening, per-level win/draw/loss, recurring mistake weaknesses).
- **Optional Online Services & Grounded AI Coach (`M4`, 100% Optional)**:
  - Connectivity/User-Agent aware mode (`auto` / `online` / `offline`).
  - **Lichess Integration**: sequential queued client with strict `max(60s, Retry-After)` HTTP 429 cooldown for Cloud Eval, Masters/Lichess Opening Explorer (`explorer.lichess.org`, optional token sent only to Explorer when user enables authenticated requests), and Syzygy Tablebase (auth headers stripped).
  - **AI Grandmaster Coach (Gemini / Claude)**: **Recommended Personal Proxy Mode** (`docs/proxy-example/worker.js`) so API keys stay server-side, plus **Direct BYOK Mode** requiring explicit browser-risk acknowledgment (`sessionStorage`/memory by default, optional explicit IndexedDB opt-in). All AI output is validated with Zod, grounded strictly in Stockfish MultiPV/chess.js facts, cached in IndexedDB, and gracefully falls back to `offlineExplainer` whenever offline.
- **Personalized Training Hub & Analysis Board (`M5` & `M6`)**:
  - **Mistake Bank**: SM-2 spaced repetition weighted by recurring weakness frequency, category/favorites filters, solve streak tracking.
  - **Puzzles**: Offline verified `puzzles-starter.json` (18 puzzles covering all 12 tactical themes) + on-demand offline/cached `puzzles-pack-advanced.json` pack installer, streak & puzzle rating tracking.
  - **Opening Trainer**: Drill verified ECO lines and interactive 12-guide repertoire trees.
  - **Endgame Lab**: 12 curated offline endgame lessons (`Lucena`, `Philidor`, `Opposition`, `Key Squares`, `Rule of the Square`, `Queen vs Pawn`, `KR vs K`, `KQ vs K`, `B+N vs K`, etc.) with interactive step demos and "Play vs Stockfish" practice.
  - **Coordinate Trainer**: Timed 30s drill on White/Black board perspectives tracking accuracy and high score.
  - **Analysis Board**: Free FEN/PGN loading, branching variation tree, live Stockfish MultiPV lines, position notes & favorites, optional Lichess Cloud/Explorer/Tablebase lookup, and "Continue vs Stockfish from here".
- **UX, Themes & Mobile Shell (`M6`)**:
  - 4 board themes (**Classic Brown**, **Cool Slate**, **Tournament Emerald**, **Warm Walnut**), **Screen Wake Lock** during active matches (graceful fallback when unsupported), full JSON Backup/Restore + PGN Import/Export, and **`capacitor.config.ts`** ready for optional Android APK wrapping.

---

## Requirements & Storage Layout

- **Node.js**: Verified on `v22.23.1` (`npm 10.9.8`).
  - *Compatibility Note:* `@lichess-org/chessground@10.5.0` declares `engines.node >= 24` in upstream package metadata for its own build scripts; its shipped ESM/TypeScript browser bundle compiles and passes full Vite 8 + TypeScript 6 + Vitest + Playwright verification cleanly under Node `22.23.1`.
- **Disk Layout (Windows)**: `.npmrc` sets `cache=D:\npm-cache` and `save-exact=true`. Keeping `TEMP=D:\temp`, `TMP=D:\temp`, and `PLAYWRIGHT_BROWSERS_PATH=D:\playwright-browsers` keeps `C:` usage minimal.

---

## Setup & Verification Commands

```bash
npm install
npm run dev
```

| Script | Purpose |
|---|---|
| `npm run prepare:engine` | Copies Stockfish 19 WASM/JS builds from `node_modules/stockfish/bin` to `public/engine/` and writes `manifest.json` with exact SHA-256 checksums |
| `npm run prepare:icons` | Generates local SVG/PNG PWA icons in `public/icons/` |
| `npm run build` | Prepares engine assets, compiles TypeScript (`tsc -b`), and builds `dist/` + `dist/sw.js` |
| `npm run preview` | Serves production `dist/` at `http://127.0.0.1:4173` with COOP/COEP headers |
| `npm run typecheck` | Strict `tsc -b --noEmit` across app + test files |
| `npm run lint` | ESLint 10 type-checked lint across TypeScript & React sources |
| `npm test` | Vitest unit/integration suite (`tests/unit/`) |
| `node scripts/verify-datasets.mjs` | Verifies every puzzle and endgame lesson with `chess.js` + real Stockfish 19 |
| `npm run calibrate:levels` | Real Stockfish ACPL & alternating-color L1–L4 calibration suite |
| `npm run test:e2e` | Playwright desktop (`1280x800`) + mobile (`412x915`) end-to-end suite (including true offline & cache eviction) |

---

## Phone PWA Installation & Offline Airplane-Mode Verification

1. Build & serve production assets (Service Workers run on `preview` / HTTPS hosts, not `dev`):
   ```bash
   npm run build
   npm run preview
   ```
2. Open Settings -> **Offline Readiness Manager (PWA)** and click **تجهيز وتنزيل المحرك أوفلاين الآن / Download & Prepare Engine Offline**.
3. Wait until the ~94.5 MiB engine JS/WASM assets pass SHA-256 verification (`chessmentor-engine-v1` Cache Storage) and the header pill reads **جاهز للعمل بدون إنترنت / Offline Ready**.
4. **Install on Android (Chrome/Edge)**: Open your HTTPS host (or localhost via `adb reverse` / USB port forwarding) -> prepare offline assets -> tap **Add to Home Screen / Install App**.
5. **Install on iOS (Safari)**: Open in Safari -> prepare offline assets -> tap **Share -> Add to Home Screen** *(Safari may evict unused caches under low storage; ChessMentor audits Cache Storage on every startup and alerts immediately if eviction occurred)*.
6. **Airplane Mode Check**: Enable Airplane Mode (or DevTools -> Offline), reload, confirm status remains **Offline Ready**, and play a full game + puzzles + analysis completely offline.

---

## Optional AI Coach & Lichess Security Model

- **Recommended — Personal Proxy Mode (`docs/proxy-example/worker.js`)**: Deploy the minimal Cloudflare Worker/Node relay with your Gemini/Claude secret in worker environment variables and restrict CORS to your domain. The browser never holds your API key.
- **Alternative — Direct BYOK Mode**: Allowed only after checking an explicit browser-security acknowledgment in Settings. By default, keys stay in memory/session only and clear when the tab closes; saving across sessions in IndexedDB requires a second explicit opt-in checkbox.
- **No Cloud Auth Required for Core**: Normal Play, Teacher Mode, Post-Game Review, Mistakes, Starter Puzzles, Openings, Endgames, and Analysis all run 100% locally offline without accounts or API keys.

---

## Backup, Restore & PGN Import/Export

- In **الإعدادات / Settings -> Backup & Restore**:
  - **Export Full Backup (`.json`)**: Exports all games, moves, mistakes, notes, puzzles, training sessions, settings, and achievements (never exports API secrets).
  - **Import / Restore (`.json`)**: Validates structure with Zod and merges records safely with UUID/`(gameId, ply)` deduplication.
  - **Import / Export PGN**: Import external `.pgn` text into local Review/Mistake analysis or copy/download match PGNs directly from Play.

---

## Deployment Headers (COOP/COEP) & Optional Capacitor Android APK

### Static Web Hosting Headers
Send these HTTP response headers on HTML and engine assets to enable **Stockfish 19 Full NNUE Multi-Threaded** (`SharedArrayBuffer`):
```http
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```
On static hosts without custom COOP/COEP headers, ChessMentor automatically falls back to **Stockfish 19 Full NNUE Single-Threaded** (`stockfish-19-single.wasm`).

### Optional Android APK Packaging via Capacitor (`capacitor.config.ts`)
1. Run `npm run build` so `dist/` (including `public/engine/` WASM files) is populated.
2. Add Capacitor locally (`npm install @capacitor/core @capacitor/cli @capacitor/android`), run `npx cap add android`, `npx cap sync`, and build with Android Studio / Gradle.
3. **License Obligation**: Because Stockfish (`GPL-3.0`) and `@lichess-org/chessground` (`GPL-3.0-or-later`) are bundled inside the APK, any distribution of an APK/AAB beyond strictly private personal use requires providing full **Corresponding Source** and license notices per **GPL-3.0 Section 6**.

---

## Security & Third-Party Licensing

- `npm audit --omit=dev`: **0 runtime vulnerabilities**.
- `npm audit`: **4 moderate build-time advisories** inside `vite-plugin-pwa@2.0.0 -> workbox-build@7.4.1 -> glob@11.1.0 -> minimatch@10.2.6` (no upstream non-breaking fix; no blind overrides used; build inputs are trusted local files only).
- **Project License**: **`GPL-3.0-only`** ([LICENSE](./LICENSE)) with full third-party attribution in [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).
