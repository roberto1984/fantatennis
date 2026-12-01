/**
 * Popola il database con una stagione dimostrativa:
 * 1 presidente, 4 partecipanti, 40 tennisti, rose da 22, 3 tornei,
 * punti ATP settimanali, formazioni, calendario e risultati della prima settimana.
 *
 * Uso: npm run seed            (aggiunge i dati se il DB e' vuoto)
 *      npm run seed -- --reset (cancella tutto e ricrea)
 */
import { openDatabase } from './db/index.js';
import { all, get, now, run } from './db/index.js';
import { hashPassword } from './auth.js';
import { setRoster } from './services/league.js';
import { createFixture, scoreFixture } from './services/contest.js';
import type { Category } from './domain/types.js';

const dbPath = process.env.DB_PATH ?? 'data/fantatennis.db';
const db = openDatabase(dbPath);
const reset = process.argv.includes('--reset');

if (reset) {
  for (const table of [
    'results',
    'fixtures',
    'lineup_reserves',
    'lineup_slots',
    'lineups',
    'weekly_entries',
    'tournaments',
    'roster_entries',
    'tennis_players',
    'seasons',
    'users',
  ]) {
    run(db, `DELETE FROM ${table}`);
  }
}

const existing = get<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM seasons');
if (!existing || existing.n > 0) {
  console.log('Il database contiene gia\' una stagione. Usa --reset per ricrearla.');
  process.exit(0);
}

const TENNIS_PLAYERS = [
  'Jannik Sinner',
  'Carlos Alcaraz',
  'Novak Djokovic',
  'Alexander Zverev',
  'Daniil Medvedev',
  'Taylor Fritz',
  'Casper Ruud',
  'Andrey Rublev',
  'Alex de Minaur',
  'Tommy Paul',
  'Stefanos Tsitsipas',
  'Holger Rune',
  'Hubert Hurkacz',
  'Ben Shelton',
  'Frances Tiafoe',
  'Lorenzo Musetti',
  'Ugo Humbert',
  'Jack Draper',
  'Arthur Fils',
  'Sebastian Korda',
  'Karen Khachanov',
  'Felix Auger-Aliassime',
  'Matteo Berrettini',
  'Matteo Arnaldi',
  'Flavio Cobolli',
  'Lorenzo Sonego',
  'Fabio Fognini',
  'Luciano Darderi',
  'Arthur Rinderknech',
  'Jiri Lehecka',
  'Tomas Machac',
  'Alexei Popyrin',
  'Jordan Thompson',
  'Sebastian Baez',
  'Francisco Cerundolo',
  'Nicolas Jarry',
  'Alejandro Tabilo',
  'Cameron Norrie',
  'Gael Monfils',
  'Denis Shapovalov',
];

const startedAt = now();

const season = run(
  db,
  "INSERT INTO seasons (name, tiebreak3, is_active) VALUES ('FantaTennis 2026', 'BEST_PLAYER_RANKING', 1)",
);
const seasonId = Number(season.lastInsertRowid);

for (const name of TENNIS_PLAYERS) {
  run(db, 'INSERT INTO tennis_players (name) VALUES (?)', name);
}
const playerIds = all<{ id: number }>(db, 'SELECT id FROM tennis_players ORDER BY id').map((row) => row.id);

interface DemoUser {
  username: string;
  displayName: string;
  password: string;
  role: 'PLAYER' | 'PRESIDENT';
}

const demoUsers: DemoUser[] = [
  { username: 'presidente', displayName: 'Presidente di Lega', password: 'presidente123', role: 'PRESIDENT' },
  { username: 'mario', displayName: 'Mario Rossi', password: 'password123', role: 'PLAYER' },
  { username: 'lucia', displayName: 'Lucia Bianchi', password: 'password123', role: 'PLAYER' },
  { username: 'gino', displayName: 'Gino Verdi', password: 'password123', role: 'PLAYER' },
  { username: 'sara', displayName: 'Sara Neri', password: 'password123', role: 'PLAYER' },
];

const userIds = new Map<string, number>();
for (const user of demoUsers) {
  const inserted = run(
    db,
    'INSERT INTO users (username, display_name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)',
    user.username,
    user.displayName,
    hashPassword(user.password),
    user.role,
    startedAt,
  );
  userIds.set(user.username, Number(inserted.lastInsertRowid));
}

const players = ['mario', 'lucia', 'gino', 'sara'];

// Rose diverse: ogni partecipante parte da un offset diverso nella lista.
players.forEach((username, index) => {
  const offset = index * 5;
  const roster = Array.from({ length: 22 }, (_, i) => playerIds[(offset + i) % playerIds.length]);
  setRoster(db, seasonId, userIds.get(username)!, roster);
});

interface DemoTournament {
  name: string;
  category: Category;
  weekLabel: string;
  offsetDays: number;
}

const demoTournaments: DemoTournament[] = [
  { name: 'Australian Open', category: 'SLAM', weekLabel: 'Settimana 3', offsetDays: -21 },
  { name: 'ATP Rotterdam', category: 'ATP', weekLabel: 'Settimana 6', offsetDays: -7 },
  { name: 'Masters 1000 Indian Wells', category: 'MASTERS_1000', weekLabel: 'Settimana 9', offsetDays: 7 },
];

const tournamentIds: number[] = [];
for (const tournament of demoTournaments) {
  const firstMatchAt = new Date(startedAt);
  firstMatchAt.setDate(firstMatchAt.getDate() + tournament.offsetDays);
  firstMatchAt.setHours(10, 0, 0, 0);
  const inserted = run(
    db,
    `INSERT INTO tournaments (season_id, name, category, week_label, first_match_at, status, created_at)
     VALUES (?, ?, ?, ?, ?, 'OPEN', ?)`,
    seasonId,
    tournament.name,
    tournament.category,
    tournament.weekLabel,
    firstMatchAt.toISOString(),
    startedAt,
  );
  tournamentIds.push(Number(inserted.lastInsertRowid));
}

/** Punti ATP settimanali deterministici (pseudo-casuali ma riproducibili). */
function insertWeeklyPoints(tournamentId: number, seed: number): void {
  playerIds.forEach((playerId, index) => {
    const value = (index * 37 + seed * 53) % 360;
    const points = value < 10 ? 0 : value;
    const played = (index + seed) % 11 !== 0;
    const retired = (index + seed) % 17 === 0;
    run(
      db,
      `INSERT INTO weekly_entries (tournament_id, tennis_player_id, atp_points, played, retired, entry_list, atp_rank)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      tournamentId,
      playerId,
      played ? points : 0,
      played ? 1 : 0,
      retired ? 1 : 0,
      index + 1,
      index + 1,
    );
  });
}

/** Formazione tipo: i primi set della rosa, piu' le due riserve successive. */
function lineupFor(username: string, category: Category) {
  const roster = all<{ tennis_player_id: number }>(
    db,
    `SELECT re.tennis_player_id
       FROM roster_entries re
       JOIN users u ON u.id = re.user_id
      WHERE re.season_id = ? AND u.username = ?
      ORDER BY re.position`,
    seasonId,
    username,
  ).map((row) => row.tennis_player_id);

  const setCount = category === 'SLAM' ? 5 : 3;
  const sets: number[][] = [];
  for (let setIndex = 0; setIndex < setCount; setIndex += 1) {
    sets.push(roster.slice(setIndex * 3, setIndex * 3 + 3));
  }
  return { sets, reserves: roster.slice(setCount * 3, setCount * 3 + 2) };
}

function storeLineup(
  tournamentId: number,
  userId: number,
  lineup: { sets: number[][]; reserves: number[] },
  submittedAt: string,
): void {
  const inserted = run(
    db,
    'INSERT INTO lineups (tournament_id, user_id, submitted_at, inherited) VALUES (?, ?, ?, 0)',
    tournamentId,
    userId,
    submittedAt,
  );
  const lineupId = Number(inserted.lastInsertRowid);
  lineup.sets.forEach((set, setIndex) => {
    set.forEach((playerId, slotIndex) => {
      run(
        db,
        'INSERT INTO lineup_slots (lineup_id, set_index, slot_index, tennis_player_id) VALUES (?, ?, ?, ?)',
        lineupId,
        setIndex,
        slotIndex,
        playerId,
      );
    });
  });
  lineup.reserves.forEach((playerId, reserveIndex) => {
    run(
      db,
      'INSERT INTO lineup_reserves (lineup_id, position, tennis_player_id) VALUES (?, ?, ?)',
      lineupId,
      reserveIndex + 1,
      playerId,
    );
  });
}

// Girone all'italiana a 4 partecipanti: 3 giornate, 2 partite per giornata.
const rotation: Array<Array<[number, number]>> = [
  [
    [0, 3],
    [1, 2],
  ],
  [
    [0, 2],
    [3, 1],
  ],
  [
    [0, 1],
    [2, 3],
  ],
];

// Tornei 1 e 2: punti ATP, formazioni, calendario; il primo viene calcolato.
[tournamentIds[0], tournamentIds[1]].forEach((tournamentId, weekIndex) => {
  insertWeeklyPoints(tournamentId, weekIndex + 1);
  const tournament = get<{ category: Category; first_match_at: string }>(
    db,
    'SELECT category, first_match_at FROM tournaments WHERE id = ?',
    tournamentId,
  )!;

  players.forEach((username, index) => {
    // nella seconda settimana gino non consegna: ereditera' la formazione
    if (weekIndex === 1 && username === 'gino') return;
    const lineup = lineupFor(username, tournament.category);
    const submittedAt = new Date(
      Date.parse(tournament.first_match_at) - 86_400_000 + index * 3_600_000,
    );
    storeLineup(tournamentId, userIds.get(username)!, lineup, submittedAt.toISOString());
  });

  rotation.forEach((matchday, matchdayIndex) => {
    const fixtureIds: number[] = [];
    for (const [homeIndex, awayIndex] of matchday) {
      const fixture = createFixture(
        db,
        tournamentId,
        matchdayIndex + 1,
        userIds.get(players[homeIndex])!,
        userIds.get(players[awayIndex])!,
      );
      fixtureIds.push(fixture.id);
    }
    if (weekIndex === 0) {
      fixtureIds.forEach((fixtureId) => scoreFixture(db, fixtureId));
    }
  });
});

const totalResults = get<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM results');
console.log(
  `Seed completato: ${TENNIS_PLAYERS.length} tennisti, ${players.length + 1} utenti, ` +
    `${demoTournaments.length} tornei, ${totalResults?.n ?? 0} risultati calcolati.`,
);
console.log(
  'Credenziali demo: presidente/presidente123, mario|password123, lucia|password123, gino|password123, sara|password123',
);

