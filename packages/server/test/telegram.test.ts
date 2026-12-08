import type { AddressInfo } from 'node:net';
import type { ClientToServerEvents, RoomView, ServerToClientEvents, SessionInfo } from '@gamedeck/shared';
import { io as connect, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { PlayerService } from '../src/players/player-service.js';
import {
  InitDataError,
  displayNameOf,
  signInitData,
  verifyInitData,
  type TelegramUser,
} from '../src/telegram/init-data.js';
import { testDatabase } from './helpers.js';

const BOT_TOKEN = '123456:TEST-token';
const now = new Date('2026-10-31T12:00:00Z');
const authDate = String(Math.floor(now.getTime() / 1000));

/** Telegram id уникален в базе, поэтому каждому тесту — свой пользователь. */
let nextId = 1000;
const tgUser = (extra: Partial<TelegramUser> = {}): TelegramUser => ({
  id: nextId++,
  first_name: 'Иван',
  last_name: 'Тестов',
  photo_url: 'https://t.me/i/userpic/320/test.jpg',
  ...extra,
});
const initDataFor = (user: TelegramUser, extra: Record<string, string> = {}) =>
  signInitData({ auth_date: authDate, user: JSON.stringify(user), ...extra }, BOT_TOKEN);

describe('проверка initData', () => {
  const opts = { botToken: BOT_TOKEN, maxAgeSec: 3600, now };

  it('принимает подпись Telegram и достаёт пользователя и start_param', () => {
    const user = tgUser();
    const launch = verifyInitData(initDataFor(user, { start_param: 'K7M2Q', query_id: 'AAE' }), opts);
    expect(launch.user).toEqual(user);
    expect(launch.startParam).toBe('K7M2Q');
  });

  it('отклоняет подделанные поля', () => {
    const raw = new URLSearchParams(initDataFor(tgUser()));
    raw.set('user', JSON.stringify(tgUser({ id: 1 })));
    expect(() => verifyInitData(raw.toString(), opts)).toThrow(InitDataError);
  });

  it('отклоняет подпись чужого бота', () => {
    const raw = signInitData({ auth_date: authDate, user: JSON.stringify(tgUser()) }, '999:other');
    expect(() => verifyInitData(raw, opts)).toThrow(/подпись/);
  });

  it('отклоняет устаревшую initData', () => {
    const later = new Date(now.getTime() + 2 * 3600_000);
    expect(() => verifyInitData(initDataFor(tgUser()), { ...opts, now: later })).toThrow(/устарела/);
  });

  it('отклоняет строку без подписи', () => {
    expect(() => verifyInitData('auth_date=1&user=%7B%7D', opts)).toThrow(/нет подписи/);
  });
});

describe('игрок из Telegram', () => {
  let players: PlayerService;

  beforeAll(async () => {
    players = new PlayerService((await testDatabase()).db, 500);
  });

  it('один telegram id — один профиль, имя и аватар обновляются', async () => {
    const user = tgUser();
    const first = await players.resolveTelegram(user, undefined);
    const second = await players.resolveTelegram({ ...user, first_name: 'Пётр', photo_url: undefined }, undefined);
    expect(second.playerId).toBe(first.playerId);
    // Без старого токена — новая сессия, но игрок тот же.
    expect(second.token).not.toBe(first.token);

    const profile = await players.profile(first.playerId);
    expect(profile).toMatchObject({ displayName: 'Пётр Тестов', avatarUrl: null });
  });

  it('ник по умолчанию — username из Telegram, иначе имя и фамилия', () => {
    expect(displayNameOf(tgUser({ username: 'player_one' }))).toBe('player_one');
    expect(displayNameOf(tgUser())).toBe('Иван Тестов');
  });

  it('новый игрок получает ник из Telegram и следует за его сменой', async () => {
    const user = tgUser({ username: 'player_one' });
    const { playerId } = await players.resolveTelegram(user, undefined);
    expect((await players.profile(playerId))?.displayName).toBe('player_one');

    await players.resolveTelegram({ ...user, username: 'player_two' }, undefined);
    expect((await players.profile(playerId))?.displayName).toBe('player_two');
  });

  it('ник, который игрок сменил сам, вход из Telegram не перетирает', async () => {
    const user = tgUser({ username: 'player_one' });
    const { playerId } = await players.resolveTelegram(user, undefined);
    await players.rename(playerId, 'Кубист');

    await players.resolveTelegram(user, undefined);
    await players.resolveTelegram({ ...user, username: 'player_two' }, undefined);
    expect((await players.profile(playerId))?.displayName).toBe('Кубист');
  });

  it('игрок, вошедший до появления telegram_name, получает свежий ник из Telegram', async () => {
    const user = tgUser({ username: 'player_one' });
    const { playerId } = await players.register({ telegramId: user.id, displayName: 'Иван Тестов' });
    await players.resolveTelegram(user, undefined);
    expect((await players.profile(playerId))?.displayName).toBe('player_one');
  });

  it('анонимный игрок с токеном привязывается к Telegram и не теряет профиль', async () => {
    const anon = await players.register();
    const linked = await players.resolveTelegram(tgUser(), anon.token);
    expect(linked).toEqual(anon);
    expect(await players.avatarUrl(anon.playerId)).toBe('https://t.me/i/userpic/320/test.jpg');
    // У анонима было имя по умолчанию — теперь ник из Telegram.
    expect((await players.profile(anon.playerId))?.displayName).toBe('Иван Тестов');
  });

  it('имя, выбранное в браузере, при привязке к Telegram сохраняется', async () => {
    const anon = await players.register({ displayName: 'Иван из браузера' });
    await players.resolveTelegram(tgUser({ username: 'player_one' }), anon.token);
    expect((await players.profile(anon.playerId))?.displayName).toBe('Иван из браузера');
  });

  it('чужой токен не перепривязывает уже привязанного игрока', async () => {
    const owner = await players.resolveTelegram(tgUser(), undefined);
    const stranger = await players.resolveTelegram(tgUser(), owner.token);
    expect(stranger.playerId).not.toBe(owner.playerId);
  });
});

describe('вход через Telegram по сокету', () => {
  let url: string;
  let close: () => Promise<void>;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    const { db } = await testDatabase();
    // maxAgeSec большой: в тесте подпись сделана «на 2026-10-31», а часы идут настоящие.
    const { app } = await buildApp({ db, telegram: { botToken: BOT_TOKEN, maxAgeSec: 10 ** 9 } });
    await app.listen({ host: '127.0.0.1', port: 0 });
    url = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
    close = () => app.close();
  });

  afterAll(async () => {
    sockets.forEach((s) => s.disconnect());
    await close();
  });

  const open = (auth: Record<string, unknown>) => {
    const socket: Socket<ServerToClientEvents, ClientToServerEvents> = connect(url, {
      auth,
      transports: ['websocket'],
    });
    sockets.push(socket);
    return socket;
  };

  it('проверенный игрок садится за стол со своим аватаром', async () => {
    const socket = open({ initData: initDataFor(tgUser()) });
    await new Promise<SessionInfo>((resolve) => socket.once('session', resolve));
    const result = await socket.emitWithAck('room:create', { name: 'Иван' });
    expect(result.ok).toBe(true);
    const room = (result as { data: RoomView }).data;
    expect(room.players[0]?.avatarUrl).toBe('https://t.me/i/userpic/320/test.jpg');
  });

  it('поддельная initData — отказ в подключении', async () => {
    const forged = signInitData({ auth_date: authDate, user: JSON.stringify(tgUser()) }, '999:other');
    const socket = open({ initData: forged });
    const error = await new Promise<Error>((resolve) => socket.once('connect_error', resolve));
    expect(error.message).toBe('TELEGRAM_AUTH_FAILED');
  });
});

describe('закрытый режим TELEGRAM_ONLY', () => {
  let url: string;
  let close: () => Promise<void>;
  let anonToken: string;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    const { db } = await testDatabase();
    const built = await buildApp({
      db,
      telegram: { botToken: BOT_TOKEN, maxAgeSec: 10 ** 9 },
      telegramAppUrl: 'https://t.me/example_bot/play',
      telegramOnly: true,
    });
    anonToken = (await built.players.register()).token;
    await built.app.listen({ host: '127.0.0.1', port: 0 });
    url = `http://127.0.0.1:${(built.app.server.address() as AddressInfo).port}`;
    close = () => built.app.close();
  });

  afterAll(async () => {
    sockets.forEach((s) => s.disconnect());
    await close();
  });

  const open = (auth: Record<string, unknown>) => {
    const socket: Socket<ServerToClientEvents, ClientToServerEvents> = connect(url, {
      auth,
      transports: ['websocket'],
    });
    sockets.push(socket);
    return socket;
  };

  it('без BOT_TOKEN сервер отказывается запускаться в режиме TELEGRAM_ONLY', async () => {
    const { db } = await testDatabase();
    await expect(buildApp({ db, telegramOnly: true })).rejects.toThrow(/BOT_TOKEN/);
  });

  it('отклоняет браузерный сокет без initData и старый анонимный токен', async () => {
    const bare = open({});
    expect((await new Promise<Error>((resolve) => bare.once('connect_error', resolve))).message).toBe(
      'TELEGRAM_REQUIRED',
    );

    const withAnonToken = open({ token: anonToken });
    expect((await new Promise<Error>((resolve) => withAnonToken.once('connect_error', resolve))).message).toBe(
      'TELEGRAM_REQUIRED',
    );
  });

  it('закрывает игровые HTTP-ручки от браузера и анонимных токенов, оставляя health и config', async () => {
    expect((await fetch(`${url}/api/health`)).status).toBe(200);
    const cfg = (await (await fetch(`${url}/api/config`)).json()) as Record<string, unknown>;
    expect(cfg).toMatchObject({ telegramOnly: true, telegramAppUrl: 'https://t.me/example_bot/play' });

    for (const path of ['/api/rooms', '/api/leaderboard', '/api/shop/catalog', '/api/me']) {
      expect((await fetch(`${url}${path}`)).status).toBe(401);
      expect((await fetch(`${url}${path}`, { headers: { authorization: `Bearer ${anonToken}` } })).status).toBe(401);
    }
  });

  it('пускает игрока с подписанной initData на сокет и в HTTP API', async () => {
    const socket = open({ initData: initDataFor(tgUser()) });
    const session = await new Promise<SessionInfo>((resolve) => socket.once('session', resolve));
    const auth = { authorization: `Bearer ${session.token}` };

    expect((await fetch(`${url}/api/me`, { headers: auth })).status).toBe(200);
    expect((await fetch(`${url}/api/rooms`, { headers: auth })).status).toBe(200);
    expect((await fetch(`${url}/api/leaderboard`, { headers: auth })).status).toBe(200);
    expect((await fetch(`${url}/api/shop/catalog`, { headers: auth })).status).toBe(200);
  });
});
