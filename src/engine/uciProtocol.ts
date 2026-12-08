import type { EngineScore } from '../chess/evalUtils';

export type UciOptionType = 'check' | 'spin' | 'combo' | 'button' | 'string';

export interface UciOptionSpec {
  name: string;
  type: UciOptionType;
  defaultValue?: string | number | boolean;
  min?: number;
  max?: number;
  vars?: string[];
}

export interface EngineCapabilities {
  idName: string;
  options: Map<string, UciOptionSpec>;
}

export interface UciInfoData {
  depth?: number;
  seldepth?: number;
  multipv: number;
  score?: EngineScore;
  nodes?: number;
  nps?: number;
  timeMs?: number;
  pv: string[];
  raw: string;
}

export type UciEvent =
  | { type: 'id'; key: 'name' | 'author'; value: string }
  | { type: 'option'; option: UciOptionSpec }
  | { type: 'uciok' }
  | { type: 'readyok' }
  | { type: 'info'; info: UciInfoData }
  | { type: 'bestmove'; bestmove: string; ponder?: string }
  | { type: 'unknown'; raw: string };

export function parseUciOptionLine(line: string): UciOptionSpec | null {
  if (!line.startsWith('option name ')) return null;
  const typeIndex = line.indexOf(' type ');
  if (typeIndex === -1) return null;

  const name = line.slice('option name '.length, typeIndex).trim();
  const rest = line.slice(typeIndex + ' type '.length).trim();
  const tokens = rest.split(/\s+/);
  const typeToken = tokens[0] as UciOptionType | undefined;
  if (!typeToken || !['check', 'spin', 'combo', 'button', 'string'].includes(typeToken)) {
    return null;
  }

  const spec: UciOptionSpec = { name, type: typeToken };
  const vars: string[] = [];

  for (let i = 1; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (tok === 'default' && i + 1 < tokens.length) {
      const val = tokens[i + 1] ?? '';
      if (typeToken === 'spin') {
        const parsed = Number.parseInt(val, 10);
        if (!Number.isNaN(parsed)) spec.defaultValue = parsed;
      } else if (typeToken === 'check') {
        spec.defaultValue = val === 'true';
      } else {
        spec.defaultValue = val;
      }
      i += 1;
    } else if (tok === 'min' && i + 1 < tokens.length) {
      const parsed = Number.parseInt(tokens[i + 1] ?? '', 10);
      if (!Number.isNaN(parsed)) spec.min = parsed;
      i += 1;
    } else if (tok === 'max' && i + 1 < tokens.length) {
      const parsed = Number.parseInt(tokens[i + 1] ?? '', 10);
      if (!Number.isNaN(parsed)) spec.max = parsed;
      i += 1;
    } else if (tok === 'var' && i + 1 < tokens.length) {
      const v = tokens[i + 1];
      if (v) vars.push(v);
      i += 1;
    }
  }

  if (vars.length > 0) spec.vars = vars;
  return spec;
}

export function parseUciInfoLine(line: string): UciInfoData | null {
  if (!line.startsWith('info ')) return null;
  const tokens = line.trim().split(/\s+/);
  // Skip non-search info strings like "info string NNUE evaluation..."
  if (tokens[1] === 'string') return null;

  const info: UciInfoData = {
    multipv: 1,
    pv: [],
    raw: line,
  };

  for (let i = 1; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (tok === 'depth' && i + 1 < tokens.length) {
      info.depth = Number.parseInt(tokens[i + 1] ?? '0', 10);
      i += 1;
    } else if (tok === 'seldepth' && i + 1 < tokens.length) {
      info.seldepth = Number.parseInt(tokens[i + 1] ?? '0', 10);
      i += 1;
    } else if (tok === 'multipv' && i + 1 < tokens.length) {
      info.multipv = Math.max(1, Number.parseInt(tokens[i + 1] ?? '1', 10));
      i += 1;
    } else if (tok === 'nodes' && i + 1 < tokens.length) {
      info.nodes = Number.parseInt(tokens[i + 1] ?? '0', 10);
      i += 1;
    } else if (tok === 'nps' && i + 1 < tokens.length) {
      info.nps = Number.parseInt(tokens[i + 1] ?? '0', 10);
      i += 1;
    } else if (tok === 'time' && i + 1 < tokens.length) {
      info.timeMs = Number.parseInt(tokens[i + 1] ?? '0', 10);
      i += 1;
    } else if (tok === 'score' && i + 2 < tokens.length) {
      const scoreKind = tokens[i + 1];
      const rawVal = Number.parseInt(tokens[i + 2] ?? '0', 10);
      if (scoreKind === 'cp' && !Number.isNaN(rawVal)) {
        info.score = { type: 'cp', cp: rawVal, perspective: 'mover' };
      } else if (scoreKind === 'mate' && !Number.isNaN(rawVal)) {
        info.score = { type: 'mate', moves: rawVal, perspective: 'mover' };
      }
      i += 2;
    } else if (tok === 'pv') {
      info.pv = tokens.slice(i + 1);
      break;
    }
  }

  return info;
}

export function parseUciLine(rawLine: string): UciEvent {
  const line = rawLine.trim();
  if (!line) return { type: 'unknown', raw: rawLine };

  if (line === 'uciok') return { type: 'uciok' };
  if (line === 'readyok') return { type: 'readyok' };

  if (line.startsWith('id name ')) {
    return { type: 'id', key: 'name', value: line.slice('id name '.length).trim() };
  }
  if (line.startsWith('id author ')) {
    return { type: 'id', key: 'author', value: line.slice('id author '.length).trim() };
  }

  if (line.startsWith('option name ')) {
    const option = parseUciOptionLine(line);
    if (option) return { type: 'option', option };
  }

  if (line.startsWith('info ')) {
    const info = parseUciInfoLine(line);
    if (info) return { type: 'info', info };
  }

  if (line.startsWith('bestmove ')) {
    const parts = line.split(/\s+/);
    const bestmove = parts[1] ?? '(none)';
    const ponderIdx = parts.indexOf('ponder');
    const ponder = ponderIdx !== -1 ? parts[ponderIdx + 1] : undefined;
    return { type: 'bestmove', bestmove, ponder };
  }

  return { type: 'unknown', raw: rawLine };
}

export function buildSetOptionCommand(name: string, value: string | number | boolean): string {
  return `setoption name ${name} value ${String(value)}`;
}
