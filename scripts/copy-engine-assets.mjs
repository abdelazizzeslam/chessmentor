import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = process.cwd();
const BIN_DIR = resolve(ROOT, 'node_modules', 'stockfish', 'bin');
const OUT_DIR = resolve(ROOT, 'public', 'engine');

const BUILD_SPECS = [
  {
    id: 'full-mt',
    label: 'Stockfish 19 Full NNUE (Multi-Thread)',
    requiresCOI: true,
    required: true,
    files: [
      { name: 'stockfish-19.js', contentType: 'application/javascript' },
      { name: 'stockfish-19.wasm', contentType: 'application/wasm' },
    ],
  },
  {
    id: 'full-st',
    label: 'Stockfish 19 Full NNUE (Single-Thread)',
    requiresCOI: false,
    required: true,
    files: [
      { name: 'stockfish-19-single.js', contentType: 'application/javascript' },
      { name: 'stockfish-19-single.wasm', contentType: 'application/wasm' },
    ],
  },
  {
    id: 'lite-st',
    label: 'Stockfish 19 Lite NNUE (Single-Thread Compact)',
    requiresCOI: false,
    required: false,
    files: [
      { name: 'stockfish-19-lite-single.js', contentType: 'application/javascript' },
      { name: 'stockfish-19-lite-single.wasm', contentType: 'application/wasm' },
    ],
  },
];

function sha256File(filePath) {
  const hash = createHash('sha256');
  hash.update(readFileSync(filePath));
  return hash.digest('hex');
}

function main() {
  if (!existsSync(BIN_DIR)) {
    throw new Error(`Stockfish bin directory not found at: ${BIN_DIR}`);
  }

  mkdirSync(OUT_DIR, { recursive: true });

  const pkg = JSON.parse(readFileSync(resolve(ROOT, 'node_modules', 'stockfish', 'package.json'), 'utf8'));
  const builds = {};

  for (const spec of BUILD_SPECS) {
    const allExist = spec.files.every((f) => existsSync(resolve(BIN_DIR, f.name)));
    if (!allExist) {
      if (spec.required) {
        const missing = spec.files.filter((f) => !existsSync(resolve(BIN_DIR, f.name))).map((f) => f.name);
        throw new Error(`Missing required Stockfish build "${spec.id}": ${missing.join(', ')}`);
      }
      console.log(`[prepare:engine] Optional build "${spec.id}" not present; skipping.`);
      continue;
    }

    const manifestFiles = [];
    let totalBytes = 0;

    for (const file of spec.files) {
      const src = resolve(BIN_DIR, file.name);
      const dest = resolve(OUT_DIR, file.name);
      copyFileSync(src, dest);
      const size = statSync(dest).size;
      const sha256 = sha256File(dest);
      totalBytes += size;
      manifestFiles.push({
        name: file.name,
        path: `/engine/${file.name}`,
        size,
        sha256,
        contentType: file.contentType,
      });
    }

    builds[spec.id] = {
      id: spec.id,
      label: spec.label,
      requiresCOI: spec.requiresCOI,
      totalBytes,
      files: manifestFiles,
    };
  }

  const manifest = {
    engineVersion: pkg.version,
    generatedAt: new Date().toISOString(),
    builds,
  };

  writeFileSync(resolve(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log(
    `[prepare:engine] Copied ${Object.keys(builds).length} Stockfish ${pkg.version} builds to public/engine/ and wrote manifest.json.`,
  );
}

main();
