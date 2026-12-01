-- Schema del FantaTennis (SQLite, usato tramite node:sqlite).

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE,
  display_name  TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'PLAYER' CHECK (role IN ('PLAYER', 'PRESIDENT')),
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS seasons (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  -- criterio n.3 del tie-break di set, configurabile
  tiebreak3  TEXT NOT NULL DEFAULT 'BEST_PLAYER_RANKING'
             CHECK (tiebreak3 IN ('BEST_PLAYER_RANKING', 'HIGHEST_ENTRY_LIST')),
  is_active  INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS tennis_players (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  name    TEXT NOT NULL UNIQUE,
  country TEXT
);

CREATE TABLE IF NOT EXISTS roster_entries (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  season_id        INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tennis_player_id INTEGER NOT NULL REFERENCES tennis_players(id) ON DELETE CASCADE,
  position         INTEGER NOT NULL,
  UNIQUE (season_id, user_id, tennis_player_id)
);

CREATE TABLE IF NOT EXISTS tournaments (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  season_id      INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  name           TEXT NOT NULL,
  category       TEXT NOT NULL CHECK (category IN ('ATP', 'MASTERS_1000', 'SLAM')),
  week_label     TEXT NOT NULL,
  -- scadenza: inizio del primo match del tabellone principale
  first_match_at TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED', 'SCORED')),
  created_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS weekly_entries (
  tournament_id    INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  tennis_player_id INTEGER NOT NULL REFERENCES tennis_players(id) ON DELETE CASCADE,
  atp_points       INTEGER NOT NULL DEFAULT 0,
  played           INTEGER NOT NULL DEFAULT 0,
  retired          INTEGER NOT NULL DEFAULT 0,
  entry_list       INTEGER NOT NULL DEFAULT 9999,
  atp_rank         INTEGER NOT NULL DEFAULT 9999,
  PRIMARY KEY (tournament_id, tennis_player_id)
);

CREATE TABLE IF NOT EXISTS lineups (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  submitted_at TEXT NOT NULL,
  -- 1 se la formazione e' stata ereditata dalla settimana precedente
  inherited    INTEGER NOT NULL DEFAULT 0,
  UNIQUE (tournament_id, user_id)
);

CREATE TABLE IF NOT EXISTS lineup_slots (
  lineup_id        INTEGER NOT NULL REFERENCES lineups(id) ON DELETE CASCADE,
  set_index        INTEGER NOT NULL,
  slot_index       INTEGER NOT NULL,
  tennis_player_id INTEGER NOT NULL REFERENCES tennis_players(id),
  PRIMARY KEY (lineup_id, set_index, slot_index)
);

CREATE TABLE IF NOT EXISTS lineup_reserves (
  lineup_id        INTEGER NOT NULL REFERENCES lineups(id) ON DELETE CASCADE,
  position         INTEGER NOT NULL,
  tennis_player_id INTEGER NOT NULL REFERENCES tennis_players(id),
  PRIMARY KEY (lineup_id, position)
);

CREATE TABLE IF NOT EXISTS fixtures (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  tournament_id  INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  matchday       INTEGER NOT NULL DEFAULT 1,
  home_user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  away_user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE (tournament_id, matchday, home_user_id),
  UNIQUE (tournament_id, matchday, away_user_id)
);

CREATE TABLE IF NOT EXISTS results (
  fixture_id     INTEGER PRIMARY KEY REFERENCES fixtures(id) ON DELETE CASCADE,
  winner_user_id INTEGER REFERENCES users(id),
  home_sets      INTEGER NOT NULL,
  away_sets      INTEGER NOT NULL,
  home_games     INTEGER NOT NULL,
  away_games     INTEGER NOT NULL,
  detail_json    TEXT NOT NULL,
  computed_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_weekly_entries_tournament ON weekly_entries (tournament_id);
CREATE INDEX IF NOT EXISTS idx_lineup_slots_lineup ON lineup_slots (lineup_id);
CREATE INDEX IF NOT EXISTS idx_fixtures_tournament ON fixtures (tournament_id);
