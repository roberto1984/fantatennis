import { describe, expect, it } from 'vitest';
import { applyReserves, emptyWeek, validateLineup, LineupSubmission } from '../src/domain/lineup';
import { PlayerWeek } from '../src/domain/types';

function week(
  playerId: number,
  name: string,
  atpPoints: number,
  played = true,
  retired = false,
): PlayerWeek {
  return {
    playerId,
    name,
    atpPoints,
    played,
    retired,
    entryList: playerId,
    atpRank: playerId,
  };
}

const catalog = new Map(
  Array.from({ length: 30 }, (_, index) => [index + 1, { id: index + 1, name: `T${index + 1}` }]),
);

function lineup(sets: number[][], reserves: number[] = []): LineupSubmission {
  return { sets, reserves };
}

describe('validazione della formazione', () => {
  const roster = Array.from({ length: 22 }, (_, i) => i + 1);

  it('accetta 9 titolari per un torneo ATP con 2 riserve', () => {
    const submission = lineup(
      [
        [1, 2, 3],
        [4, 5, 6],
        [7, 8, 9],
      ],
      [10, 11],
    );
    expect(validateLineup('ATP', roster, submission)).toEqual([]);
  });

  it('richiede 5 set (15 titolari) per uno Slam', () => {
    const submission = lineup([
      [1, 2, 3],
      [4, 5, 6],
      [7, 8, 9],
    ]);
    const errors = validateLineup('SLAM', roster, submission);
    expect(errors.join(' ')).toContain('richiede 5 set');
  });

  it('rifiuta tennisti fuori rosa', () => {
    const submission = lineup(
      [
        [1, 2, 3],
        [4, 5, 6],
        [7, 8, 99],
      ],
      [],
    );
    expect(validateLineup('ATP', roster, submission).join(' ')).toContain('non fa parte della tua rosa');
  });

  it('rifiuta doppioni tra titolari e riserve', () => {
    const submission = lineup(
      [
        [1, 2, 3],
        [4, 5, 6],
        [7, 8, 9],
      ],
      [9, 10],
    );
    expect(validateLineup('ATP', roster, submission).join(' ')).toContain('piu\' di una volta');
  });

  it('rifiuta piu di 2 riserve', () => {
    const submission = lineup(
      [
        [1, 2, 3],
        [4, 5, 6],
        [7, 8, 9],
      ],
      [10, 11, 12],
    );
    expect(validateLineup('ATP', roster, submission).join(' ')).toContain('Massimo 2 riserve');
  });

  it('rifiuta un set con un numero di tennisti diverso da 3', () => {
    const submission = lineup([
      [1, 2],
      [4, 5, 6],
      [7, 8, 9],
    ]);
    expect(validateLineup('ATP', roster, submission).join(' ')).toContain('esattamente 3 tennisti');
  });
});

describe('ingresso delle riserve', () => {
  it('sostituisce il titolare che non gioca con la prima riserva che ha giocato', () => {
    const weeks = new Map<number, PlayerWeek>([
      [1, week(1, 'T1', 100)],
      [2, week(2, 'T2', 50)],
      [3, week(3, 'T3', 20)],
      [4, week(4, 'T4', 0, false)],
      [5, week(5, 'T5', 30)],
      [6, week(6, 'T6', 10)],
      [7, week(7, 'T7', 5)],
      [8, week(8, 'T8', 4)],
      [9, week(9, 'T9', 3)],
      [20, week(20, 'R20', 0, false)],
      [21, week(21, 'R21', 60)],
    ]);

    const resolved = applyReserves(
      lineup(
        [
          [1, 2, 3],
          [4, 5, 6],
          [7, 8, 9],
        ],
        [20, 21],
      ),
      weeks,
      catalog,
    );

    // T4 non ha giocato: entra R21 (la riserva 20 non ha giocato)
    expect(resolved.sets[1][0].playerId).toBe(21);
    expect(resolved.sets[1][0].isReserve).toBe(true);
    expect(resolved.substitutions).toEqual([
      { setIndex: 1, slotIndex: 0, out: { playerId: 4, name: 'T4' }, in: { playerId: 21, name: 'R21' } },
    ]);
  });

  it('se nessuna riserva ha giocato vale il titolare con 0 punti', () => {
    const weeks = new Map<number, PlayerWeek>([[1, week(1, 'T1', 100)]]);
    const resolved = applyReserves(
      lineup(
        [
          [1, 2, 3],
          [4, 5, 6],
          [7, 8, 9],
        ],
        [20, 21],
      ),
      weeks,
      catalog,
    );
    const slot = resolved.sets[0][1];
    expect(slot.playerId).toBe(2);
    expect(slot.atpPoints).toBe(0);
    expect(slot.played).toBe(false);
    expect(resolved.substitutions[0].in).toBeNull();
  });

  it('una riserva gia entrata non puo sostituire due titolari', () => {
    const weeks = new Map<number, PlayerWeek>([
      [1, week(1, 'T1', 100)],
      [2, week(2, 'T2', 10, false)],
      [3, week(3, 'T3', 10, false)],
      [21, week(21, 'R21', 60)],
    ]);
    const resolved = applyReserves(
      lineup(
        [
          [1, 2, 3],
          [4, 5, 6],
          [7, 8, 9],
        ],
        [21],
      ),
      weeks,
      catalog,
    );
    expect(resolved.sets[0][1].playerId).toBe(21);
    // T3 non gioca e la riserva e' gia' stata usata: resta T3 con 0 punti
    expect(resolved.sets[0][2].playerId).toBe(3);
    expect(resolved.sets[0][2].atpPoints).toBe(0);
  });

  it('la riserva entra nello slot del titolare, non altera gli altri', () => {
    const weeks = new Map<number, PlayerWeek>([
      [1, week(1, 'T1', 100)],
      [2, week(2, 'T2', 50)],
      [3, week(3, 'T3', 20)],
      [21, week(21, 'R21', 60)],
    ]);
    const resolved = applyReserves(lineup([[1, 2, 3]], [21]), weeks, catalog);
    expect(resolved.sets[0].map((slot) => slot.playerId)).toEqual([1, 2, 3]);
    expect(resolved.substitutions).toEqual([]);
  });

  it('senza dati settimanali un tennista vale 0 punti e non ha giocato', () => {
    const empty = emptyWeek(42, 'Nessuno');
    expect(empty.atpPoints).toBe(0);
    expect(empty.played).toBe(false);
  });
});
