import { describe, expect, it } from 'vitest';
import {
  computeMatch,
  computeSet,
  gamesFromBreaks,
  rankSlots,
  resolvePair,
  resolveSetTiebreak,
} from '../src/domain/scoring';
import { SetSlot } from '../src/domain/types';

function slot(
  playerId: number,
  atpPoints: number,
  atpRank: number,
  options: { entryList?: number; played?: boolean; retired?: boolean; name?: string } = {},
): SetSlot {
  return {
    playerId,
    name: options.name ?? `P${playerId}`,
    atpPoints,
    played: options.played ?? true,
    retired: options.retired ?? false,
    entryList: options.entryList ?? atpRank,
    atpRank,
  };
}

describe('ordinamento dei tennisti nel set', () => {
  it('ordina per punti ATP decrescenti', () => {
    const ordered = rankSlots([slot(1, 10, 5), slot(2, 90, 40), slot(3, 50, 2)]);
    expect(ordered.map((s) => s.playerId)).toEqual([2, 3, 1]);
  });

  it('a parita di punti usa la classifica ATP a inizio torneo', () => {
    const ordered = rankSlots([slot(1, 50, 30), slot(2, 50, 4), slot(3, 50, 12)]);
    expect(ordered.map((s) => s.playerId)).toEqual([2, 3, 1]);
  });
});

describe('singolo incrocio (break)', () => {
  it('assegna il break a chi ha piu punti ATP', () => {
    const pair = resolvePair(0, slot(1, 90, 5), slot(2, 45, 2));
    expect(pair.winner).toBe('HOME');
    expect(pair.reason).toBe('ATP_POINTS');
  });

  it('a parita di punti vince chi ha concluso la partita (l altro si e ritirato)', () => {
    const pair = resolvePair(0, slot(1, 45, 5, { retired: true }), slot(2, 45, 40));
    expect(pair.winner).toBe('AWAY');
    expect(pair.reason).toBe('COMPLETED_MATCH');
  });

  it('a parita di punti con entrambi i match conclusi non assegna il break', () => {
    const pair = resolvePair(0, slot(1, 45, 5), slot(2, 45, 40));
    expect(pair.winner).toBe('DRAW');
  });

  it('chi non ha giocato vale 0 punti e non ha concluso il match', () => {
    const pair = resolvePair(0, slot(1, 0, 5, { played: false }), slot(2, 0, 40));
    expect(pair.winner).toBe('AWAY');
    expect(pair.reason).toBe('COMPLETED_MATCH');
  });
});

describe('conversione break -> game', () => {
  it('1 break del primo a servire: 6-3', () => {
    expect(gamesFromBreaks(1, 0, true)).toEqual({ winnerGames: 6, loserGames: 3 });
  });

  it('1 break del secondo: 6-4', () => {
    expect(gamesFromBreaks(1, 0, false)).toEqual({ winnerGames: 6, loserGames: 4 });
  });

  it('2 break del primo a servire: 6-1', () => {
    expect(gamesFromBreaks(2, 0, true)).toEqual({ winnerGames: 6, loserGames: 1 });
  });

  it('2 break del secondo: 6-2', () => {
    expect(gamesFromBreaks(2, 0, false)).toEqual({ winnerGames: 6, loserGames: 2 });
  });

  it('3 break: 6-0', () => {
    expect(gamesFromBreaks(3, 0, true)).toEqual({ winnerGames: 6, loserGames: 0 });
    expect(gamesFromBreaks(3, 0, false)).toEqual({ winnerGames: 6, loserGames: 0 });
  });

  it('break alternati (2-1): 7-5', () => {
    expect(gamesFromBreaks(2, 1, true)).toEqual({ winnerGames: 7, loserGames: 5 });
    expect(gamesFromBreaks(2, 1, false)).toEqual({ winnerGames: 7, loserGames: 5 });
  });

  it('parita di break: 7-6', () => {
    expect(gamesFromBreaks(1, 1, true)).toEqual({ winnerGames: 7, loserGames: 6 });
  });
});


describe('calcolo del set', () => {
  it('tre incroci vinti -> 6-0', () => {
    const result = computeSet(
      1,
      {
        home: [slot(1, 100, 1), slot(2, 50, 2), slot(3, 10, 3)],
        away: [slot(4, 90, 5), slot(5, 40, 6), slot(6, 5, 7)],
      },
      true,
    );
    expect(result.homeBreaks).toBe(3);
    expect(result.awayBreaks).toBe(0);
    expect([result.homeGames, result.awayGames]).toEqual([6, 0]);
    expect(result.winner).toBe('HOME');
  });

  it('break alternati 2-1 -> 7-5', () => {
    const result = computeSet(
      1,
      {
        home: [slot(1, 100, 1), slot(2, 50, 2), slot(3, 10, 3)],
        away: [slot(4, 90, 5), slot(5, 60, 6), slot(6, 5, 7)],
      },
      true,
    );
    expect([result.homeBreaks, result.awayBreaks]).toEqual([2, 1]);
    expect([result.homeGames, result.awayGames]).toEqual([7, 5]);
  });

  it('2 break del secondo a servire, break alternati -> 7-5 per il secondo', () => {
    const result = computeSet(
      1,
      {
        home: [slot(1, 100, 1), slot(2, 50, 2), slot(3, 0, 3, { played: false })],
        away: [slot(4, 90, 5), slot(5, 60, 6), slot(6, 1, 7)],
      },
      true,
    );
    expect([result.homeBreaks, result.awayBreaks]).toEqual([1, 2]);
    expect([result.homeGames, result.awayGames]).toEqual([5, 7]);
  });

  it('2 break del secondo a servire senza break avversari -> 2-6', () => {
    const result = computeSet(
      1,
      {
        home: [slot(1, 100, 1), slot(2, 50, 2), slot(3, 0, 3, { played: false })],
        away: [slot(4, 190, 5), slot(5, 160, 6), slot(6, 101, 7)],
      },
      true,
    );
    expect([result.homeBreaks, result.awayBreaks]).toEqual([0, 3]);
    expect([result.homeGames, result.awayGames]).toEqual([0, 6]);
  });

  it('parita di break: decide la somma dei punti ATP', () => {
    const result = computeSet(
      1,
      {
        home: [slot(1, 100, 1), slot(2, 10, 2), slot(3, 5, 3)],
        away: [
          slot(4, 90, 5, { entryList: 1 }),
          slot(5, 60, 6, { entryList: 2 }),
          slot(6, 5, 7, { entryList: 3 }),
        ],
      },
      true,
    );
    expect([result.homeBreaks, result.awayBreaks]).toEqual([1, 1]);
    expect(result.tiebreak).toBe(true);
    expect(result.tiebreakReason).toBe('POINTS_SUM');
    expect(result.winner).toBe('AWAY');
    expect([result.homeGames, result.awayGames]).toEqual([6, 7]);
  });

  it('parita di break e di punti: decide la somma delle entry list', () => {
    const result = computeSet(
      1,
      {
        home: [
          slot(1, 100, 1, { entryList: 1 }),
          slot(2, 10, 2, { entryList: 2 }),
          slot(3, 5, 3, { entryList: 3 }),
        ],
        away: [
          slot(4, 90, 5, { entryList: 11 }),
          slot(5, 20, 6, { entryList: 12 }),
          slot(6, 5, 7, { entryList: 13 }),
        ],
      },
      true,
    );
    expect(result.tiebreakReason).toBe('ENTRY_LIST_SUM');
    expect(result.winner).toBe('HOME');
  });

  it('parita totale: decide il tennista meglio piazzato in classifica ATP', () => {
    const result = computeSet(
      1,
      {
        home: [
          slot(1, 100, 1, { entryList: 1 }),
          slot(2, 10, 2, { entryList: 2 }),
          slot(3, 5, 3, { entryList: 3 }),
        ],
        away: [
          slot(4, 90, 9, { entryList: 1 }),
          slot(5, 20, 10, { entryList: 2 }),
          slot(6, 5, 11, { entryList: 3 }),
        ],
      },
      true,
    );
    expect(result.tiebreakReason).toBe('BEST_PLAYER_RANKING');
    expect(result.winner).toBe('HOME');
  });

  it('criterio 3 alternativo: entry list piu alta meglio piazzata', () => {
    const resolved = resolveSetTiebreak(
      [
        slot(1, 100, 1, { entryList: 1 }),
        slot(2, 10, 2, { entryList: 2 }),
        slot(3, 5, 3, { entryList: 3 }),
      ],
      [
        slot(4, 90, 9, { entryList: 1 }),
        slot(5, 20, 10, { entryList: 2 }),
        slot(6, 5, 11, { entryList: 3 }),
      ],
      'HIGHEST_ENTRY_LIST',
    );
    expect(resolved.reason).toBe('HIGHEST_ENTRY_LIST');
    expect(resolved.winner).toBe('HOME');
  });
});


describe('calcolo del match', () => {
  const homeSet = () => ({
    home: [slot(1, 100, 1), slot(2, 60, 2), slot(3, 30, 3)],
    away: [slot(4, 90, 4), slot(5, 50, 5), slot(6, 20, 6)],
  });
  const straightSets = [homeSet(), homeSet(), homeSet(), homeSet(), homeSet()];

  it('torneo ATP: si ferma sul 2-0', () => {
    const result = computeMatch('ATP', straightSets.slice(0, 3), true);
    expect(result.sets).toHaveLength(2);
    expect(result.homeSets).toBe(2);
    expect(result.awaySets).toBe(0);
    expect(result.winnerPoints).toBe(1);
  });

  it('Masters 1000: vittoria da 2 punti', () => {
    const result = computeMatch('MASTERS_1000', straightSets.slice(0, 3), true);
    expect(result.winnerPoints).toBe(2);
  });

  it('Slam: servono 3 set, vittoria da 3 punti', () => {
    const result = computeMatch('SLAM', straightSets, true);
    expect(result.sets).toHaveLength(3);
    expect(result.homeSets).toBe(3);
    expect(result.winnerPoints).toBe(3);
  });

  it('set insufficienti per decidere il match: errore', () => {
    expect(() => computeMatch('ATP', straightSets.slice(0, 1), true)).toThrow();
  });

  it('troppi set per la categoria: errore', () => {
    expect(() => computeMatch('ATP', straightSets.slice(0, 4), true)).toThrow();
  });
});
