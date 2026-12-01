import type { Db } from '../db/index.js';
import { all, get, now, run } from '../db/index.js';
import { ApiError } from '../http/errors.js';
import { computeMatch } from '../domain/scoring.js';
import type { MatchResult } from '../domain/types.js';
import { applyReserves, type LineupSubmission, type Substitution } from '../domain/lineup.js';
import type { Category } from '../domain/types.js';
import { WEEKLY_WIN_POINTS } from '../domain/types.js';
import {
  getLineup,
  previousLineup,
  seasonById,
  tournamentById,
  weeklyMap,
  type SeasonRow,
  type StoredLineup,
  type TournamentRow,
} from './league.js';

export interface FixtureRow {
  id: number;
  tournament_id: number;
  matchday: number;
  home_user_id: number;
  away_user_id: number;
}

export function createFixture(
  db: Db,
  tournamentId: number,
  matchday: number,
  homeUserId: number,
  awayUserId: number,
): FixtureRow {
  tournamentById(db, tournamentId);
  if (homeUserId === awayUserId) {
    throw new ApiError(400, 'Un partecipante non puo\' giocare contro se stesso');
  }
  const result = run(
    db,
    'INSERT INTO fixtures (tournament_id, matchday, home_user_id, away_user_id) VALUES (?, ?, ?, ?)',
    tournamentId,
    matchday,
    homeUserId,
    awayUserId,
  );
  return get<FixtureRow>(db, 'SELECT * FROM fixtures WHERE id = ?', Number(result.lastInsertRowid))!;
}

export function listFixtures(db: Db, tournamentId: number): FixtureRow[] {
  return all<FixtureRow>(
    db,
    'SELECT * FROM fixtures WHERE tournament_id = ? ORDER BY matchday, id',
    tournamentId,
  );
}

/**
 * Recupera la formazione valida per il torneo: quella consegnata, altrimenti
 * quella della settimana precedente. Restituisce anche se e' stata ereditata.
 */
export function resolveLineup(
  db: Db,
  tournament: TournamentRow,
  userId: number,
): { lineup: StoredLineup; inherited: boolean } | null {
  const current = getLineup(db, tournament.id, userId);
  if (current) return { lineup: current, inherited: false };
  const previous = previousLineup(db, tournament.season_id, userId, tournament.first_match_at);
  if (previous) return { lineup: previous, inherited: true };
  return null;
}

export interface ScoredDetail {
  sets: Array<{
    setIndex: number;
    homeBreaks: number;
    awayBreaks: number;
    homeGames: number;
    awayGames: number;
    tiebreak: boolean;
    tiebreakReason?: string;
    pairs: Array<{
      pairIndex: number;
      home: { playerId: number; name: string; atpPoints: number; played: boolean; retired: boolean };
      away: { playerId: number; name: string; atpPoints: number; played: boolean; retired: boolean };
      winner: 'HOME' | 'AWAY' | 'DRAW';
      reason: string;
    }>;
  }>;
  substitutions: Array<Substitution & { side: 'HOME' | 'AWAY' }>;
  servedFirst: 'HOME' | 'AWAY';
  inherited: { home: boolean; away: boolean };
}

export interface FixtureResult {
  fixtureId: number;
  tournamentId: number;
  winnerUserId: number;
  homeUserId: number;
  awayUserId: number;
  homeSets: number;
  awaySets: number;
  homeGames: number;
  awayGames: number;
  winnerPoints: number;
  computedAt: string;
  detail: ScoredDetail;
}

interface ResultRow {
  fixture_id: number;
  winner_user_id: number;
  home_sets: number;
  away_sets: number;
  home_games: number;
  away_games: number;
  detail_json: string;
  computed_at: string;
}

function storedResult(db: Db, fixture: FixtureRow): FixtureResult | null {
  const row = get<ResultRow>(db, 'SELECT * FROM results WHERE fixture_id = ?', fixture.id);
  if (!row) return null;
  const tournament = tournamentById(db, fixture.tournament_id);
  return {
    fixtureId: fixture.id,
    tournamentId: fixture.tournament_id,
    winnerUserId: row.winner_user_id,
    homeUserId: fixture.home_user_id,
    awayUserId: fixture.away_user_id,
    homeSets: row.home_sets,
    awaySets: row.away_sets,
    homeGames: row.home_games,
    awayGames: row.away_games,
    winnerPoints: WEEKLY_WIN_POINTS[tournament.category],
    computedAt: row.computed_at,
    detail: JSON.parse(row.detail_json) as ScoredDetail,
  };
}

export function getResult(db: Db, fixtureId: number): FixtureResult | null {
  const fixture = get<FixtureRow>(db, 'SELECT * FROM fixtures WHERE id = ?', fixtureId);
  if (!fixture) throw new ApiError(404, 'Partita non trovata');
  return storedResult(db, fixture);
}


/**
 * Calcola e salva il risultato di una partita. Le formazioni mancanti vengono
 * sostituite con quella della settimana precedente (regola dell'ereditarieta').
 */
export function scoreFixture(db: Db, fixtureId: number): FixtureResult {
  const fixture = get<FixtureRow>(db, 'SELECT * FROM fixtures WHERE id = ?', fixtureId);
  if (!fixture) throw new ApiError(404, 'Partita non trovata');

  const tournament = tournamentById(db, fixture.tournament_id);
  const season = seasonById(db, tournament.season_id);

  const home = resolveLineup(db, tournament, fixture.home_user_id);
  const away = resolveLineup(db, tournament, fixture.away_user_id);
  if (!home) throw new ApiError(400, 'Il partecipante di casa non ha mai consegnato una formazione');
  if (!away) throw new ApiError(400, 'Il partecipante ospite non ha mai consegnato una formazione');

  const weeks = weeklyMap(db, tournament.id);
  const catalog = new Map(
    all<{ id: number; name: string }>(db, 'SELECT id, name FROM tennis_players').map((row) => [
      row.id,
      row,
    ]),
  );
  const homeResolved = applyReserves(home.lineup.submission, weeks, catalog);
  const awayResolved = applyReserves(away.lineup.submission, weeks, catalog);

  // Chi ha consegnato prima serve per primo; chi eredita la formazione serve dopo.
  let servedFirst: 'HOME' | 'AWAY';
  if (home.inherited !== away.inherited) {
    servedFirst = home.inherited ? 'AWAY' : 'HOME';
  } else {
    servedFirst = home.lineup.submittedAt <= away.lineup.submittedAt ? 'HOME' : 'AWAY';
  }

  const summary: MatchResult = computeMatch(
    tournament.category,
    homeResolved.sets.map((set, index) => ({ home: set, away: awayResolved.sets[index] })),
    servedFirst === 'HOME',
    season.tiebreak3,
  );

  const detail: ScoredDetail = {
    sets: summary.sets.map((set) => ({
      setIndex: set.setIndex,
      homeBreaks: set.homeBreaks,
      awayBreaks: set.awayBreaks,
      homeGames: set.homeGames,
      awayGames: set.awayGames,
      tiebreak: set.tiebreak,
      ...(set.tiebreakReason ? { tiebreakReason: set.tiebreakReason } : {}),
      pairs: set.pairs.map((pair) => ({
        pairIndex: pair.pairIndex,
        home: pair.homePlayer,
        away: pair.awayPlayer,
        winner: pair.winner,
        reason: pair.reason,
      })),
    })),
    substitutions: [
      ...homeResolved.substitutions.map((sub) => ({ ...sub, side: 'HOME' as const })),
      ...awayResolved.substitutions.map((sub) => ({ ...sub, side: 'AWAY' as const })),
    ],
    servedFirst,
    inherited: { home: home.inherited, away: away.inherited },
  };

  const winnerUserId = summary.winner === 'HOME' ? fixture.home_user_id : fixture.away_user_id;
  const computedAt = now();

  run(
    db,
    `INSERT INTO results (fixture_id, winner_user_id, home_sets, away_sets, home_games, away_games, detail_json, computed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (fixture_id) DO UPDATE SET
       winner_user_id = excluded.winner_user_id,
       home_sets = excluded.home_sets,
       away_sets = excluded.away_sets,
       home_games = excluded.home_games,
       away_games = excluded.away_games,
       detail_json = excluded.detail_json,
       computed_at = excluded.computed_at`,
    fixture.id,
    winnerUserId,
    summary.homeSets,
    summary.awaySets,
    summary.homeGames,
    summary.awayGames,
    JSON.stringify(detail),
    computedAt,
  );

  const pending = get<{ n: number }>(
    db,
    `SELECT COUNT(*) AS n
       FROM fixtures f
       LEFT JOIN results r ON r.fixture_id = f.id
      WHERE f.tournament_id = ? AND r.fixture_id IS NULL`,
    tournament.id,
  )!;
  if (pending.n === 0) {
    run(db, "UPDATE tournaments SET status = 'SCORED' WHERE id = ?", tournament.id);
  }

  return {
    fixtureId: fixture.id,
    tournamentId: tournament.id,
    winnerUserId,
    homeUserId: fixture.home_user_id,
    awayUserId: fixture.away_user_id,
    homeSets: summary.homeSets,
    awaySets: summary.awaySets,
    homeGames: summary.homeGames,
    awayGames: summary.awayGames,
    winnerPoints: summary.winnerPoints,
    computedAt,
    detail,
  };
}
