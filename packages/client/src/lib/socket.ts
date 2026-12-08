import type {
  AckResult,
  ClientToServerEvents,
  CreateRoomInput,
  MyProfile,
  JoinRoomInput,
  MoveInput,
  RoomSummary,
  RoomView,
  ServerToClientEvents,
  UpdateSettingsInput,
} from '@gamedeck/shared';
import { io, type Socket } from 'socket.io-client';
import { nextCrownAnchorHistory } from '../components/crown-anchor/view';
import { errorText, t } from '../i18n';
import { getState, setState } from './store';
import { tg } from './telegram';

const TOKEN_KEY = 'gamedeck.token';

const readToken = () => {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
};

/**
 * Одно соединение на всё приложение. auth вызывается при каждом (пере)подключении,
 * поэтому после обрыва сервер получит свежий токен и вернёт нас в комнату.
 * В Telegram добавляем initData: сервер проверит подпись и узнает, кто мы.
 */
export const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io({
  auth: (cb) => cb({ token: readToken(), ...(tg ? { initData: tg.initData } : {}) }),
});

socket.on('connect', () => setState({ connected: true }));
socket.on('connect_error', (err) => {
  // Ошибка из middleware сервера: Socket.IO сам больше не переподключается.
  if (err.message === 'TELEGRAM_REQUIRED') {
    setState({ telegramRequired: true, connected: false, room: null, lastMatch: null });
    socket.disconnect();
  } else if (err.message === 'TELEGRAM_AUTH_FAILED') {
    setState({ notice: t().app.telegramAuthFailed });
  }
});

// Настройки сервера: ссылка на Mini App, виджет и закрытый режим «только Telegram».
fetch('/api/config')
  .then((r) => r.json() as Promise<{ telegramAppUrl: string | null; chatWidget: boolean; telegramOnly?: boolean }>)
  .then(({ telegramAppUrl, chatWidget, telegramOnly }) => {
    const telegramRequired = Boolean(telegramOnly && !tg);
    setState({ telegramAppUrl, chatWidget, ...(telegramRequired ? { telegramRequired: true } : {}) });
    if (telegramRequired) socket.disconnect();
  })
  .catch(() => {});
socket.on('disconnect', () => setState({ connected: false }));

let sessionToken: string | null = null;

/** Профиль для главного экрана. Ошибку не показываем: без статистики играть можно. */
export function loadProfile(): void {
  if (!sessionToken) return;
  fetch('/api/me', { headers: { authorization: `Bearer ${sessionToken}` } })
    .then((r) => (r.ok ? (r.json() as Promise<MyProfile>) : null))
    .then((profile) => profile && setState({ profile }))
    .catch(() => {});
}

/**
 * Запрос к HTTP API от имени игрока (тот же токен, что и у сокета). Ошибку сервера
 * показываем внизу экрана и пробрасываем дальше, как в call().
 */
export async function http<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      authorization: `Bearer ${sessionToken ?? ''}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = (await response.json().catch(() => null)) as (T & { error?: string; message?: string }) | null;
  if (!response.ok) {
    // Нет JSON с кодом — сервер упал или не дошёл запрос: показываем общий текст INTERNAL.
    const code = data?.error ?? 'INTERNAL';
    const message = errorText(code, data?.message ?? 'Сервер не ответил, попробуйте ещё раз');
    setState({ notice: message });
    throw Object.assign(new Error(message), { code });
  }
  return data as T;
}

socket.on('session', ({ token, playerId, inRoom }) => {
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // приватный режим: сессия проживёт до закрытия вкладки
  }
  sessionToken = token;
  // После рестарта сервера комнат в памяти нет: сбрасываем устаревший стол, чтобы не застрять на нём.
  setState(inRoom === false ? { playerId, room: null, lastMatch: null, crownAnchorHistory: [] } : { playerId });
  loadProfile();
});

socket.on('room:state', (room) => {
  const prev = getState();
  // Новая партия — убираем итог прошлой.
  const lastMatch = room.status === 'playing' ? null : prev.lastMatch;
  const crownAnchorHistory = nextCrownAnchorHistory(prev.room, room, prev.crownAnchorHistory);
  setState({ room, lastMatch, crownAnchorHistory });
});

socket.on('room:kicked', ({ reason }) =>
  setState({
    room: null,
    crownAnchorHistory: [],
    notice: reason === 'timeout' ? t().app.kickedTimeout : t().app.kicked,
  }),
);
socket.on('match:recorded', (lastMatch) => {
  setState({ lastMatch });
  // Партия записана — обновляем счётчики игр, побед и монет.
  loadProfile();
});

/** Запрос с ответом. Ошибку сервера показываем внизу экрана и пробрасываем дальше. */
async function call<T>(event: keyof ClientToServerEvents, ...args: unknown[]): Promise<T> {
  // Типы событий проверяются в api ниже; здесь только общий механизм ack.
  const emit = socket.emitWithAck.bind(socket) as unknown as (
    event: string,
    ...args: unknown[]
  ) => Promise<AckResult<T>>;
  const result = await emit(event, ...args);
  if (!result.ok) {
    // Сервер считает, что мы не в комнате — возвращаем на главную вместо мёртвого стола.
    setState({
      notice: errorText(result.error.code, result.error.message),
      ...(result.error.code === 'NOT_IN_ROOM' ? { room: null, lastMatch: null, crownAnchorHistory: [] } : {}),
    });
    throw Object.assign(new Error(result.error.message), { code: result.error.code });
  }
  setState({ notice: null });
  return result.data;
}

/** Все действия игрока. Компоненты вызывают только их и не знают о названиях событий. */
export const api = {
  createRoom: (input: CreateRoomInput) => call<RoomView>('room:create', input),
  joinRoom: (input: JoinRoomInput) => call<RoomView>('room:join', input),
  leaveRoom: async () => {
    await call<null>('room:leave');
    setState({ room: null, lastMatch: null, crownAnchorHistory: [] });
  },
  updateSettings: (input: UpdateSettingsInput) => call<RoomView>('room:settings', input),
  kick: (playerId: string) => call<RoomView>('room:kick', { playerId }),
  watchRooms: () => call<RoomSummary[]>('rooms:watch'),
  unwatchRooms: () => call<null>('rooms:unwatch'),
  startGame: () => call<RoomView>('game:start'),
  ready: () => call<RoomView>('room:ready'),
  roll: () => call<RoomView>('game:move', { type: 'roll' }),
  move: (move: MoveInput) => call<RoomView>('game:move', move),
};
