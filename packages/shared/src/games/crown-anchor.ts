import { z } from 'zod';
import { CROWN_ANCHOR_SYMBOLS, type CrownAnchorSymbol } from '../skins/crown-anchor-sprites.js';
import { GameRuleError, type GameModule, type Rng } from './types.js';

/**
 * «Корона и Якорь» (Crown & Anchor): классическая морская игра со ставками против банка.
 *
 * Все игроки (от 1 до 6) одновременно раскладывают виртуальные монеты на 6 символов поля
 * (Корона, Пики, Черви, Якорь, Бубны, Трефы) и подтверждают ставку. Когда все готовы,
 * банк-сервер бросает три шестигранных кубика с теми же символами.
 *
 * Выплата по каждому символу:
 * - 0 совпадений: ставка уходит банку (−ставка)
 * - 1 совпадение: 1:1 (+ставка)
 * - 2 совпадения: 2:1 (+2 × ставка)
 * - 3 совпадения: 3:1 (+3 × ставка)
 */

/** Максимум монет, которые один игрок может поставить за один раунд. */
export const MAX_CROWN_ANCHOR_BET = 10_000;

/** Стандартные номиналы фишек для удобного выбора ставки в интерфейсе. */
export const CROWN_ANCHOR_CHIPS = [1, 5, 10, 25, 50, 100] as const;

export type CrownAnchorBets = Partial<Record<CrownAnchorSymbol, number>>;

export interface CrownAnchorPlayerResult {
  /** Сколько монет игрок поставил на все символы в этом раунде. */
  staked: number;
  /** Чистый итог по раунду: > 0 — прибыль от банка, < 0 — проигрыш банку, 0 — при своих. */
  net: number;
}

export interface CrownAnchorState {
  phase: 'betting' | 'finished';
  /** Кто сейчас участвует в раунде (ушедшие до подтверждения убираются). */
  players: string[];
  /** Подтверждённые ставки игроков по символам. */
  bets: Record<string, CrownAnchorBets>;
  /** Игроки, уже подтвердившие ставку. */
  locked: string[];
  /** Три выпавших символа банка; null, пока идут ставки. */
  dice: [CrownAnchorSymbol, CrownAnchorSymbol, CrownAnchorSymbol] | null;
  /** Итоги раунда по каждому игроку; заполнено после броска. */
  results: Record<string, CrownAnchorPlayerResult>;
  /** Игрок с единственным лучшим положительным выигрышем, или null (победил банк / ничья). */
  winnerId: string | null;
}

const betAmountSchema = z.number().int().min(1).max(MAX_CROWN_ANCHOR_BET);

export const crownAnchorBetsSchema = z
  .object({
    crown: betAmountSchema.optional(),
    spade: betAmountSchema.optional(),
    heart: betAmountSchema.optional(),
    anchor: betAmountSchema.optional(),
    diamond: betAmountSchema.optional(),
    club: betAmountSchema.optional(),
  })
  .strict();

export const crownAnchorMoveSchema = z.object({
  type: z.literal('bet'),
  bets: crownAnchorBetsSchema,
});

export type CrownAnchorMove = z.infer<typeof crownAnchorMoveSchema>;

/** Сумма всех ставок игрока на 6 символов. */
export function totalCrownAnchorBet(bets: CrownAnchorBets): number {
  let sum = 0;
  for (const symbol of CROWN_ANCHOR_SYMBOLS) {
    const amount = bets[symbol];
    if (typeof amount === 'number' && amount > 0) sum += amount;
  }
  return sum;
}

/** Очистить объект ставок от пустых/нулевых полей. */
function normalizeBets(bets: CrownAnchorBets): CrownAnchorBets {
  const clean: CrownAnchorBets = {};
  for (const symbol of CROWN_ANCHOR_SYMBOLS) {
    const amount = bets[symbol];
    if (typeof amount === 'number' && amount > 0) clean[symbol] = amount;
  }
  return clean;
}

/** Посчитать итог одного игрока против трёх выпавших символов. */
export function settleCrownAnchorBet(
  bets: CrownAnchorBets,
  dice: readonly [CrownAnchorSymbol, CrownAnchorSymbol, CrownAnchorSymbol],
): CrownAnchorPlayerResult {
  let staked = 0;
  let net = 0;
  for (const symbol of CROWN_ANCHOR_SYMBOLS) {
    const amount = bets[symbol] ?? 0;
    if (amount <= 0) continue;
    staked += amount;
    let matches = 0;
    for (const die of dice) if (die === symbol) matches++;
    net += matches === 0 ? -amount : matches * amount;
  }
  return { staked, net };
}

function rollSymbol(rng: Rng): CrownAnchorSymbol {
  return CROWN_ANCHOR_SYMBOLS[Math.min(5, Math.floor(rng() * CROWN_ANCHOR_SYMBOLS.length))]!;
}

/** Бросить 3 кубика банка и рассчитать все ставки. */
function resolveRound(state: CrownAnchorState, rng: Rng): CrownAnchorState {
  const dice: [CrownAnchorSymbol, CrownAnchorSymbol, CrownAnchorSymbol] = [
    rollSymbol(rng),
    rollSymbol(rng),
    rollSymbol(rng),
  ];

  const participantIds = new Set([...state.players, ...Object.keys(state.bets)]);
  const results: Record<string, CrownAnchorPlayerResult> = {};
  for (const id of participantIds) {
    results[id] = settleCrownAnchorBet(state.bets[id] ?? {}, dice);
  }

  // Победитель раунда — единственный игрок с максимальной положительной прибылью.
  // Если все в минусе или при нуле — победил банк (winnerId = null).
  let bestNet = 0;
  let leaders: string[] = [];
  for (const [id, res] of Object.entries(results)) {
    if (res.net > bestNet) {
      bestNet = res.net;
      leaders = [id];
    } else if (res.net > 0 && res.net === bestNet) {
      leaders.push(id);
    }
  }
  const winnerId = leaders.length === 1 ? leaders[0]! : null;

  return {
    ...state,
    phase: 'finished',
    dice,
    results,
    winnerId,
  };
}

export const crownAnchor: GameModule<CrownAnchorState, CrownAnchorMove> = {
  id: 'crown-anchor',
  title: 'Корона и Якорь',
  minPlayers: 1,
  maxPlayers: 6,
  awaitingTimeoutMs: 30_000,
  moveSchema: crownAnchorMoveSchema,

  start(playerIds) {
    if (playerIds.length < this.minPlayers) {
      throw new GameRuleError('NOT_ENOUGH_PLAYERS', `Нужно минимум ${this.minPlayers} игрок`);
    }
    return {
      phase: 'betting',
      players: [...playerIds],
      bets: {},
      locked: [],
      dice: null,
      results: {},
      winnerId: null,
    };
  },

  currentPlayer() {
    // Все ставят одновременно без очереди — см. awaiting().
    return null;
  },

  awaiting(state) {
    if (state.phase !== 'betting') return [];
    const done = new Set(state.locked);
    return state.players.filter((id) => !done.has(id));
  },

  applyMove(state, playerId, move, rng) {
    if (state.phase !== 'betting') throw new GameRuleError('GAME_OVER', 'Раунд уже завершён');
    if (!state.players.includes(playerId)) throw new GameRuleError('NOT_IN_GAME', 'Вы не участвуете в этом раунде');
    if (state.locked.includes(playerId)) throw new GameRuleError('ALREADY_BET', 'Ставка уже сделана');
    if (move.type !== 'bet') throw new GameRuleError('BAD_MOVE', 'Неизвестный ход');

    const clean = normalizeBets(move.bets);
    if (totalCrownAnchorBet(clean) > MAX_CROWN_ANCHOR_BET) {
      throw new GameRuleError('BET_TOO_HIGH', `Максимум ${MAX_CROWN_ANCHOR_BET} монет за раунд`);
    }

    const next: CrownAnchorState = {
      ...state,
      bets: { ...state.bets, [playerId]: clean },
      locked: [...state.locked, playerId],
    };

    const done = new Set(next.locked);
    if (next.players.every((id) => done.has(id))) {
      return resolveRound(next, rng);
    }
    return next;
  },

  removePlayer(state, playerId, rng = Math.random) {
    if (state.phase !== 'betting' || !state.players.includes(playerId)) return state;
    const players = state.players.filter((id) => id !== playerId);
    const next: CrownAnchorState = { ...state, players };

    // Если все оставшиеся уже поставили (или все вышли), раунд завершается без броска,
    // только если никто вообще не успел поставить.
    if (players.length === 0) {
      if (Object.keys(next.bets).length === 0) {
        return { ...next, phase: 'finished', dice: null, results: {}, winnerId: null };
      }
      // Кто-то успел подтвердить ставку до выхода: раунд закрывается честно.
      return resolveRound(next, rng);
    }
    const done = new Set(next.locked);
    if (players.every((id) => done.has(id))) {
      return resolveRound(next, rng);
    }
    return next;
  },

  winner(state) {
    return state.winnerId;
  },

  isFinished(state) {
    return state.phase === 'finished';
  },

  bankSettlement(state) {
    return state.phase === 'finished' ? state.results : {};
  },

  standings(state) {
    const byNet = new Map<number, string[]>();
    for (const [id, res] of Object.entries(state.results)) {
      byNet.set(res.net, [...(byNet.get(res.net) ?? []), id]);
    }
    return [...byNet.entries()].sort(([a], [b]) => b - a).map(([, ids]) => ids);
  },
};
