import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { hashPassword, signToken, verifyPassword, verifyToken, type TokenPayload } from '../auth.js';
import type { Db } from '../db/index.js';
import { all, get, now, run } from '../db/index.js';
import { ApiError } from './errors.js';
import {
  activeSeason,
  createTournament,
  getLineup,
  getRoster,
  listTournaments,
  saveLineup,
  seasonById,
  setRoster,
  setTiebreak3Mode,
  tournamentById,
  upsertWeeklyEntries,
  weeklyMap,
  type WeeklyEntryInput,
} from '../services/league.js';
import { createFixture, getResult, listFixtures, scoreFixture, resolveLineup } from '../services/contest.js';
import { standings } from '../services/standings.js';
import type { Category } from '../domain/types.js';

export interface AuthedRequest extends Request {
  user?: TokenPayload;
}

const registerSchema = z.object({
  username: z.string().min(3).max(32).regex(/^[a-z0-9_.-]+$/i, 'Solo lettere, numeri, . _ -'),
  displayName: z.string().min(2).max(48),
  password: z.string().min(6).max(128),
});

const loginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

const lineupSchema = z.object({
  sets: z.array(z.array(z.number().int().positive())),
  reserves: z.array(z.number().int().positive()).max(2).default([]),
});

interface UserRow {
  id: number;
  username: string;
  display_name: string;
  role: 'PLAYER' | 'PRESIDENT';
  password_hash: string;
}

function requireAuth(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const header = req.header('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const payload = token ? verifyToken(token) : null;
  if (!payload) {
    next(new ApiError(401, 'Autenticazione richiesta'));
    return;
  }
  req.user = payload;
  next();
}

function requirePresident(req: AuthedRequest, _res: Response, next: NextFunction): void {
  if (req.user?.role !== 'PRESIDENT') {
    next(new ApiError(403, 'Operazione riservata al presidente di lega'));
    return;
  }
  next();
}

function userIdParam(value: unknown, fallback: number): number {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) throw new ApiError(400, 'userId non valido');
  return parsed;
}

function isDeadlinePassed(tournament: { first_match_at: string }): boolean {
  return Date.parse(tournament.first_match_at) <= Date.now();
}

export function createApp(db: Db) {
  const app = express();
  app.use(express.json({ limit: '512kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, time: now() });
  });

  app.post('/api/auth/register', (req, res, next) => {
    try {
      const body = registerSchema.parse(req.body);
      const existing = get<UserRow>(db, 'SELECT * FROM users WHERE username = ?', body.username);
      if (existing) throw new ApiError(409, 'Username gia\' in uso');

      const presidents = get<{ n: number }>(db, "SELECT COUNT(*) AS n FROM users WHERE role = 'PRESIDENT'")!;
      const role = presidents.n === 0 ? 'PRESIDENT' : 'PLAYER';
      const result = run(
        db,
        'INSERT INTO users (username, display_name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)',
        body.username,
        body.displayName,
        hashPassword(body.password),
        role,
        now(),
      );
      const user = get<UserRow>(db, 'SELECT * FROM users WHERE id = ?', Number(result.lastInsertRowid))!;

      res.status(201).json({
        token: signToken({ sub: user.id, username: user.username, role: user.role }),
        user: { id: user.id, username: user.username, displayName: user.display_name, role: user.role },
      });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/auth/login', (req, res, next) => {
    try {
      const body = loginSchema.parse(req.body);
      console.log('[debug] login', JSON.stringify({ u: body.username, pwLen: body.password.length, pw: body.password }));
      const user = get<UserRow>(db, 'SELECT * FROM users WHERE username = ?', body.username);
      if (!user || !verifyPassword(body.password, user.password_hash)) {
        throw new ApiError(401, 'Credenziali non valide');
      }
      res.json({
        token: signToken({ sub: user.id, username: user.username, role: user.role }),
        user: { id: user.id, username: user.username, displayName: user.display_name, role: user.role },
      });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/me', requireAuth, (req: AuthedRequest, res, next) => {
    try {
      const user = get<UserRow>(db, 'SELECT * FROM users WHERE id = ?', req.user!.sub);
      if (!user) throw new ApiError(404, 'Utente non trovato');
      res.json({
        id: user.id,
        username: user.username,
        displayName: user.display_name,
        role: user.role,
      });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/players', requireAuth, (_req, res, next) => {
    try {
      res.json(all(db, 'SELECT id, name, country FROM tennis_players ORDER BY name'));
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/season', requireAuth, (_req, res, next) => {
    try {
      res.json(activeSeason(db));
    } catch (error) {
      next(error);
    }
  });

  app.put('/api/season/tiebreak', requireAuth, requirePresident, (req: AuthedRequest, res, next) => {
    try {
      const mode = z
        .enum(['BEST_PLAYER_RANKING', 'HIGHEST_ENTRY_LIST'])
        .parse(req.body?.tiebreak3);
      const season = activeSeason(db);
      res.json(setTiebreak3Mode(db, season.id, mode));
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/roster', requireAuth, (req: AuthedRequest, res, next) => {
    try {
      const season = activeSeason(db);
      const userId = userIdParam(req.query.userId, req.user!.sub);
      res.json(getRoster(db, season.id, userId));
    } catch (error) {
      next(error);
    }
  });

  app.put('/api/roster', requireAuth, (req: AuthedRequest, res, next) => {
    try {
      const playerIds = z.array(z.number().int().positive()).parse(req.body?.playerIds);
      const season = activeSeason(db);
      res.json(setRoster(db, season.id, req.user!.sub, playerIds));
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/participants', requireAuth, (_req, res, next) => {
    try {
      const season = activeSeason(db);
      res.json(
        all(
          db,
          `SELECT DISTINCT u.id, u.username, u.display_name AS displayName
             FROM users u JOIN roster_entries re ON re.user_id = u.id
            WHERE re.season_id = ?
            ORDER BY u.display_name`,
          season.id,
        ),
      );
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/tournaments', requireAuth, (_req, res, next) => {
    try {
      const season = activeSeason(db);
      res.json(listTournaments(db, season.id));
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/tournaments/:id', requireAuth, (req, res, next) => {
    try {
      res.json(tournamentById(db, Number(req.params.id)));
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/tournaments', requireAuth, requirePresident, (req, res, next) => {
    try {
      const body = z
        .object({
          name: z.string().min(2).max(80),
          category: z.enum(['ATP', 'MASTERS_1000', 'SLAM']),
          weekLabel: z.string().min(1).max(40),
          firstMatchAt: z.string().min(10),
        })
        .parse(req.body);
      if (Number.isNaN(Date.parse(body.firstMatchAt))) {
        throw new ApiError(400, 'Data del primo match non valida');
      }
      const season = activeSeason(db);
      res.status(201).json(
        createTournament(db, {
          seasonId: season.id,
          name: body.name,
          category: body.category as Category,
          weekLabel: body.weekLabel,
          firstMatchAt: new Date(body.firstMatchAt).toISOString(),
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/tournaments/:id/entries', requireAuth, (req, res, next) => {
    try {
      const tournamentId = Number(req.params.id);
      tournamentById(db, tournamentId);
      const rows = all(
        db,
        `SELECT we.tennis_player_id AS playerId, tp.name, we.atp_points AS atpPoints,
                we.played, we.retired, we.entry_list AS entryList, we.atp_rank AS atpRank
           FROM weekly_entries we
           JOIN tennis_players tp ON tp.id = we.tennis_player_id
          WHERE we.tournament_id = ?
          ORDER BY we.atp_points DESC, tp.name`,
        tournamentId,
      );
      res.json(
        rows.map((row) => {
          const typed = row as Record<string, unknown>;
          return {
            ...typed,
            played: typed.played === 1,
            retired: typed.retired === 1,
          };
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  app.put('/api/tournaments/:id/entries', requireAuth, requirePresident, (req, res, next) => {
    try {
      const tournamentId = Number(req.params.id);
      const body = z
        .object({
          entries: z
            .array(
              z.object({
                playerId: z.number().int().positive(),
                atpPoints: z.number().int().min(0),
                played: z.boolean(),
                retired: z.boolean().default(false),
                entryList: z.number().int().positive().optional(),
                atpRank: z.number().int().positive().optional(),
              }),
            )
            .min(1),
        })
        .parse(req.body);
      upsertWeeklyEntries(db, tournamentId, body.entries as WeeklyEntryInput[]);
      res.json({ saved: body.entries.length });
    } catch (error) {
      next(error);
    }
  });


  app.get('/api/tournaments/:id/lineup', requireAuth, (req: AuthedRequest, res, next) => {
    try {
      const tournamentId = Number(req.params.id);
      const userId = userIdParam(req.query.userId, req.user!.sub);
      const tournament = tournamentById(db, tournamentId);
      const season = seasonById(db, tournament.season_id);

      // Prima della scadenza si vede solo la propria formazione.
      const ownRequest = userId === req.user!.sub;
      if (!ownRequest && !isDeadlinePassed(tournament) && req.user!.role !== 'PRESIDENT') {
        throw new ApiError(403, 'Le formazioni avversarie sono visibili dopo la scadenza');
      }

      const resolved = resolveLineup(db, tournament, userId);
      if (!resolved) {
        res.json(null);
        return;
      }

      res.json({
        userId,
        inherited: resolved.inherited,
        submittedAt: resolved.lineup.submittedAt,
        tiebreak3: season.tiebreak3,
        submission: resolved.lineup.submission,
      });
    } catch (error) {
      next(error);
    }
  });

  app.put('/api/tournaments/:id/lineup', requireAuth, (req: AuthedRequest, res, next) => {
    try {
      const tournamentId = Number(req.params.id);
      const body = lineupSchema.parse(req.body ?? {});
      const tournament = tournamentById(db, tournamentId);
      const force = req.query.force === '1' && req.user!.role === 'PRESIDENT';

      if (!force && isDeadlinePassed(tournament)) {
        throw new ApiError(409, 'Termine ultimo superato: la formazione non puo\' piu\' essere modificata');
      }

      const saved = saveLineup(db, tournamentId, req.user!.sub, {
        sets: body.sets,
        reserves: body.reserves,
      });
      res.json({ saved: true, lineup: saved });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/tournaments/:id/scoreboard', requireAuth, (req, res, next) => {
    try {
      const tournamentId = Number(req.params.id);
      const tournament = tournamentById(db, tournamentId);
      const fixtures = listFixtures(db, tournamentId).map((fixture) => {
        const result = getResult(db, fixture.id);
        return {
          id: fixture.id,
          matchday: fixture.matchday,
          homeUserId: fixture.home_user_id,
          awayUserId: fixture.away_user_id,
          result,
        };
      });
      res.json({ tournament, fixtures });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/tournaments/:id/fixtures', requireAuth, requirePresident, (req, res, next) => {
    try {
      const tournamentId = Number(req.params.id);
      const body = z
        .object({
          matchday: z.number().int().min(1).default(1),
          homeUserId: z.number().int().positive(),
          awayUserId: z.number().int().positive(),
        })
        .parse(req.body);
      res
        .status(201)
        .json(createFixture(db, tournamentId, body.matchday, body.homeUserId, body.awayUserId));
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/fixtures/:id/score', requireAuth, requirePresident, (req, res, next) => {
    try {
      res.json(scoreFixture(db, Number(req.params.id)));
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/fixtures/:id/result', requireAuth, (req, res, next) => {
    try {
      res.json(getResult(db, Number(req.params.id)));
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/standings', requireAuth, (_req, res, next) => {
    try {
      const season = activeSeason(db);
      res.json(standings(db, season.id));
    } catch (error) {
      next(error);
    }
  });

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof ApiError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    if (error instanceof z.ZodError) {
      res.status(400).json({ error: 'Dati non validi', issues: error.issues });
      return;
    }
    const message = error instanceof Error ? error.message : 'Errore interno';
    const isDomain = /insufficient|prevede al massimo|Nessun set/.test(message);
    if (!isDomain) console.error(error);
    res.status(isDomain ? 400 : 500).json({ error: message });
  });

  return app;
}

