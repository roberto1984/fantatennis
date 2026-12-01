import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDatabase, run, type Db } from '../src/db/index.js';
import { createApp } from '../src/http/app.js';

let db: Db;
let server: Server;
let base: string;

interface ApiResult<T = any> {
  status: number;
  data: T;
}

async function api<T = any>(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {},
): Promise<ApiResult<T>> {
  const response = await fetch(`${base}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null };
}

const PLAYER_COUNT = 32;
const playerIds: number[] = [];
const tokens: Record<string, string> = {};
const userIds: Record<string, number> = {};

beforeAll(async () => {
  db = openDatabase(':memory:');
  run(db, `INSERT INTO seasons (name, tiebreak3, is_active) VALUES ('Test 2026', 'BEST_PLAYER_RANKING', 1)`);
  for (let index = 1; index <= PLAYER_COUNT; index += 1) {
    const name = `Tennista ${String(index).padStart(2, '0')}`;
    const result = run(db, 'INSERT INTO tennis_players (name, country) VALUES (?, ?)', name, 'ITA');
    playerIds.push(Number(result.lastInsertRowid));
  }

  server = createApp(db).listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  db.close();
});

async function register(username: string, displayName: string): Promise<ApiResult> {
  return api('/api/auth/register', {
    method: 'POST',
    body: { username, displayName, password: 'password123' },
  });
}

describe('API FantaTennis', () => {
  it('espone /api/health', async () => {
    const result = await api('/api/health');
    expect(result.status).toBe(200);
    expect(result.data.ok).toBe(true);
  });

  it('il primo utente registrato diventa presidente', async () => {
    const president = await register('presidente', 'Presidente Lega');
    expect(president.status).toBe(201);
    expect(president.data.user.role).toBe('PRESIDENT');
    tokens.presidente = president.data.token;
    userIds.presidente = president.data.user.id;

    const mario = await register('mario', 'Mario Rossi');
    const lucia = await register('lucia', 'Lucia Bianchi');
    expect(mario.data.user.role).toBe('PLAYER');
    expect(lucia.data.user.role).toBe('PLAYER');
    tokens.mario = mario.data.token;
    tokens.lucia = lucia.data.token;
    userIds.mario = mario.data.user.id;
    userIds.lucia = lucia.data.user.id;
  });
});

describe('API FantaTennis - lega', () => {
  it('elenca i tennisti del catalogo', async () => {
    const result = await api('/api/players', { token: tokens.mario });
    expect(result.status).toBe(200);
    expect(result.data).toHaveLength(PLAYER_COUNT);
  });

  it('valida la dimensione della rosa (22 tennisti)', async () => {
    const wrong = await api('/api/roster', {
      method: 'PUT',
      token: tokens.mario,
      body: { playerIds: playerIds.slice(0, 21) },
    });
    expect(wrong.status).toBe(400);
    expect(String(wrong.data.error)).toMatch(/22/);

    for (const user of ['mario', 'lucia']) {
      const ok = await api('/api/roster', {
        method: 'PUT',
        token: tokens[user],
        body: { playerIds: playerIds.slice(0, 22) },
      });
      expect(ok.status).toBe(200);
    }

    const roster = await api('/api/roster', { token: tokens.mario });
    expect(roster.data).toHaveLength(22);
  });

  it('solo il presidente crea i tornei', async () => {
    const body = {
      name: 'Roma Open',
      category: 'ATP',
      weekLabel: 'Settimana 20',
      firstMatchAt: '2035-05-12T09:00:00.000Z',
    };
    const denied = await api('/api/tournaments', { method: 'POST', token: tokens.mario, body });
    expect(denied.status).toBe(403);

    const created = await api('/api/tournaments', { method: 'POST', token: tokens.presidente, body });
    expect(created.status).toBe(201);
    expect(created.data.category).toBe('ATP');
  });

  it('salva i punti settimanali (solo presidente)', async () => {
    const tournaments = await api('/api/tournaments', { token: tokens.mario });
    const tournamentId = tournaments.data[0].id;

    const entries = playerIds.map((playerId, index) => ({
      playerId,
      atpPoints: 1000 - index * 10,
      played: true,
      retired: false,
      entryList: index + 1,
      atpRank: index + 1,
    }));

    const denied = await api(`/api/tournaments/${tournamentId}/entries`, {
      method: 'PUT',
      token: tokens.mario,
      body: { entries },
    });
    expect(denied.status).toBe(403);

    const saved = await api(`/api/tournaments/${tournamentId}/entries`, {
      method: 'PUT',
      token: tokens.presidente,
      body: { entries },
    });
    expect(saved.status).toBe(200);

    const listed = await api(`/api/tournaments/${tournamentId}/entries`, { token: tokens.mario });
    expect(listed.data).toHaveLength(PLAYER_COUNT);
    expect(listed.data[0].atpPoints).toBe(1000);
  });
});

describe('API FantaTennis - formazioni e risultati', () => {
  let tournamentId: number;
  let fixtureId: number;

  const lineup = (offset: number) => ({
    sets: [0, 1, 2].map((set) => [0, 1, 2].map((slot) => playerIds[offset + set * 3 + slot])),
    reserves: [playerIds[offset + 9], playerIds[offset + 10]],
  });

  it('prepara il torneo aperto', async () => {
    const list = await api('/api/tournaments', { token: tokens.presidente });
    tournamentId = list.data[0].id;
    expect(tournamentId).toBeGreaterThan(0);
  });

  it('salva le formazioni entro la scadenza', async () => {
    const marioSaved = await api(`/api/tournaments/${tournamentId}/lineup`, {
      method: 'PUT',
      token: tokens.mario,
      body: lineup(0),
    });
    expect(marioSaved.status).toBe(200);

    const luciaSaved = await api(`/api/tournaments/${tournamentId}/lineup`, {
      method: 'PUT',
      token: tokens.lucia,
      body: lineup(9),
    });
    expect(luciaSaved.status).toBe(200);
  });

  it('nasconde le formazioni avversarie prima della scadenza', async () => {
    const hidden = await api(`/api/tournaments/${tournamentId}/lineup?userId=${userIds.lucia}`, {
      token: tokens.mario,
    });
    expect(hidden.status).toBe(403);

    const own = await api(`/api/tournaments/${tournamentId}/lineup`, { token: tokens.mario });
    expect(own.status).toBe(200);
    expect(own.data.submission.sets).toHaveLength(3);
    expect(own.data.submission.reserves).toHaveLength(2);

    const president = await api(`/api/tournaments/${tournamentId}/lineup?userId=${userIds.lucia}`, {
      token: tokens.presidente,
    });
    expect(president.status).toBe(200);
    expect(president.data.userId).toBe(userIds.lucia);
  });

  it('genera il tabellone e calcola il risultato', async () => {
    const fixture = await api(`/api/tournaments/${tournamentId}/fixtures`, {
      method: 'POST',
      token: tokens.presidente,
      body: { matchday: 1, homeUserId: userIds.mario, awayUserId: userIds.lucia },
    });
    expect(fixture.status).toBe(201);
    fixtureId = fixture.data.id;

    const denied = await api(`/api/fixtures/${fixtureId}/score`, { method: 'POST', token: tokens.mario });
    expect(denied.status).toBe(403);

    const scored = await api(`/api/fixtures/${fixtureId}/score`, {
      method: 'POST',
      token: tokens.presidente,
    });
    expect(scored.status).toBe(200);
    expect(scored.data.homeUserId).toBe(userIds.mario);
    expect(scored.data.winnerUserId).toBe(userIds.mario);
    expect(scored.data.detail.sets.length).toBeGreaterThan(0);
    expect(scored.data.homeSets + scored.data.awaySets).toBeGreaterThan(0);

    const board = await api(`/api/tournaments/${tournamentId}/scoreboard`, { token: tokens.mario });
    expect(board.status).toBe(200);
    expect(board.data.fixtures[0].result.winnerUserId).toBe(userIds.mario);
  });

  it('aggiorna la classifica dopo il risultato', async () => {
    const standings = await api('/api/standings', { token: tokens.lucia });
    expect(standings.status).toBe(200);
    const mario = standings.data.find((row: any) => row.userId === userIds.mario);
    const lucia = standings.data.find((row: any) => row.userId === userIds.lucia);
    expect(mario.played).toBe(1);
    expect(mario.wins).toBe(1);
    expect(mario.weeklyPoints).toBeGreaterThan(0);
    expect(lucia.played).toBe(1);
    expect(lucia.losses).toBe(1);
  });

  it('rifiuta la formazione dopo la scadenza', async () => {
    const past = await api('/api/tournaments', {
      method: 'POST',
      token: tokens.presidente,
      body: {
        name: 'Australian Open 2020',
        category: 'SLAM',
        weekLabel: 'Settimana 1',
        firstMatchAt: '2020-01-20T09:00:00.000Z',
      },
    });
    expect(past.status).toBe(201);

    const late = await api(`/api/tournaments/${past.data.id}/lineup`, {
      method: 'PUT',
      token: tokens.mario,
      body: { sets: [[], [], []], reserves: [] },
    });
    expect(late.status).toBe(409);
  });
});
