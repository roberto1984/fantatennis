import {
  Category,
  MAX_SETS,
  MatchResult,
  PairResult,
  SETS_TO_WIN,
  SLOTS_PER_SET,
  SetInput,
  SetResult,
  SetSlot,
  Side,
  Tiebreak3Mode,
  TiebreakReason,
  WEEKLY_WIN_POINTS,
} from './types.js';

/**
 * Motore di calcolo del FantaTennis.
 *
 * Regole implementate (testo originale in docs/regolamento.md):
 *  - ogni set confronta 3 tennisti per squadra: migliore vs migliore, medio vs medio, peggiore vs peggiore;
 *  - l'ordine interno e' dato dai punti ATP della settimana, a parita' dalla classifica ATP
 *    a inizio torneo (poi entry list, poi nome, per rendere il calcolo deterministico);
 *  - chi ha piu' punti ATP nel singolo incrocio conquista il break;
 *  - a parita' di punti il break va a chi ha concluso il match (l'altro si e' ritirato o non ha giocato);
 *  - se nessuno dei due ha punti e entrambi hanno "concluso" (o entrambi non hanno giocato) -> nessun break.
 *
 * Punteggi dei set (in base ai break conquistati):
 *   1-0  -> 6-3 se il break decisivo e' del primo a servire, 6-4 se e' del secondo
 *   2-0  -> 6-1 se del primo a servire, 6-2 se del secondo
 *   3-0  -> 6-0
 *   2-1  -> 7-5 ("a break alternati")
 *   parita' di break -> tie-break, set 7-6
 */

/** Ordina i tennisti di un set: punti ATP desc, poi classifica ATP, entry list, nome. */
export function rankSlots(slots: SetSlot[]): SetSlot[] {
  return [...slots].sort((a, b) => {
    if (b.atpPoints !== a.atpPoints) return b.atpPoints - a.atpPoints;
    if (a.atpRank !== b.atpRank) return a.atpRank - b.atpRank;
    if (a.entryList !== b.entryList) return a.entryList - b.entryList;
    return a.name.localeCompare(b.name);
  });
}

function hasCompleted(slot: SetSlot): boolean {
  return slot.played && !slot.retired;
}

/** Risolve il singolo incrocio (migliore vs migliore, ecc.). */
export function resolvePair(pairIndex: number, home: SetSlot, away: SetSlot): PairResult {
  const base = {
    pairIndex,
    homePlayer: {
      playerId: home.playerId,
      name: home.name,
      atpPoints: home.atpPoints,
      played: home.played,
      retired: home.retired,
    },
    awayPlayer: {
      playerId: away.playerId,
      name: away.name,
      atpPoints: away.atpPoints,
      played: away.played,
      retired: away.retired,
    },
  };

  if (home.atpPoints !== away.atpPoints) {
    return {
      ...base,
      winner: home.atpPoints > away.atpPoints ? 'HOME' : 'AWAY',
      reason: 'ATP_POINTS',
    };
  }

  // Punteggi uguali: il break va a chi ha terminato la partita
  // (l'altro si e' ritirato o non ha giocato).
  const homeCompleted = hasCompleted(home);
  const awayCompleted = hasCompleted(away);
  if (homeCompleted !== awayCompleted) {
    return {
      ...base,
      winner: homeCompleted ? 'HOME' : 'AWAY',
      reason: 'COMPLETED_MATCH',
    };
  }

  return { ...base, winner: 'DRAW', reason: 'DRAW' };
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function compareNumberArrays(a: number[], b: number[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return a.length - b.length;
}

/**
 * Tie-break del set (parita' di break). Ritorna il lato vincente e il criterio usato.
 */
export function resolveSetTiebreak(
  home: SetSlot[],
  away: SetSlot[],
  mode: Tiebreak3Mode,
): { winner: Side; reason: TiebreakReason } {
  // 1) somma dei punti ATP dei tennisti del set
  const homePoints = sum(home.map((slot) => slot.atpPoints));
  const awayPoints = sum(away.map((slot) => slot.atpPoints));
  if (homePoints !== awayPoints) {
    return { winner: homePoints > awayPoints ? 'HOME' : 'AWAY', reason: 'POINTS_SUM' };
  }

  // 2) somma delle entry list (numero piu' basso vince)
  const homeEntry = sum(home.map((slot) => slot.entryList));
  const awayEntry = sum(away.map((slot) => slot.entryList));
  if (homeEntry !== awayEntry) {
    return { winner: homeEntry < awayEntry ? 'HOME' : 'AWAY', reason: 'ENTRY_LIST_SUM' };
  }

  // 3) criterio configurabile
  if (mode === 'BEST_PLAYER_RANKING') {
    // vince chi schiera il tennista meglio piazzato in classifica ATP
    const homeBest = Math.min(...home.map((slot) => slot.atpRank));
    const awayBest = Math.min(...away.map((slot) => slot.atpRank));
    if (homeBest !== awayBest) {
      return { winner: homeBest < awayBest ? 'HOME' : 'AWAY', reason: 'BEST_PLAYER_RANKING' };
    }
  } else {
    // vince chi ha il tennista con l'entry list piu' alta "meglio piazzato in classifica"
    const homeWorst = home.reduce((best, slot) => (slot.entryList > best.entryList ? slot : best));
    const awayWorst = away.reduce((best, slot) => (slot.entryList > best.entryList ? slot : best));
    if (homeWorst.atpRank !== awayWorst.atpRank) {
      return {
        winner: homeWorst.atpRank < awayWorst.atpRank ? 'HOME' : 'AWAY',
        reason: 'HIGHEST_ENTRY_LIST',
      };
    }
  }

  // Fallback deterministico: confronto delle classifiche ATP ordinate, poi dei nomi.
  const byRank = compareNumberArrays(
    home.map((slot) => slot.atpRank).sort((a, b) => a - b),
    away.map((slot) => slot.atpRank).sort((a, b) => a - b),
  );
  if (byRank !== 0) {
    return { winner: byRank < 0 ? 'HOME' : 'AWAY', reason: 'FALLBACK_ATP_RANK' };
  }

  const homeNames = home.map((slot) => slot.name).sort().join('|');
  const awayNames = away.map((slot) => slot.name).sort().join('|');
  return { winner: homeNames < awayNames ? 'HOME' : 'AWAY', reason: 'FALLBACK_ATP_RANK' };
}

/**
 * Converte i break in game del set.
 * `winnerServedFirst` indica se il lato che ha vinto il set era il "primo giocatore"
 * (colui che ha consegnato per primo la formazione).
 */
export function gamesFromBreaks(
  winnerBreaks: number,
  loserBreaks: number,
  winnerServedFirst: boolean,
): { winnerGames: number; loserGames: number } {
  if (winnerBreaks === loserBreaks) {
    // parita': il set si decide al tie-break
    return { winnerGames: 7, loserGames: 6 };
  }
  if (loserBreaks > 0) {
    // break alternati (tipicamente 2-1)
    return { winnerGames: 7, loserGames: 5 };
  }
  if (winnerBreaks >= 3) {
    return { winnerGames: 6, loserGames: 0 };
  }
  if (winnerBreaks === 2) {
    return { winnerGames: 6, loserGames: winnerServedFirst ? 1 : 2 };
  }
  return { winnerGames: 6, loserGames: winnerServedFirst ? 3 : 4 };
}

/** Calcola il risultato di un singolo set. */
export function computeSet(
  setIndex: number,
  input: SetInput,
  homeServedFirst: boolean,
  tiebreak3Mode: Tiebreak3Mode = 'BEST_PLAYER_RANKING',
): SetResult {
  const home = rankSlots(input.home);
  const away = rankSlots(input.away);

  const pairs: PairResult[] = [];
  for (let i = 0; i < home.length; i += 1) {
    pairs.push(resolvePair(i, home[i], away[i]));
  }

  const homeBreaks = pairs.filter((pair) => pair.winner === 'HOME').length;
  const awayBreaks = pairs.filter((pair) => pair.winner === 'AWAY').length;

  let winner: Side;
  let tiebreak = false;
  let tiebreakReason: TiebreakReason | undefined;

  if (homeBreaks === awayBreaks) {
    const resolved = resolveSetTiebreak(home, away, tiebreak3Mode);
    winner = resolved.winner;
    tiebreak = true;
    tiebreakReason = resolved.reason;
  } else {
    winner = homeBreaks > awayBreaks ? 'HOME' : 'AWAY';
  }

  const winnerBreaks = winner === 'HOME' ? homeBreaks : awayBreaks;
  const loserBreaks = winner === 'HOME' ? awayBreaks : homeBreaks;
  const winnerServedFirst = winner === 'HOME' ? homeServedFirst : !homeServedFirst;
  const games = gamesFromBreaks(winnerBreaks, loserBreaks, winnerServedFirst);

  return {
    setIndex,
    homeBreaks,
    awayBreaks,
    homeGames: winner === 'HOME' ? games.winnerGames : games.loserGames,
    awayGames: winner === 'AWAY' ? games.winnerGames : games.loserGames,
    winner,
    tiebreak,
    ...(tiebreakReason ? { tiebreakReason } : {}),
    pairs,
  };
}



/**
 * Calcola il match completo: si giocano i set finche' una squadra non raggiunge
 * i set necessari (2 su 3, oppure 3 su 5 per gli Slam).
 */
export function computeMatch(
  category: Category,
  sets: SetInput[],
  homeServedFirst: boolean,
  tiebreak3Mode: Tiebreak3Mode = 'BEST_PLAYER_RANKING',
): MatchResult {
  const maxSets = MAX_SETS[category];
  const needed = SETS_TO_WIN[category];

  if (sets.length === 0) {
    throw new Error('Nessun set da giocare');
  }
  if (sets.length > maxSets) {
    throw new Error(`La categoria ${category} prevede al massimo ${maxSets} set`);
  }

  const results: SetResult[] = [];
  let homeSets = 0;
  let awaySets = 0;

  for (let i = 0; i < sets.length; i += 1) {
    const set = computeSet(i + 1, sets[i], homeServedFirst, tiebreak3Mode);
    results.push(set);
    if (set.winner === 'HOME') homeSets += 1;
    else awaySets += 1;

    if (homeSets === needed || awaySets === needed) break;
  }

  if (homeSets < needed && awaySets < needed) {
    throw new Error('Il match non ha un vincitore: set insufficienti o incompleti');
  }

  const winner: Side = homeSets > awaySets ? 'HOME' : 'AWAY';

  return {
    category,
    sets: results,
    winner,
    homeSets,
    awaySets,
    homeGames: sum(results.map((set) => set.homeGames)),
    awayGames: sum(results.map((set) => set.awayGames)),
    winnerPoints: WEEKLY_WIN_POINTS[category],
  };
}
