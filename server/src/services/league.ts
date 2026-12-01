import { ApiError } from '../http/errors.js';
import type { Db } from '../db/index.js';
import { all, get, now, run } from '../db/index.js';
import type { Category, PlayerWeek, SetSlot } from '../domain/types.js';
import { applyReserves, validateLineup, type LineupSubmission } from '../domain/lineup.js';
import { ROSTER_SIZE } from '../domain/lineup.js';

export interface SeasonRow {
  id: number;
  name: string;
  tiebreak3: 'BEST_PLAYER_RANKING' | 'HIGHEST_ENTRY_LIST';
  is_active: number;
}

export interface TournamentRow {
  id: number;
  season_id: number;
  name: string;
  category: Category;
  week_label: string;
  first_match_at: string;
  status: 'OPEN' | 'CLOSED' | 'SCORED';
  created_at: string;
}

export interface PlayerRow {
  id: number;
  name: string;
  country: string | null;
}

export function activeSeason(db: Db): SeasonRow {
  const season = get<SeasonRow>(db, 'SELECT * FROM seasons WHERE is_active = 1 ORDER BY id DESC LIMIT 1');
  if (!season) throw new ApiError(404, 'Nessuna stagione attiva');
  return season;
}

export function seasonById(db: Db, seasonId: number): SeasonRow {
  const season = get<SeasonRow>(db, 'SELECT * FROM seasons WHERE id = ?', seasonId);
  if (!season) throw new ApiError(404, 'Stagione non trovata');
  return season;
}

export function setTiebreak3Mode(db: Db, seasonId: number, mode: SeasonRow['tiebreak3']): SeasonRow {
  run(db, 'UPDATE seasons SET tiebreak3 = ? WHERE id = ?', mode, seasonId);
  return seasonById(db, seasonId);
}

export function getRoster(db: Db, seasonId: number, userId: number): PlayerRow[] {
  return all<PlayerRow>(
    db,
    `SELECT tp.id, tp.name, tp.country
       FROM roster_entries re
       JOIN tennis_players tp ON tp.id = re.tennis_player_id
      WHERE re.season_id = ? AND re.user_id = ?
      ORDER BY re.position`,
    seasonId,
    userId,
  );
}

export function rosterIds(db: Db, seasonId: number, userId: number): number[] {
  return getRoster(db, seasonId, userId).map((player) => player.id);
}

/** Imposta la rosa di 22 tennisti di un partecipante (sostituisce la precedente). */
export function setRoster(db: Db, seasonId: number, userId: number, playerIds: number[]): PlayerRow[] {
  if (playerIds.length !== ROSTER_SIZE) {
    throw new ApiError(400, `La rosa deve contenere esattamente ${ROSTER_SIZE} tennisti`);
  }
  if (new Set(playerIds).size !== playerIds.length) {
    throw new ApiError(400, 'La rosa contiene tennisti duplicati');
  }
  const placeholders = playerIds.map(() => '?').join(',');
  const found = all<{ id: number }>(
    db,
    `SELECT id FROM tennis_players WHERE id IN (${placeholders})`,
    ...playerIds,
  );
  if (found.length !== playerIds.length) {
    throw new ApiError(400, 'Alcuni tennisti non esistono');
  }

  db.exec('BEGIN');
  try {
    run(db, 'DELETE FROM roster_entries WHERE season_id = ? AND user_id = ?', seasonId, userId);
    playerIds.forEach((playerId, index) => {
      run(
        db,
        'INSERT INTO roster_entries (season_id, user_id, tennis_player_id, position) VALUES (?, ?, ?, ?)',
        seasonId,
        userId,
        playerId,
        index + 1,
      );
    });
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return getRoster(db, seasonId, userId);
}

export function listTournaments(db: Db, seasonId: number): TournamentRow[] {
  return all<TournamentRow>(
    db,
    'SELECT * FROM tournaments WHERE season_id = ? ORDER BY first_match_at, id',
    seasonId,
  );
}

export function tournamentById(db: Db, tournamentId: number): TournamentRow {
  const tournament = get<TournamentRow>(db, 'SELECT * FROM tournaments WHERE id = ?', tournamentId);
  if (!tournament) throw new ApiError(404, 'Torneo non trovato');
  return tournament;
}

export interface CreateTournamentInput {
  seasonId: number;
  name: string;
  category: Category;
  weekLabel: string;
  firstMatchAt: string;
}

export function createTournament(db: Db, input: CreateTournamentInput): TournamentRow {
  seasonById(db, input.seasonId);
  const result = run(
    db,
    `INSERT INTO tournaments (season_id, name, category, week_label, first_match_at, status, created_at)
     VALUES (?, ?, ?, ?, ?, 'OPEN', ?)`,
    input.seasonId,
    input.name,
    input.category,
    input.weekLabel,
    input.firstMatchAt,
    now(),
  );
  return tournamentById(db, Number(result.lastInsertRowid));
}

export interface WeeklyEntryInput {
  playerId: number;
  atpPoints: number;
  played: boolean;
  retired: boolean;
  entryList?: number;
  atpRank?: number;
}

/** Inserisce/aggiorna i punti ATP settimanali dei tennisti per un torneo. */
export function upsertWeeklyEntries(db: Db, tournamentId: number, entries: WeeklyEntryInput[]): void {
  tournamentById(db, tournamentId);
  db.exec('BEGIN');
  try {
    for (const entry of entries) {
      run(
        db,
        `INSERT INTO weekly_entries (tournament_id, tennis_player_id, atp_points, played, retired, entry_list, atp_rank)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (tournament_id, tennis_player_id) DO UPDATE SET
           atp_points = excluded.atp_points,
           played = excluded.played,
           retired = excluded.retired,
           entry_list = excluded.entry_list,
           atp_rank = excluded.atp_rank`,
        tournamentId,
        entry.playerId,
        entry.atpPoints,
        entry.played ? 1 : 0,
        entry.retired ? 1 : 0,
        entry.entryList ?? 9999,
        entry.atpRank ?? 9999,
      );
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

interface WeeklyEntryRow {
  tennis_player_id: number;
  name: string;
  atp_points: number;
  played: number;
  retired: number;
  entry_list: number;
  atp_rank: number;
}

export function weeklyMap(db: Db, tournamentId: number): Map<number, PlayerWeek> {
  const rows = all<WeeklyEntryRow>(
    db,
    `SELECT we.*, tp.name
       FROM weekly_entries we
       JOIN tennis_players tp ON tp.id = we.tennis_player_id
      WHERE we.tournament_id = ?`,
    tournamentId,
  );
  const map = new Map<number, PlayerWeek>();
  for (const row of rows) {
    map.set(row.tennis_player_id, {
      playerId: row.tennis_player_id,
      name: row.name,
      atpPoints: row.atp_points,
      played: row.played === 1,
      retired: row.retired === 1,
      entryList: row.entry_list,
      atpRank: row.atp_rank,
    });
  }
  return map;
}

export interface StoredLineup {
  id: number;
  tournamentId: number;
  userId: number;
  submittedAt: string;
  inherited: boolean;
  submission: LineupSubmission;
}

/** Salva la formazione dopo averla validata contro la rosa del partecipante. */
export function saveLineup(
  db: Db,
  tournamentId: number,
  userId: number,
  submission: LineupSubmission,
  options: { inherited?: boolean; submittedAt?: string } = {},
): StoredLineup {
  const tournament = tournamentById(db, tournamentId);
  const season = seasonById(db, tournament.season_id);
  const roster = rosterIds(db, season.id, userId);
  if (roster.length === 0) {
    throw new ApiError(400, 'Rosa non ancora impostata');
  }

  const errors = validateLineup(tournament.category, roster, submission);
  if (errors.length > 0) {
    throw new ApiError(400, errors.join('; '));
  }

  const submittedAt = options.submittedAt ?? now();
  const inherited = options.inherited ? 1 : 0;

  db.exec('BEGIN');
  try {
    run(
      db,
      `INSERT INTO lineups (tournament_id, user_id, submitted_at, inherited)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (tournament_id, user_id) DO UPDATE SET
         submitted_at = excluded.submitted_at,
         inherited = excluded.inherited`,
      tournamentId,
      userId,
      submittedAt,
      inherited,
    );
    const lineup = get<{ id: number }>(
      db,
      'SELECT id FROM lineups WHERE tournament_id = ? AND user_id = ?',
      tournamentId,
      userId,
    )!;
    run(db, 'DELETE FROM lineup_slots WHERE lineup_id = ?', lineup.id);
    run(db, 'DELETE FROM lineup_reserves WHERE lineup_id = ?', lineup.id);
    submission.sets.forEach((set, setIndex) => {
      set.forEach((playerId, slotIndex) => {
        run(
          db,
          'INSERT INTO lineup_slots (lineup_id, set_index, slot_index, tennis_player_id) VALUES (?, ?, ?, ?)',
          lineup.id,
          setIndex,
          slotIndex,
          playerId,
        );
      });
    });
    submission.reserves.forEach((playerId, index) => {
      run(
        db,
        'INSERT INTO lineup_reserves (lineup_id, position, tennis_player_id) VALUES (?, ?, ?)',
        lineup.id,
        index + 1,
        playerId,
      );
    });
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  return getLineup(db, tournamentId, userId)!;
}

export function getLineup(db: Db, tournamentId: number, userId: number): StoredLineup | null {
  const lineup = get<{ id: number; submitted_at: string; inherited: number }>(
    db,
    'SELECT id, submitted_at, inherited FROM lineups WHERE tournament_id = ? AND user_id = ?',
    tournamentId,
    userId,
  );
  if (!lineup) return null;

  const slots = all<{ set_index: number; slot_index: number; tennis_player_id: number }>(
    db,
    'SELECT set_index, slot_index, tennis_player_id FROM lineup_slots WHERE lineup_id = ? ORDER BY set_index, slot_index',
    lineup.id,
  );
  const reserves = all<{ tennis_player_id: number }>(
    db,
    'SELECT tennis_player_id FROM lineup_reserves WHERE lineup_id = ? ORDER BY position',
    lineup.id,
  );

  const sets: number[][] = [];
  for (const slot of slots) {
    sets[slot.set_index] ??= [];
    sets[slot.set_index][slot.slot_index] = slot.tennis_player_id;
  }

  return {
    id: lineup.id,
    tournamentId,
    userId,
    submittedAt: lineup.submitted_at,
    inherited: lineup.inherited === 1,
    submission: { sets, reserves: reserves.map((reserve) => reserve.tennis_player_id) },
  };
}

/** Ultima formazione consegnata prima di un dato torneo (per l'ereditarieta'). */
export function previousLineup(
  db: Db,
  seasonId: number,
  userId: number,
  before: string,
): StoredLineup | null {
  const previous = get<{ tournament_id: number }>(
    db,
    `SELECT l.tournament_id
       FROM lineups l
       JOIN tournaments t ON t.id = l.tournament_id
      WHERE l.user_id = ? AND t.season_id = ? AND t.first_match_at < ?
      ORDER BY t.first_match_at DESC, t.id DESC
      LIMIT 1`,
    userId,
    seasonId,
    before,
  );
  return previous ? getLineup(db, previous.tournament_id, userId) : null;
}

/** Rappresentazione usata dal client: id del tennista + punti settimanali noti. */
export interface LineupPlayerView {
  playerId: number;
  name: string;
  atpPoints: number;
  played: boolean;
}

export function lineupView(slots: SetSlot[]): LineupPlayerView[] {
  return slots.map((slot) => ({
    playerId: slot.playerId,
    name: slot.name,
    atpPoints: slot.atpPoints,
    played: slot.played,
  }));
}
