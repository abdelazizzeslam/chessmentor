import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Chess } from 'chess.js';

const ENGINE_PATH = resolve(process.cwd(), 'node_modules', 'stockfish', 'bin', 'stockfish-19-single.js');

const errors = [];

function validateDatasetFile(relPath, itemsKey, movesField) {
  const fullPath = resolve(process.cwd(), relPath);
  const raw = JSON.parse(readFileSync(fullPath, 'utf8'));
  const items = raw[itemsKey];
  if (!Array.isArray(items) || items.length === 0) {
    errors.push(`Dataset ${relPath} has no items in "${itemsKey}"`);
    return [];
  }

  for (const item of items) {
    let chess;
    try {
      chess = new Chess(item.fen);
    } catch (err) {
      errors.push(`Invalid FEN in ${relPath} (${item.id}): ${item.fen} -> ${err.message}`);
      continue;
    }

    const moves = item[movesField];
    if (!Array.isArray(moves) || moves.length === 0) {
      errors.push(`Missing moves in ${relPath} (${item.id})`);
      continue;
    }

    for (let i = 0; i < moves.length; i += 1) {
      const uci = moves[i];
      try {
        chess.move({
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          promotion: uci[4],
        });
      } catch (err) {
        errors.push(`Illegal move "${uci}" at index ${i} in ${relPath} (${item.id}): ${err.message}`);
        break;
      }
    }
  }
  return items;
}

async function verifyWithStockfish(puzzles, endgames) {
  const proc = spawn(process.execPath, [ENGINE_PATH], { stdio: ['pipe', 'pipe', 'pipe'] });
  let buf = '';
  let waiters = [];
  let lastScore = null;

  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (chunk) => {
    buf += chunk;
    const lines = buf.split(/\r?\n/);
    buf = lines.pop() ?? '';
    for (const line of lines) {
      const t = line.trim();
      if (!t) continue;
      if (t.startsWith('info ') && t.includes(' score ')) {
        const tokens = t.split(/\s+/);
        const sIdx = tokens.indexOf('score');
        if (sIdx !== -1 && tokens[sIdx + 1] && tokens[sIdx + 2]) {
          lastScore = {
            kind: tokens[sIdx + 1],
            val: Number.parseInt(tokens[sIdx + 2], 10),
          };
        }
      }
      for (const w of waiters) w(t);
    }
  });

  const send = (cmd) => proc.stdin.write(cmd + '\n');
  const waitFor = (pred) =>
    new Promise((res, rej) => {
      const timer = setTimeout(() => rej(new Error('Stockfish verify timeout')), 15000);
      const fn = (line) => {
        if (pred(line)) {
          clearTimeout(timer);
          waiters = waiters.filter((w) => w !== fn);
          res(line);
        }
      };
      waiters.push(fn);
    });

  send('uci');
  await waitFor((l) => l === 'uciok');
  send('isready');
  await waitFor((l) => l === 'readyok');

  for (const p of puzzles) {
    console.log(`[verify-sf] puzzle ${p.id}`);
    lastScore = null;
    send(`position fen ${p.fen}`);
    send('go movetime 150');
    const bmLine = await waitFor((l) => l.startsWith('bestmove '));
    const bestmove = bmLine.split(/\s+/)[1];
    const checkChess = new Chess(p.fen);
    checkChess.move({
      from: p.movesUci[0].slice(0, 2),
      to: p.movesUci[0].slice(2, 4),
      promotion: p.movesUci[0][4],
    });
    if (!checkChess.isGameOver() && bestmove !== p.movesUci[0]) {
      send(`position fen ${p.fen} moves ${p.movesUci[0]}`);
      lastScore = null;
      send('go movetime 120');
      await waitFor((l) => l.startsWith('bestmove '));
      if (lastScore && lastScore.kind === 'cp' && -lastScore.val < 0) {
        errors.push(`Stockfish reports puzzle ${p.id} move ${p.movesUci[0]} is not advantageous (cp=${-lastScore.val}, sfBest=${bestmove})`);
      }
    }
  }

  for (const eg of endgames) {
    console.log(`[verify-sf] endgame ${eg.id}`);
    lastScore = null;
    send(`position fen ${eg.fen}`);
    send('go depth 14');
    await waitFor((l) => l.startsWith('bestmove '));
    if (eg.goalType === 'win' && lastScore && lastScore.kind === 'cp' && lastScore.val < 20) {
      errors.push(`Endgame ${eg.id} expected winning position, got cp=${lastScore.val}`);
    }
  }

  send('quit');
  proc.kill();
}

const starterPuzzles = validateDatasetFile('public/datasets/puzzles-starter.json', 'puzzles', 'movesUci');
const pack2Puzzles = validateDatasetFile('public/datasets/puzzles-pack-advanced.json', 'puzzles', 'movesUci');
const endgames = validateDatasetFile('public/datasets/endgames-core.json', 'lessons', 'demoMovesUci');

if (errors.length === 0) {
  await verifyWithStockfish([...starterPuzzles, ...pack2Puzzles], endgames);
}

if (errors.length > 0) {
  console.error(errors.join('\n'));
  process.exit(1);
}

console.log(
  `[verify-datasets] Verified ${starterPuzzles.length} starter puzzles, ${pack2Puzzles.length} pack-2 puzzles, and ${endgames.length} endgame lessons (chess.js + Stockfish 19).`,
);
