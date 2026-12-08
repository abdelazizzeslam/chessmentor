import { describe, expect, it } from 'vitest';
import {
  buildSetOptionCommand,
  parseUciLine,
} from '../../src/engine/uciProtocol';

describe('uciProtocol', () => {
  it('parses UCI id, option bounds, uciok and readyok', () => {
    expect(parseUciLine('id name Stockfish 19')).toEqual({
      type: 'id',
      key: 'name',
      value: 'Stockfish 19',
    });

    expect(
      parseUciLine('option name UCI_Elo type spin default 1320 min 1320 max 3190'),
    ).toEqual({
      type: 'option',
      option: {
        name: 'UCI_Elo',
        type: 'spin',
        defaultValue: 1320,
        min: 1320,
        max: 3190,
      },
    });

    expect(parseUciLine('option name UCI_LimitStrength type check default false')).toEqual({
      type: 'option',
      option: {
        name: 'UCI_LimitStrength',
        type: 'check',
        defaultValue: false,
      },
    });

    expect(parseUciLine('uciok')).toEqual({ type: 'uciok' });
    expect(parseUciLine('readyok')).toEqual({ type: 'readyok' });
  });

  it('parses MultiPV cp and mate info lines and bestmove', () => {
    const infoEvt = parseUciLine(
      'info depth 14 seldepth 20 multipv 2 score cp 48 nodes 123456 nps 500000 time 240 pv e2e4 e7e5 g1f3',
    );
    expect(infoEvt.type).toBe('info');
    if (infoEvt.type === 'info') {
      expect(infoEvt.info.depth).toBe(14);
      expect(infoEvt.info.multipv).toBe(2);
      expect(infoEvt.info.score).toEqual({ type: 'cp', cp: 48, perspective: 'mover' });
      expect(infoEvt.info.pv).toEqual(['e2e4', 'e7e5', 'g1f3']);
    }

    const mateEvt = parseUciLine('info depth 10 multipv 1 score mate -3 pv h4f2 e1f2');
    expect(mateEvt.type).toBe('info');
    if (mateEvt.type === 'info') {
      expect(mateEvt.info.score).toEqual({ type: 'mate', moves: -3, perspective: 'mover' });
    }

    expect(parseUciLine('bestmove e2e4 ponder e7e5')).toEqual({
      type: 'bestmove',
      bestmove: 'e2e4',
      ponder: 'e7e5',
    });

    expect(buildSetOptionCommand('UCI_Elo', 1800)).toBe('setoption name UCI_Elo value 1800');
  });
});
