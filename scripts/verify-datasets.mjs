import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Chess } from 'chess.js';

function validateDatasetFile(relPath, itemsKey, movesField) {
  const fullPath = resolve(process.cwd(), relPath);
  const raw = JSON.parse(readFileSync(fullPath, 'utf8'));
  const items = raw[itemsKey];
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error(`Dataset ${relPath} has no items in "${itemsKey}"`);
  }

  for (const item of items) {
    let chess;
    try {
      chess = new Chess(item.fen);
    } catch (err) {
      throw new Error(`Invalid FEN in ${relPath} (${item.id}): ${item.fen} -> ${err.message}`);
    }

    const moves = item[movesField];
    if (!Array.isArray(moves) || moves.length === 0) {
      throw new Error(`Missing moves in ${relPath} (${item.id})`);
    }

    for (let i = 0; i < moves.length; i += 1) {
      const uci = moves[i];
      const moved = chess.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci[4],
      });
      if (!moved) {
        throw new Error(`Illegal move "${uci}" at index ${i} in ${relPath} (${item.id})`);
      }
    }
  }
  return items.length;
}

const starterCount = validateDatasetFile('public/datasets/puzzles-starter.json', 'puzzles', 'movesUci');
const pack2Count = validateDatasetFile('public/datasets/puzzles-pack-advanced.json', 'puzzles', 'movesUci');
const endgameCount = validateDatasetFile('public/datasets/endgames-core.json', 'lessons', 'demoMovesUci');

console.log(
  `[verify-datasets] Verified ${starterCount} starter puzzles, ${pack2Count} pack-2 puzzles, and ${endgameCount} endgame lessons with chess.js.`,
);
