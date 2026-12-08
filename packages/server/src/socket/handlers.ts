import {
  GameRuleError,
  colorSchema,
  createRoomSchema,
  crownAnchorMoveSchema,
  joinRoomSchema,
  kickSchema,
  totalCrownAnchorBet,
  updateSettingsSchema,
  type Ack,
  type ClientToServerEvents,
  type Rng,
  type ServerToClientEvents,
  type SocketData,
} from '@gamedeck/shared';
import type { FastifyBaseLogger } from 'fastify';
import type { Server } from 'socket.io';
import { ZodError } from 'zod';
import { AppError } from '../errors.js';
import type { Room } from '../rooms/room.js';
import type { RoomManager } from '../rooms/room-manager.js';
import type { PlayerService } from '../players/player-service.js';
import type { SkinService } from '../skins/skin-service.js';
import type { StatsService } from '../stats/stats-service.js';
import { InitDataError, verifyInitData } from '../telegram/init-data.js';
import type { WidgetMessage, WidgetService } from '../widget/widget-service.js';

export type GameServer = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

export interface HandlerDeps {
  io: GameServer;
  rooms: RoomManager;
  players: PlayerService;
  skins: SkinService;
  stats: StatsService;
  rng: Rng;
  disconnectGraceMs: number;
  telegram?: { botToken: string; maxAgeSec: number };
  /** Закрытый режим (TELEGRAM_ONLY=1): без подписанной initData подключение отклоняется. */
  telegramOnly?: boolean;
  /** Рефералка: приглашение в комнату засчитывается так же, как реферальная ссылка на бота. */
  referrals: Pick<WidgetService, 'setReferrerId' | 'claimReferral'>;
  /** Пригласивший получил награду за друга: бот обновит его виджет. */
  onReferrerRewarded?: (referrer: WidgetMessage) => void;
  log: FastifyBaseLogger;
}

/** Канал Socket.IO со всеми вкладками одного игрока. */
const playerChannel = (playerId: string) => `player:${playerId}`;
/** Канал Socket.IO с участниками комнаты. */
const roomChannel = (code: string) => `room:${code}`;
/** Канал тех, кто смотрит список комнат на главной. */
const LOBBY_CHANNEL = 'lobby';
/** Список комнат рассылаем не чаще, чем раз в это время: ходы в партии не должны заваливать главную. */
const LOBBY_THROTTLE_MS = 300;

/** Превратить любое исключение в ответ клиенту. Неожиданные ошибки — в лог, наружу — общий текст. */
function toErrorResult(err: unknown, log: FastifyBaseLogger) {
  if (err instanceof AppError || err instanceof GameRuleError) {
    return { ok: false as const, error: { code: err.code, message: err.message } };
  }
  if (err instanceof ZodError) {
    return { ok: false as const, error: { code: 'BAD_REQUEST', message: err.issues[0]?.message ?? 'Неверные данные' } };
  }
  log.error({ err }, 'unexpected handler error');
  return { ok: false as const, error: { code: 'INTERNAL', message: 'Что-то пошло не так' } };
}

/** Подключает обработчики событий. Возвращает функцию очистки таймеров (для остановки сервера). */
export function registerSocketHandlers(deps: HandlerDeps): () => void {
  const { io, rooms, players, skins, stats, rng, log, telegram, referrals, onReferrerRewarded } = deps;
  const leaveTimers = new Map<string, NodeJS.Timeout>();
  /** Один таймер на комнату: ближайший дедлайн (ход, бросок, подтверждение). */
  const roomTimers = new Map<string, NodeJS.Timeout>();
  let lobbyTimer: NodeJS.Timeout | null = null;

  /** Сообщить главной, что список комнат мог измениться (с задержкой, чтобы склеить серию изменений). */
  const notifyLobby = () => {
    if (lobbyTimer) return;
    lobbyTimer = setTimeout(() => {
      lobbyTimer = null;
      io.to(LOBBY_CHANNEL).emit('rooms:list', rooms.list());
    }, LOBBY_THROTTLE_MS);
  };

  /**
   * Разослать состояние комнаты. Не одним сообщением на канал комнаты, а
   * каждому игроку своё: в перудо у каждого свой набор видимых кубиков.
   */
  const broadcast = (room: Room | undefined) => {
    // Любое изменение комнаты (или её исчезновение) может поменять список на главной.
    notifyLobby();
    if (!room) return;
    schedule(room);
    for (const id of room.players.keys()) {
      io.to(playerChannel(id)).emit('room:state', room.toView(id));
    }

    // Партия только что закончилась — сохраняем её в базу.
    const result = room.takeResult();
    if (result) {
      // Игру не задерживаем ожиданием базы: итог уже у игроков, рейтинг придёт следом.
      stats
        .recordMatch(result)
        .then((record) => {
          io.to(roomChannel(room.code)).emit('match:recorded', record);
          return rewardInvites(result.players.map((p) => p.playerId));
        })
        .catch((err: unknown) => log.error({ err, room: room.code }, 'failed to record match'));
    }
  };

  /**
   * Первая партия приглашённого приносит награду ему и пригласившему, как первый бросок в виджете.
   * Вызывается после записи партии: claimReferral смотрит, сыграл ли игрок, по записанным партиям.
   */
  const rewardInvites = async (playerIds: string[]) => {
    const now = Math.floor(Date.now() / 1000);
    for (const id of playerIds) {
      const referrer = await referrals.claimReferral(id, now);
      if (referrer) onReferrerRewarded?.(referrer);
    }
  };

  /**
   * Завести таймер комнаты на её ближайший дедлайн. Сама комната времени не ждёт:
   * она только знает дедлайны, а будит её этот таймер.
   */
  const schedule = (room: Room) => {
    clearTimeout(roomTimers.get(room.code));
    roomTimers.delete(room.code);
    const deadline = room.isEmpty ? null : room.nextDeadline();
    if (deadline === null) return;
    roomTimers.set(
      room.code,
      setTimeout(
        () => {
          roomTimers.delete(room.code);
          if (rooms.get(room.code) !== room) return; // комнату уже удалили
          for (const id of rooms.expire(room, rng)) {
            io.in(playerChannel(id)).socketsLeave(roomChannel(room.code));
            io.to(playerChannel(id)).emit('room:kicked', { code: room.code, reason: 'timeout' });
          }
          broadcast(room.isEmpty ? undefined : room);
        },
        Math.max(0, deadline - Date.now()),
      ),
    );
  };

  /** Имя из формы входа сохраняем в профиль, чтобы оно было в таблице лидеров. */
  const saveName = (playerId: string, name: string) => {
    players.rename(playerId, name).catch((err: unknown) => log.error({ err }, 'failed to save name'));
  };

  /**
   * Обёртка для каждого события: найти ack, вызвать обработчик, поймать ошибку.
   * Благодаря ей обработчики ниже — это 2–3 строки чистой логики.
   */
  const handle =
    <T>(fn: (args: unknown[]) => T | Promise<T>) =>
    async (...args: unknown[]) => {
      const ack = args.at(-1);
      if (typeof ack !== 'function') return; // клиент без ack — игнорируем
      try {
        (ack as Ack<T>)({ ok: true, data: await fn(args) });
      } catch (err) {
        (ack as Ack<T>)(toErrorResult(err, log));
      }
    };

  /**
   * Кто подключился. Из Telegram клиент присылает initData: проверяем подпись
   * и входим по telegram id. Иначе — анонимная сессия по токену.
   */
  const resolve = async (auth: Record<string, unknown> | undefined) => {
    const initData = auth?.initData;
    if (typeof initData === 'string' && initData.length > 0) {
      if (telegram) {
        const launch = verifyInitData(initData, telegram);
        return players.resolveTelegram(launch.user, auth?.token);
      }
      log.warn('initData пришла, но BOT_TOKEN не задан — вход через Telegram выключен');
    }
    if (deps.telegramOnly) throw new AppError('TELEGRAM_REQUIRED', 'Игра работает только в Telegram');
    return players.resolveSession(auth?.token);
  };

  // Middleware: выполняется до 'connection'. Здесь определяем, кто подключился.
  io.use(async (socket, next) => {
    try {
      const session = await resolve(socket.handshake.auth);
      socket.data.playerId = session.playerId;
      socket.data.token = session.token;
      next();
    } catch (err) {
      if (err instanceof AppError && err.code === 'TELEGRAM_REQUIRED') {
        return next(new Error('TELEGRAM_REQUIRED'));
      }
      if (err instanceof InitDataError) {
        log.warn({ reason: err.message }, 'telegram auth failed');
        return next(new Error('TELEGRAM_AUTH_FAILED'));
      }
      log.error({ err }, 'session error');
      next(new Error('SESSION_UNAVAILABLE'));
    }
  });

  io.on('connection', (socket) => {
    const playerId = socket.data.playerId;
    void socket.join(playerChannel(playerId));

    // Переподключение: вернуть игрока в его комнату.
    clearTimeout(leaveTimers.get(playerId));
    leaveTimers.delete(playerId);
    const current = rooms.roomOf(playerId);
    socket.emit('session', { token: socket.data.token, playerId, inRoom: Boolean(current) });
    if (current) {
      void socket.join(roomChannel(current.code));
      current.setConnected(playerId, true);
      broadcast(current);
    }

    const enterRoom = (room: Room) => {
      io.in(playerChannel(playerId)).socketsJoin(roomChannel(room.code));
      broadcast(room);
      return room.toView(playerId);
    };

    const exitRoom = (code: string, targetId: string) => {
      io.in(playerChannel(targetId)).socketsLeave(roomChannel(code));
    };

    socket.on(
      'room:create',
      handle(async ([input]) => {
        const { name, color, settings } = createRoomSchema.parse(input);
        const [dice, equipped, avatarUrl] = await Promise.all([
          players.diceStyle(playerId),
          skins.equipped(playerId),
          players.avatarUrl(playerId),
        ]);
        const previous = rooms.roomOf(playerId);
        if (previous) exitRoom(previous.code, playerId);
        const room = rooms.create({ id: playerId, name, color, dice, skins: equipped, avatarUrl }, settings);
        saveName(playerId, name);
        broadcast(previous);
        return enterRoom(room);
      }),
    );

    socket.on(
      'room:join',
      handle(async ([input]) => {
        const { code, name, password, color, invite } = joinRoomSchema.parse(input);
        const [dice, equipped, avatarUrl] = await Promise.all([
          players.diceStyle(playerId),
          skins.equipped(playerId),
          players.avatarUrl(playerId),
        ]);
        const previous = rooms.roomOf(playerId);
        const room = rooms.join({ id: playerId, name, color, dice, skins: equipped, avatarUrl }, code, password);
        saveName(playerId, name);
        // Пришёл по приглашению — новичку засчитываем пригласившего: владельца реферального кода
        // из ссылки, а если код комнаты ввели руками — хоста (больше узнать его не у кого).
        // Сбой рефералки не должен мешать сесть за стол.
        if (invite) {
          await (invite === 'code' ? Promise.resolve(room.hostId) : players.playerIdByReferralCode(invite))
            .then((referrerId) => (referrerId ? referrals.setReferrerId(playerId, referrerId) : false))
            .catch((err: unknown) => log.error({ err }, 'failed to save room invite referrer'));
        }
        if (previous && previous !== room) {
          exitRoom(previous.code, playerId);
          broadcast(previous);
        }
        return enterRoom(room);
      }),
    );

    socket.on(
      'room:leave',
      handle(() => {
        const code = rooms.roomOf(playerId)?.code;
        if (code) exitRoom(code, playerId);
        broadcast(rooms.leave(playerId));
        return null;
      }),
    );

    socket.on(
      'room:settings',
      handle(([input]) => {
        const room = requireRoom(rooms, playerId);
        room.updateSettings(playerId, updateSettingsSchema.parse(input));
        broadcast(room);
        return room.toView(playerId);
      }),
    );

    socket.on(
      'room:kick',
      handle(([input]) => {
        const { playerId: targetId } = kickSchema.parse(input);
        const room = rooms.kick(playerId, targetId);
        exitRoom(room.code, targetId);
        io.to(playerChannel(targetId)).emit('room:kicked', { code: room.code, reason: 'host' });
        broadcast(room);
        return room.toView(playerId);
      }),
    );

    socket.on(
      'room:color',
      handle(([input]) => {
        const { color } = colorSchema.parse(input);
        const room = requireRoom(rooms, playerId);
        room.setColor(playerId, color);
        broadcast(room);
        return room.toView(playerId);
      }),
    );

    socket.on(
      'rooms:watch',
      handle(() => {
        void socket.join(LOBBY_CHANNEL);
        return rooms.list();
      }),
    );

    socket.on(
      'rooms:unwatch',
      handle(() => {
        void socket.leave(LOBBY_CHANNEL);
        return null;
      }),
    );

    socket.on(
      'game:start',
      handle(() => {
        const room = requireRoom(rooms, playerId);
        room.startGame(playerId, rng);
        broadcast(room);
        return room.toView(playerId);
      }),
    );

    socket.on(
      'room:ready',
      handle(() => {
        const room = requireRoom(rooms, playerId);
        room.setReady(playerId, rng);
        broadcast(room);
        return room.toView(playerId);
      }),
    );

    socket.on(
      'game:move',
      handle(async ([input]) => {
        const room = requireRoom(rooms, playerId);
        // Для ставок против банка проверяем баланс игрока до принятия хода, чтобы нельзя было поставить больше, чем есть.
        if (room.activeGameId === 'crown-anchor') {
          const parsed = crownAnchorMoveSchema.parse(input);
          const needed = totalCrownAnchorBet(parsed.bets);
          if (needed > 0 && (await players.coins(playerId)) < needed) {
            throw new AppError('INSUFFICIENT_COINS', 'Недостаточно монет');
          }
        }
        // Схему хода проверяет комната — она знает, какая игра сейчас идёт.
        room.move(playerId, input, rng);
        broadcast(room);
        return room.toView(playerId);
      }),
    );

    socket.on('disconnect', async () => {
      // У игрока может быть открыто несколько вкладок: офлайн — только когда закрылась последняя.
      const stillOnline = (await io.in(playerChannel(playerId)).fetchSockets()).length > 0;
      const room = rooms.roomOf(playerId);
      if (stillOnline || !room) return;

      room.setConnected(playerId, false);
      broadcast(room);

      // Даём время вернуться (перезагрузка, плохая связь). Не вернулся — уходит из комнаты.
      leaveTimers.set(
        playerId,
        setTimeout(() => {
          leaveTimers.delete(playerId);
          const code = rooms.roomOf(playerId)?.code;
          if (code) exitRoom(code, playerId);
          broadcast(rooms.leave(playerId));
        }, deps.disconnectGraceMs),
      );
    });
  });

  return () => {
    leaveTimers.forEach(clearTimeout);
    roomTimers.forEach(clearTimeout);
    if (lobbyTimer) clearTimeout(lobbyTimer);
  };
}

function requireRoom(rooms: RoomManager, playerId: string): Room {
  const room = rooms.roomOf(playerId);
  if (!room) throw new AppError('NOT_IN_ROOM', 'Вы не в комнате');
  return room;
}
