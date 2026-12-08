import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Chess } from 'chess.js';

const OUT_DIR = resolve(process.cwd(), 'public', 'datasets');
mkdirSync(OUT_DIR, { recursive: true });

const VOLUMES = ['a', 'b', 'c', 'd', 'e'];
const BASE_URL = 'https://raw.githubusercontent.com/lichess-org/chess-openings/master';

function fenToEpd(fen) {
  return fen.split(' ').slice(0, 4).join(' ');
}

function deriveFamily(name) {
  const idx = name.indexOf(':');
  return (idx > 0 ? name.slice(0, idx) : name).trim();
}

async function main() {
  const byEpd = {};
  let totalRows = 0;

  for (const vol of VOLUMES) {
    const url = `${BASE_URL}/${vol}.tsv`;
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Failed to fetch ${url}: HTTP ${res.status}`);
    }
    const text = await res.text();
    const lines = text.split(/\r?\n/).filter(Boolean);
    // Skip header: eco\tname\tpgn
    for (let i = 1; i < lines.length; i += 1) {
      const parts = lines[i].split('\t');
      if (parts.length < 3) continue;
      const eco = parts[0].trim();
      const name = parts[1].trim();
      const pgn = parts[2].trim();
      if (!eco || !name || !pgn) continue;

      const chess = new Chess();
      try {
        chess.loadPgn(pgn, { strict: false });
      } catch {
        continue;
      }

      const epd = fenToEpd(chess.fen());
      const uciMoves = chess.history({ verbose: true }).map((m) => m.lan);
      if (!byEpd[epd]) {
        byEpd[epd] = {
          eco,
          name,
          family: deriveFamily(name),
          pgn,
          uci: uciMoves,
          plyCount: uciMoves.length,
        };
        totalRows += 1;
      }
    }
  }

  if (totalRows < 1000) {
    throw new Error(`Expected >= 1000 openings from lichess-org/chess-openings, got ${totalRows}`);
  }

  const outPath = resolve(OUT_DIR, 'openings-eco.json');
  writeFileSync(
    outPath,
    JSON.stringify({
      source: 'https://github.com/lichess-org/chess-openings',
      license: 'CC0-1.0',
      count: totalRows,
      entries: byEpd,
    }),
    'utf8',
  );
  console.log(`[build-opening-dataset] Wrote ${totalRows} verified ECO openings to ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
