/**
 * Tipi del dominio FantaTennis.
 *
 * Nota sulla terminologia del regolamento:
 *  - "primo giocatore" = il partecipante che ha consegnato per primo la formazione
 *    (nel regolamento: "Il primo giocatore a servire ipoteticamente nel match e'
 *    il primo che da' la formazione").
 *  - "entry list" = posizione in entry list all'inizio del torneo (numero piu' basso = migliore).
 *  - "atpRank"   = posizione nella classifica ATP all'inizio del torneo (numero piu' basso = migliore).
 */

export type Category = 'SLAM' | 'MASTERS_1000' | 'ATP';

export type Side = 'HOME' | 'AWAY';

/** Numero di set da vincere per categoria (al meglio dei 3 / dei 5). */
export const SETS_TO_WIN: Record<Category, number> = {
  SLAM: 3,
  MASTERS_1000: 2,
  ATP: 2,
};

/** Set totali massimi per categoria. */
export const MAX_SETS: Record<Category, number> = {
  SLAM: 5,
  MASTERS_1000: 3,
  ATP: 3,
};

/** Tennisti per set (sempre 3, da regolamento). */
export const SLOTS_PER_SET = 3;

/** Punti classifica generale per vittoria settimanale. */
export const WEEKLY_WIN_POINTS: Record<Category, number> = {
  SLAM: 3,
  MASTERS_1000: 2,
  ATP: 1,
};

/** Numero di titolari da schierare per categoria (3 tennisti x set). */
export function startersFor(category: Category): number {
  return MAX_SETS[category] * SLOTS_PER_SET;
}

/** Numero di titolari da schierare per categoria (3 tennisti x set). */
export function starterCount(category: Category): number {
  return MAX_SETS[category] * SLOTS_PER_SET;
}

/**
 * Criterio n.3 del tie-break di set (parita' di break). Configurabile per lega.
 */
export type Tiebreak3Mode =
  /** vince chi schiera il tennista meglio piazzato in classifica ATP (default) */
  | 'BEST_PLAYER_RANKING'
  /** vince chi schiera il tennista con l'entry list piu' alta (numero piu' alto) */
  | 'HIGHEST_ENTRY_LIST';

/** Dati settimanali di un tennista, come inseriti dal presidente. */
export interface PlayerWeek {
  playerId: number;
  name: string;
  /** Punti ATP conquistati nella settimana (anche in challenger). */
  atpPoints: number;
  /** Ha disputato almeno un match nella settimana. */
  played: boolean;
  /** Si e' ritirato dal torneo. */
  retired: boolean;
  /** Posizione in entry list a inizio torneo (1 = testa di serie n.1). */
  entryList: number;
  /** Classifica ATP a inizio torneo (1 = n.1 del mondo). */
  atpRank: number;
}

/** Uno slot di un set (un tennista con i suoi dati settimanali). */
export interface SetSlot extends PlayerWeek {
  /** true se il tennista e' entrato come riserva. */
  isReserve?: boolean;
}

export interface SetInput {
  home: SetSlot[];
  away: SetSlot[];
}

export type PairWinner = Side | 'DRAW';

export type PairReason = 'ATP_POINTS' | 'COMPLETED_MATCH' | 'DRAW';

export interface PairResult {
  pairIndex: number;
  homePlayer: Pick<PlayerWeek, 'playerId' | 'name' | 'atpPoints' | 'played' | 'retired'>;
  awayPlayer: Pick<PlayerWeek, 'playerId' | 'name' | 'atpPoints' | 'played' | 'retired'>;
  winner: PairWinner;
  reason: PairReason;
}

export type TiebreakReason = 'POINTS_SUM' | 'ENTRY_LIST_SUM' | Tiebreak3Mode | 'FALLBACK_ATP_RANK';

export interface SetResult {
  setIndex: number;
  homeBreaks: number;
  awayBreaks: number;
  homeGames: number;
  awayGames: number;
  winner: Side;
  tiebreak: boolean;
  tiebreakReason?: TiebreakReason;
  pairs: PairResult[];
}

export interface MatchResult {
  category: Category;
  sets: SetResult[];
  winner: Side;
  homeSets: number;
  awaySets: number;
  homeGames: number;
  awayGames: number;
  /** Punti classifica generale guadagnati dal vincitore. */
  winnerPoints: number;
}
