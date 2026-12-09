# Third-Party Notices & License Compliance — ChessMentor

ChessMentor is a local-first personal chess application distributed under the **GNU General Public License v3.0 only (`GPL-3.0-only`)**.
See [LICENSE](./LICENSE) for the full GPL-3.0 text.

## SPDX Compatibility Analysis

- **Stockfish (`stockfish@19.0.1`)** is licensed under **`GPL-3.0`** (`Copying.txt` in `stockfish`, GPL-3.0-only).
- **Chessground (`@lichess-org/chessground@10.5.0`)** is licensed under **`GPL-3.0-or-later`**.
- **chess.js (`chess.js@1.4.0`)** is licensed under **`BSD-2-Clause`** (GPLv3-compatible).
- **Dexie (`dexie@4.4.7`, `dexie-react-hooks@4.4.0`)** is licensed under **`Apache-2.0`** (explicitly GPLv3-compatible per FSF).
- **React, Vite, Tailwind CSS, Workbox, Zustand, Zod, Vitest** are licensed under **`MIT`** (GPLv3-compatible).
- **Lucide React (`lucide-react@1.89.0`)** is licensed under **`ISC`** (GPLv3-compatible).
- **Self-hosted Fonts (`@fontsource/ibm-plex-sans-arabic`, `@fontsource/jetbrains-mono`)** are licensed under **`OFL-1.1`**.

Because `stockfish@19.0.1` is `GPL-3.0` (only) while `@lichess-org/chessground@10.5.0` is `GPL-3.0-or-later` and all remaining dependencies are GPL-3.0-compatible, the combined work is licensed under **`GPL-3.0-only`**.

---

## Bundled Runtime Packages & Assets

| Component | Exact Version | SPDX License | Upstream / Attribution |
|---|---|---|---|
| `stockfish` (Stockfish.js WASM NNUE) | `19.0.1` | `GPL-3.0` | Copyright (c) 2026 Chess.com, LLC; Nathan Rugg (`nmrugg/stockfish.js`). Based on Stockfish (c) T. Romstad, M. Costalba, J. Kiiski, G. Linscott and contributors. |
| `@lichess-org/chessground` (including `cburnett` CSS/SVG piece assets) | `10.5.0` | `GPL-3.0-or-later` | Copyright (c) Lichess Team (`github.com/lichess-org/chessground`). Piece artwork (`cburnett` SVG set) derived from Colin M.L. Burnett (`GPL-2.0-or-later` / `CC BY-SA 3.0`, distributed with Chessground under GPL-3.0-or-later). |
| `chess.js` | `1.4.0` | `BSD-2-Clause` | Copyright (c) Jeff Hlywa (`github.com/jhlywa/chess.js`). |
| `react`, `react-dom` | `19.3.1` | `MIT` | Meta Platforms, Inc. and affiliates. |
| `dexie`, `dexie-react-hooks` | `4.4.7` / `4.4.0` | `Apache-2.0` | David Fahlander (`dexie.org`). |
| `zustand` | `5.1.0` | `MIT` | Poimandres contributors. |
| `zod` | `4.6.7` | `MIT` | Colin McDonnell. |
| `lucide-react` | `1.89.0` | `ISC` | Lucide Contributors. |
| `workbox-core`, `workbox-precaching`, `workbox-routing`, `workbox-strategies`, `workbox-window` | `7.4.1` | `MIT` | Google LLC (`Workbox`). |
| `@fontsource/ibm-plex-sans-arabic` | `5.3.1` | `OFL-1.1` | IBM Corp. / Fontsource. |
| `@fontsource/jetbrains-mono` | `5.3.1` | `OFL-1.1` | JetBrains s.r.o. / Fontsource. |
| `lichess-org/chess-openings` (`openings-eco.json`) | `master` (3,865 ECO entries) | `CC0-1.0` | Lichess Open Database (`github.com/lichess-org/chess-openings`), Public Domain Dedication. |
| ChessMentor Curated Training Datasets (`opening-guides.json`, `puzzles-starter.json`, `puzzles-pack-advanced.json`, `endgames-core.json`) | `1.0` | `CC0-1.0` | Locally authored & Stockfish-19-verified starter/advanced puzzles (22 tactics), 12 opening guides, and 12 endgame lessons, Public Domain Dedication. |

---

## Build & Development Dependencies (Not Bundled into Client Runtime)

- `vite@8.4.2`, `@vitejs/plugin-react@6.3.1`, `vite-plugin-pwa@2.0.0`, `tailwindcss@4.3.5`, `@tailwindcss/vite@4.3.5`, `vitest@5.1.2`, `@testing-library/react@16.3.3`, `@testing-library/jest-dom@8.0.0`, `eslint@10.16.0`, `typescript-eslint@8.75.0`, `eslint-plugin-react-hooks@7.1.1`, `eslint-plugin-react-refresh@0.5.8`, `prettier@3.10.2`, `jsdom@31.0.1` (`MIT`)
- `typescript@6.0.3`, `@playwright/test@1.65.2`, `fake-indexeddb@6.2.9` (`Apache-2.0`)

---

## Future APK / Binary Distribution Notice (GPL-3.0 Section 6)

If ChessMentor is ever packaged (for example via Capacitor into an Android `.apk`/`.aab`) and distributed to third parties beyond strictly personal private use, GPL-3.0 requires providing the complete **Corresponding Source** (including the ChessMentor source code, build scripts, and exact Stockfish + Chessground sources) along with the GPL-3.0 license notice and this `THIRD_PARTY_NOTICES.md`.
