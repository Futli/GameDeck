import { createHash, randomBytes } from 'node:crypto';
import { parseDiceStyle, type DiceStyle, type MyProfile, type SessionInfo } from '@gamedeck/shared';
import { and, desc, eq, gt, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import {
  coinTransactions,
  items,
  matchPlayers,
  matches,
  playerEquipment,
  playerGameStats,
  playerItems,
  players,
  sessions,
} from '../db/schema.js';
import { changeCoins } from '../db/wallet.js';
import { displayNameOf, type TelegramUser } from '../telegram/init-data.js';

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const newToken = () => randomBytes(24).toString('base64url');

/** Имя новичка по умолчанию (default колонки display_name). */
const DEFAULT_NAME = 'Игрок';

/** С чем создаётся игрок. Анонимный — со значениями по умолчанию. */
interface NewPlayer {
  telegramId?: number;
  displayName?: string;
  telegramName?: string;
  avatarUrl?: string | null;
}

/**
 * Игроки и их сессии. Сессия — секретный токен у клиента; в базе лежит только хэш.
 * Два способа войти: анонимно по токену (браузер) и через Telegram (проверенная initData).
 */
export class PlayerService {
  constructor(
    private readonly db: Db,
    private readonly startingCoins = 0,
  ) {}

  /** Найти игрока по токену или зарегистрировать нового. */
  async resolveSession(token: unknown): Promise<SessionInfo> {
    const playerId = await this.findPlayerId(token);
    if (playerId) {
      await this.db.update(players).set({ lastSeenAt: new Date() }).where(eq(players.id, playerId));
      return { token: token as string, playerId };
    }
    return this.register();
  }

  /** Только поиск, без регистрации. Нужен HTTP-запросам с заголовком Authorization. */
  async findPlayerId(token: unknown): Promise<string | null> {
    if (typeof token !== 'string' || token.length === 0) return null;
    const [found] = await this.db
      .select({ playerId: sessions.playerId })
      .from(sessions)
      .where(eq(sessions.tokenHash, hashToken(token)));
    return found?.playerId ?? null;
  }

  /** Поиск сессии только среди игроков, вошедших через Telegram (для режима TELEGRAM_ONLY). */
  async findTelegramPlayerId(token: unknown): Promise<string | null> {
    if (typeof token !== 'string' || token.length === 0) return null;
    const [found] = await this.db
      .select({ playerId: sessions.playerId })
      .from(sessions)
      .innerJoin(players, eq(players.id, sessions.playerId))
      .where(and(eq(sessions.tokenHash, hashToken(token)), isNotNull(players.telegramId)));
    return found?.playerId ?? null;
  }

  /**
   * Вход из Telegram. initData уже проверена, поэтому telegram id — надёжный ключ игрока:
   * тот же человек с другого телефона попадёт в тот же профиль.
   *
   * - Игрок с этим telegram id есть — обновляем аватар и, если игрок не менял ник, имя; выдаём сессию.
   * - Нет, но у клиента токен анонимного игрока — привязываем Telegram к нему,
   *   чтобы не потерять монеты, рейтинг и имя, набранные до входа через Telegram.
   * - Иначе — новый игрок с ником из Telegram.
   */
  async resolveTelegram(user: TelegramUser, token: unknown): Promise<SessionInfo> {
    const telegramName = displayNameOf(user);
    const profile = {
      // Ник обновляем, только пока он совпадает с прошлым именем из Telegram (или ещё «Игрок»):
      // ник, который игрок сменил сам, не трогаем. Telegram-игроки, вошедшие до появления
      // telegram_name (оно пустое), ник сменить не могли — у них он тоже из Telegram.
      displayName: sql`case when ${players.displayName} = ${DEFAULT_NAME}
        or ${players.displayName} = ${players.telegramName}
        or (${players.telegramId} is not null and ${players.telegramName} is null)
        then ${telegramName} else ${players.displayName} end`,
      telegramName,
      avatarUrl: user.photo_url ?? null,
      lastSeenAt: new Date(),
    };
    const tokenOwner = await this.findPlayerId(token);

    const [known] = await this.db.select({ id: players.id }).from(players).where(eq(players.telegramId, user.id));
    if (known) {
      await this.db.update(players).set(profile).where(eq(players.id, known.id));
      if (tokenOwner === known.id) return { token: token as string, playerId: known.id };
      return { token: await this.createSession(known.id), playerId: known.id };
    }

    if (tokenOwner) {
      // isNull в условии: если игрока уже привязали к другому Telegram, токен не переиспользуем.
      const [linked] = await this.db
        .update(players)
        .set({ ...profile, telegramId: user.id })
        .where(and(eq(players.id, tokenOwner), isNull(players.telegramId)))
        .returning({ id: players.id });
      if (linked) return { token: token as string, playerId: linked.id };
    }

    return this.register({
      telegramId: user.id,
      displayName: telegramName,
      telegramName,
      avatarUrl: profile.avatarUrl,
    });
  }

  /**
   * Игрок по сообщению боту. Кто пишет, сообщает сам Telegram, поэтому id надёжен так же,
   * как в проверенной initData. Сессия здесь не нужна: бот отвечает в чат, а не в браузер.
   * Имя существующего игрока не трогаем: он мог поменять его в игре.
   */
  async ensureTelegramPlayer(user: TelegramUser): Promise<string> {
    const [known] = await this.db.select({ id: players.id }).from(players).where(eq(players.telegramId, user.id));
    if (known) return known.id;
    const telegramName = displayNameOf(user);
    const { playerId } = await this.register({ telegramId: user.id, displayName: telegramName, telegramName });
    return playerId;
  }

  private async createSession(playerId: string): Promise<string> {
    const token = newToken();
    await this.db.insert(sessions).values({ tokenHash: hashToken(token), playerId });
    return token;
  }

  /** Новый игрок: строка в players, сессия, стартовые монеты и бесплатные предметы. */
  async register(info: NewPlayer = {}): Promise<SessionInfo> {
    const token = newToken();
    const playerId = await this.db.transaction(async (tx) => {
      const [player] = await tx.insert(players).values(info).returning({ id: players.id });
      const id = player!.id;
      await tx.insert(sessions).values({ tokenHash: hashToken(token), playerId: id });

      const defaults = await tx.select().from(items).where(eq(items.isDefault, true));
      if (defaults.length > 0) {
        await tx.insert(playerItems).values(defaults.map((i) => ({ playerId: id, itemId: i.id, source: 'default' })));
        await tx
          .insert(playerEquipment)
          .values(defaults.map((i) => ({ playerId: id, slot: i.kind, itemId: i.id })))
          .onConflictDoNothing();
      }
      if (this.startingCoins > 0) await changeCoins(tx, id, this.startingCoins, 'bonus', 'welcome');
      return id;
    });
    return { token, playerId };
  }

  async rename(playerId: string, displayName: string): Promise<void> {
    await this.db.update(players).set({ displayName }).where(eq(players.id, playerId));
  }

  /** Публичный профиль: имя, рейтинг и статистика по играм, последние партии, надетые предметы. */
  async profile(playerId: string) {
    const [player] = await this.db
      .select({
        id: players.id,
        displayName: players.displayName,
        avatarUrl: players.avatarUrl,
        createdAt: players.createdAt,
      })
      .from(players)
      .where(eq(players.id, playerId));
    if (!player) return null;

    const [stats, recent, equipment] = await Promise.all([
      this.db
        .select({
          gameId: playerGameStats.gameId,
          rating: playerGameStats.rating,
          peakRating: playerGameStats.peakRating,
          gamesPlayed: playerGameStats.gamesPlayed,
          wins: playerGameStats.wins,
        })
        .from(playerGameStats)
        .where(eq(playerGameStats.playerId, playerId)),
      this.db
        .select({
          matchId: matches.id,
          gameId: matches.gameId,
          finishedAt: matches.finishedAt,
          place: matchPlayers.place,
          ratingBefore: matchPlayers.ratingBefore,
          ratingAfter: matchPlayers.ratingAfter,
        })
        .from(matchPlayers)
        .innerJoin(matches, eq(matches.id, matchPlayers.matchId))
        .where(eq(matchPlayers.playerId, playerId))
        .orderBy(desc(matches.finishedAt))
        .limit(10),
      this.equipment(playerId),
    ]);
    return { ...player, stats, recentMatches: recent, equipment };
  }

  /**
   * Профиль для главного экрана: имя, баланс, итоги по всем играм и текущий рейтинг в каждой.
   * Монеты считаем по журналу: match_win — выигрыш, match_stake — проигрыш.
   */
  async me(playerId: string): Promise<MyProfile | null> {
    const [player] = await this.db
      .select({
        id: players.id,
        displayName: players.displayName,
        avatarUrl: players.avatarUrl,
        coins: players.coins,
        referralCode: players.referralCode,
      })
      .from(players)
      .where(eq(players.id, playerId));
    if (!player) return null;

    const [ratings, [money]] = await Promise.all([
      this.db
        .select({
          gameId: playerGameStats.gameId,
          rating: playerGameStats.rating,
          peakRating: playerGameStats.peakRating,
          gamesPlayed: playerGameStats.gamesPlayed,
          wins: playerGameStats.wins,
        })
        .from(playerGameStats)
        .where(and(eq(playerGameStats.playerId, playerId), gt(playerGameStats.gamesPlayed, 0)))
        .orderBy(desc(playerGameStats.gamesPlayed), desc(playerGameStats.rating)),
      this.db
        .select({
          coinsWon: sql<number>`coalesce(sum(${coinTransactions.amount}) filter (where ${coinTransactions.reason} = 'match_win'), 0)::int`,
          coinsLost: sql<number>`coalesce(sum(-${coinTransactions.amount}) filter (where ${coinTransactions.reason} = 'match_stake'), 0)::int`,
        })
        .from(coinTransactions)
        .where(
          and(eq(coinTransactions.playerId, playerId), inArray(coinTransactions.reason, ['match_win', 'match_stake'])),
        ),
    ]);
    return {
      ...player,
      gamesPlayed: ratings.reduce((sum, r) => sum + r.gamesPlayed, 0),
      wins: ratings.reduce((sum, r) => sum + r.wins, 0),
      ...money!,
      ratings: ratings.map(({ gameId, rating, peakRating, gamesPlayed }) => ({
        gameId,
        rating,
        peakRating,
        gamesPlayed,
      })),
    };
  }

  /** Реферальный код игрока для ссылок-приглашений. */
  async referralCode(playerId: string): Promise<string> {
    const [row] = await this.db.select({ code: players.referralCode }).from(players).where(eq(players.id, playerId));
    if (!row) throw new Error(`player ${playerId} not found`);
    return row.code;
  }

  /** Кто владеет реферальным кодом; null — такого кода нет. */
  async playerIdByReferralCode(code: string): Promise<string | null> {
    const [row] = await this.db.select({ id: players.id }).from(players).where(eq(players.referralCode, code));
    return row?.id ?? null;
  }

  /** Текущий баланс виртуальных монет игрока. */
  async coins(playerId: string): Promise<number> {
    const [row] = await this.db.select({ coins: players.coins }).from(players).where(eq(players.id, playerId));
    return row?.coins ?? 0;
  }

  /** Аватар из Telegram, если игрок входил через Mini App. */
  async avatarUrl(playerId: string): Promise<string | null> {
    const [row] = await this.db.select({ avatarUrl: players.avatarUrl }).from(players).where(eq(players.id, playerId));
    return row?.avatarUrl ?? null;
  }

  /** Стиль надетого скина кубиков (цвет грани и точек) — его видят все за столом. */
  async diceStyle(playerId: string): Promise<DiceStyle> {
    const [row] = await this.db
      .select({ asset: items.asset })
      .from(playerEquipment)
      .innerJoin(items, eq(items.id, playerEquipment.itemId))
      .where(and(eq(playerEquipment.playerId, playerId), eq(playerEquipment.slot, 'dice')));
    return parseDiceStyle(row?.asset);
  }

  /** Надетые предметы: { mat: 'mat-neon', dice: 'dice-classic', ... }. */
  async equipment(playerId: string): Promise<Record<string, string>> {
    const rows = await this.db
      .select({ slot: playerEquipment.slot, itemId: playerEquipment.itemId })
      .from(playerEquipment)
      .where(eq(playerEquipment.playerId, playerId));
    return Object.fromEntries(rows.map((r) => [r.slot, r.itemId]));
  }
}
