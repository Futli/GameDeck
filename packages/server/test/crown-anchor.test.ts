import type { AddressInfo } from 'node:net';
import type {
  ClientToServerEvents,
  CrownAnchorState,
  MatchRecord,
  RoomView,
  ServerToClientEvents,
  SessionInfo,
} from '@gamedeck/shared';
import { io as connect, type Socket } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { testDatabase } from './helpers.js';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

function waitForEvent<T>(socket: Client, event: keyof ServerToClientEvents): Promise<T> {
  return new Promise((resolve) => {
    socket.once(event as never, ((data: T) => resolve(data)) as never);
  });
}

describe('«Корона и Якорь»: сервер и расчёт монет с банком', () => {
  const clients: Client[] = [];
  let close: (() => Promise<void>) | undefined;

  afterEach(async () => {
    clients.splice(0).forEach((c) => c.disconnect());
    await close?.();
    close = undefined;
  });

  async function startServer(symbolIndices: number[], startingCoins = 100) {
    let i = 0;
    const { db } = await testDatabase();
    const built = await buildApp({
      db,
      startingCoins,
      disconnectGraceMs: 50,
      rng: () => (symbolIndices[i++ % symbolIndices.length]! + 0.1) / 6,
    });
    await built.app.listen({ host: '127.0.0.1', port: 0 });
    const url = `http://127.0.0.1:${(built.app.server.address() as AddressInfo).port}`;
    close = () => built.app.close();

    const connectClient = async () => {
      const socket: Client = connect(url, { transports: ['websocket'] });
      clients.push(socket);
      const session = await waitForEvent<SessionInfo>(socket, 'session');
      return { socket, session };
    };

    return { ...built, connectClient };
  }

  it('разрешает одиночную игру против банка, отклоняет ставку сверх баланса и начисляет выигрыш в БД', async () => {
    // Индексы [0, 0, 3] => crown, crown, anchor.
    const { players, stats, connectClient } = await startServer([0, 0, 3], 100);
    const { socket, session } = await connectClient();

    const created = await socket.emitWithAck('room:create', {
      name: 'Моряк',
      settings: { gameId: 'crown-anchor' },
    });
    expect(created.ok).toBe(true);

    // Один игрок сразу начинает игру (minPlayers = 1).
    const started = await socket.emitWithAck('game:start');
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.data.status).toBe('playing');

    // Попытка поставить больше баланса (150 > 100) отклоняется сервером.
    const tooMuch = await socket.emitWithAck('game:move', { type: 'bet', bets: { crown: 150 } });
    expect(tooMuch.ok).toBe(false);
    if (!tooMuch.ok) expect(tooMuch.error.code).toBe('INSUFFICIENT_COINS');

    // Ставим 30 на Корону (выпадет 2× => +60) и 10 на Черви (выпадет 0× => −10). Итог: +50.
    const recorded = waitForEvent<MatchRecord>(socket, 'match:recorded');
    const moved = await socket.emitWithAck('game:move', {
      type: 'bet',
      bets: { crown: 30, heart: 10 },
    });
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(moved.data.status).toBe('finished');
    const state = moved.data.game?.state as CrownAnchorState;
    expect(state.dice).toEqual(['crown', 'crown', 'anchor']);
    expect(state.results[session.playerId]).toEqual({ staked: 40, net: 50 });

    const match = await recorded;
    expect(match.players[0]?.coins).toBe(50);
    expect(await players.coins(session.playerId)).toBe(150);

    const history = await stats.history(session.playerId);
    expect(history.matches[0]?.gameId).toBe('crown-anchor');
    expect(history.matches[0]?.coins).toBe(50);
    expect(history.matches[0]?.stake).toBe(40);
  });

  it('в мультиплеере списывает проигрыш и начисляет выигрыш каждому игроку независимо', async () => {
    // Индексы [1, 1, 1] => три пики (spade).
    const { players, connectClient } = await startServer([1, 1, 1], 100);
    const p1 = await connectClient();
    const p2 = await connectClient();

    const created = await p1.socket.emitWithAck('room:create', {
      name: 'Боцман',
      settings: { gameId: 'crown-anchor' },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const code = created.data.code;

    const joined = await p2.socket.emitWithAck('room:join', { code, name: 'Юнга' });
    expect(joined.ok).toBe(true);

    // Хост запускает, второй подтверждает готовность.
    await p1.socket.emitWithAck('game:start');
    const ready = await p2.socket.emitWithAck('room:ready');
    expect(ready.ok).toBe(true);
    if (!ready.ok) return;
    expect(ready.data.status).toBe('playing');

    // p1 ставит 20 на Пики (3 совпадения => +60); p2 ставит 25 на Якорь (0 совпадений => −25).
    const recorded = waitForEvent<MatchRecord>(p1.socket, 'match:recorded');
    const bet1 = await p1.socket.emitWithAck('game:move', { type: 'bet', bets: { spade: 20 } });
    expect(bet1.ok).toBe(true);
    if (bet1.ok) expect(bet1.data.status).toBe('playing');

    const bet2 = await p2.socket.emitWithAck('game:move', { type: 'bet', bets: { anchor: 25 } });
    expect(bet2.ok).toBe(true);
    if (bet2.ok) expect((bet2.data as RoomView).status).toBe('finished');

    const match = await recorded;
    const p1Rec = match.players.find((p) => p.playerId === p1.session.playerId);
    const p2Rec = match.players.find((p) => p.playerId === p2.session.playerId);
    expect(p1Rec?.coins).toBe(60);
    expect(p2Rec?.coins).toBe(-25);

    expect(await players.coins(p1.session.playerId)).toBe(160);
    expect(await players.coins(p2.session.playerId)).toBe(75);
  });

  it('при проигрыше всех игроков банку корректно завершает партию и списывает ставки', async () => {
    // Индексы [5, 5, 5] => три трефы (club).
    const { players, connectClient } = await startServer([5, 5, 5], 80);
    const { socket, session } = await connectClient();

    await socket.emitWithAck('room:create', { name: 'Капитан', settings: { gameId: 'crown-anchor' } });
    await socket.emitWithAck('game:start');

    const recorded = waitForEvent<MatchRecord>(socket, 'match:recorded');
    const moved = await socket.emitWithAck('game:move', { type: 'bet', bets: { crown: 30 } });
    expect(moved.ok).toBe(true);
    if (moved.ok) {
      expect(moved.data.status).toBe('finished');
      expect(moved.data.game?.winnerId).toBeNull();
    }

    const match = await recorded;
    expect(match.players[0]?.coins).toBe(-30);
    expect(await players.coins(session.playerId)).toBe(50);
  });
});
