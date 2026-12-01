import type { Db } from '../db/index.js';
import { all } from '../db/index.js';
import { WEEKLY_WIN_POINTS, type Category } from '../domain/types.js';
import { seasonById } from './league.js';

export interface StandingRow {
  userId: number;
  username: string;
  displayName: string;
  played: number;
  wins: number;
  losses: number;
  weeklyPoints: number;
  setsWon: number;
  setsLost: number;
  gamesWon: number;
  gamesLost: number;
}

interface ScoredMatch {
  homeUserId: number;
  awayUserId: number;
  winnerUserId: number;
  homeSets: number;
  awaySets: number;
  homeGames: number;
  awayGames: number;
  category: Category;
}

interface StandingMatchRow {
  home_user_id: number;
  away_user_id: number;
  winner_user_id: number;
  home_sets: number;
  away_sets: number;
  home_games: number;
  away_games: number;
  category: Category;
}

/** Punteggio negli scontri diretti tra due partecipanti (positivo = a avanti). */
function headToHead(matches: ScoredMatch[], a: number, b: number): number {
  let balance = 0;
  for (const match of matches) {
    if (match.homeUserId === a && match.awayUserId === b) {
      balance += match.winnerUserId === a ? 1 : -1;
    } else if (match.homeUserId === b && match.awayUserId === a) {
      balance += match.winnerUserId === b ? 1 : -1;
    }
  }
  return balance;
}

/**
 * Classifica della stagione: punti settimanali, poi scontri diretti, poi
 * differenza set, poi differenza game.
 */
export function standings(db: Db, seasonId: number): StandingRow[] {
  seasonById(db, seasonId);

  const participants = all<{ id: number; username: string; display_name: string }>(
    db,
    `SELECT DISTINCT u.id, u.username, u.display_name
       FROM users u
       JOIN roster_entries re ON re.user_id = u.id
      WHERE re.season_id = ?`,
    seasonId,
  );

  const rows = all<StandingMatchRow>(
    db,
    `SELECT f.home_user_id, f.away_user_id, r.winner_user_id,
            r.home_sets, r.away_sets, r.home_games, r.away_games, t.category
       FROM results r
       JOIN fixtures f ON f.id = r.fixture_id
       JOIN tournaments t ON t.id = f.tournament_id
      WHERE t.season_id = ?`,
    seasonId,
  );

  const matches: ScoredMatch[] = rows.map((row) => ({
    homeUserId: row.home_user_id,
    awayUserId: row.away_user_id,
    winnerUserId: row.winner_user_id,
    homeSets: row.home_sets,
    awaySets: row.away_sets,
    homeGames: row.home_games,
    awayGames: row.away_games,
    category: row.category,
  }));

  const table = new Map<number, StandingRow>();
  for (const participant of participants) {
    table.set(participant.id, {
      userId: participant.id,
      username: participant.username,
      displayName: participant.display_name,
      played: 0,
      wins: 0,
      losses: 0,
      weeklyPoints: 0,
      setsWon: 0,
      setsLost: 0,
      gamesWon: 0,
      gamesLost: 0,
    });
  }

  for (const match of matches) {
    const home = table.get(match.homeUserId);
    const away = table.get(match.awayUserId);
    if (!home || !away) continue;

    home.played += 1;
    away.played += 1;
    home.setsWon += match.homeSets;
    home.setsLost += match.awaySets;
    away.setsWon += match.awaySets;
    away.setsLost += match.homeSets;
    home.gamesWon += match.homeGames;
    home.gamesLost += match.awayGames;
    away.gamesWon += match.awayGames;
    away.gamesLost += match.homeGames;

    const winner = match.winnerUserId === match.homeUserId ? home : away;
    const loser = winner === home ? away : home;
    winner.wins += 1;
    loser.losses += 1;
    winner.weeklyPoints += WEEKLY_WIN_POINTS[match.category];
  }

  const sorted = [...table.values()];
  sorted.sort((a, b) => {
    if (b.weeklyPoints !== a.weeklyPoints) return b.weeklyPoints - a.weeklyPoints;
    const h2h = headToHead(matches, a.userId, b.userId);
    if (h2h !== 0) return -h2h;
    const setDiffA = a.setsWon - a.setsLost;
    const setDiffB = b.setsWon - b.setsLost;
    if (setDiffB !== setDiffA) return setDiffB - setDiffA;
    const gameDiffA = a.gamesWon - a.gamesLost;
    const gameDiffB = b.gamesWon - b.gamesLost;
    if (gameDiffB !== gameDiffA) return gameDiffB - gameDiffA;
    return a.displayName.localeCompare(b.displayName);
  });

  return sorted;
}
