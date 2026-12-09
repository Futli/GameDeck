import { z } from 'zod';
import { GameRuleError, rollD6, type GameModule } from './types.js';

/**
 * «Лудо» (вьетнамская версия с лошадками — Cờ Cá Ngựa / Petits Chevaux).
 *
 * Поле 15×15: 4 угловых конюшни, внешний круг из 56 клеток (по 14 на сторону,
 * против часовой стрелки), 4 цветных 6-ступенчатых лестницы и центральный финиш.
 *
 * Позиция каждой из 4 лошадок игрока:
 * - `-1` — в конюшне (старт);
 * - `0..55` — шаги по общему внешнему кругу от своей стартовой клетки;
 * - `56..61` — 6 ступеней своей домашней лестницы (недоступны для чужих сбитий);
 * - `62` — финиш в центре поля.
 *
 * Правила:
 * - Выйти из конюшни на стартовую клетку `0` можно при броске **1** или **6**.
 * - Свои лошадки не могут встать на одну клетку круга или лестницы (на финише 62 помещаются все 4).
 * - Встав на клетку круга с чужой лошадкой, вы сбиваете её обратно в конюшню (`-1`).
 * - Вход в центр (`62`) — по точному числу.
 * - Шестёрка, сбитие чужой лошадки или финиш дают дополнительный бросок (не больше 2 бонусных подряд).
 * - Побеждает тот, кто первым приведёт все 4 лошадки в центр.
 */

export const LUDO_PIECES = 4;
export const LUDO_TRACK_LENGTH = 56;
export const LUDO_STAIR_LENGTH = 6;
export const LUDO_FINISH_POS = LUDO_TRACK_LENGTH + LUDO_STAIR_LENGTH; // 62
export const LUDO_MAX_BONUS_STREAK = 2;

/** Слот на доске: 0 — розовый (низ-лево), 1 — оливковый (низ-право), 2 — синий (верх-право), 3 — янтарный (верх-лево). */
export type LudoSlot = 0 | 1 | 2 | 3;

/** Стартовые индексы каждого слота на общем 56-клеточном круге (против часовой стрелки). */
export const LUDO_SLOT_STARTS: readonly [number, number, number, number] = [0, 14, 28, 42];

export type LudoPieces = [number, number, number, number];

export type LudoEventType = 'roll' | 'no-moves' | 'enter' | 'move' | 'capture' | 'finish';

export interface LudoEvent {
  /** Сквозной счётчик событий: клиент по нему отличает новый бросок или ход. */
  seq: number;
  type: LudoEventType;
  playerId: string;
  die: number;
  piece?: number;
  from?: number;
  to?: number;
  captured?: { playerId: string; piece: number };
  extraTurn?: boolean;
}

export interface LudoState {
  /** Все игроки партии в порядке мест за столом. */
  order: string[];
  /** Игроки, которые ещё в партии (в порядке хода). */
  active: string[];
  /** Какой угол доски закреплён за игроком (вдвоём — напротив: 0 и 2). */
  slots: Record<string, LudoSlot>;
  /** Позиции 4 лошадок каждого игрока (`-1`..`62`). */
  pieces: Record<string, LudoPieces>;
  /** Чей сейчас ход, или null, если партия окончена. */
  turnId: string | null;
  /** Фаза хода: нужно бросить кубик или выбрать лошадку. */
  phase: 'roll' | 'move';
  /** Кубик текущего хода, который нужно разыграть в фазе `move`. */
  die: number | null;
  /** Последний выпавший кубик (остаётся на экране и после автопропуска хода). */
  lastDie: number | null;
  /** Индексы лошадок (`0..3`), которыми можно сходить в фазе `move`. */
  legalPieces: number[];
  /** Сколько бонусных бросков подряд уже сделано в этот ход. */
  bonusStreak: number;
  /** Последнее событие на доске для подписей и анимации. */
  lastEvent: LudoEvent | null;
  winnerId: string | null;
}

export const ludoMoveSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('roll') }),
  z.object({
    type: z.literal('move'),
    piece: z
      .number()
      .int()
      .min(0)
      .max(LUDO_PIECES - 1),
  }),
]);

export type LudoMove = z.infer<typeof ludoMoveSchema>;

/** Глобальный индекс клетки на внешнем круге (`0..55`), или null, если лошадка в конюшне, на лестнице или на финише. */
export function ludoTrackIndex(slot: LudoSlot, pos: number): number | null {
  if (pos < 0 || pos >= LUDO_TRACK_LENGTH) return null;
  return (LUDO_SLOT_STARTS[slot] + pos) % LUDO_TRACK_LENGTH;
}

/** Какие лошадки игрока могут сходить на выпавшее значение кубика. */
export function ludoLegalPieces(pieces: readonly number[], die: number): number[] {
  const legal: number[] = [];
  for (let i = 0; i < pieces.length; i++) {
    const pos = pieces[i]!;
    if (pos === LUDO_FINISH_POS) continue;
    if (pos === -1) {
      if ((die === 1 || die === 6) && !pieces.some((p, j) => j !== i && p === 0)) {
        legal.push(i);
      }
      continue;
    }
    const target = pos + die;
    if (target > LUDO_FINISH_POS) continue;
    if (target < LUDO_FINISH_POS && pieces.some((p, j) => j !== i && p === target)) continue;
    legal.push(i);
  }
  return legal;
}

/** Рассадка по углам доски: вдвоём — по диагонали, чтобы дистанция была равной. */
function assignSlots(playerIds: readonly string[]): Record<string, LudoSlot> {
  const layout: readonly LudoSlot[] = playerIds.length === 2 ? [0, 2] : [0, 1, 2, 3];
  const slots: Record<string, LudoSlot> = {};
  playerIds.forEach((id, i) => {
    slots[id] = layout[i]!;
  });
  return slots;
}

function nextActivePlayer(active: readonly string[], currentId: string): string | null {
  if (active.length === 0) return null;
  const idx = active.indexOf(currentId);
  return active[(idx + 1) % active.length]!;
}

/** Очки прогресса для распределения мест: финишировавшие лошадки важнее суммарного пути. */
function progressScore(pieces: readonly number[]): [number, number] {
  let finished = 0;
  let steps = 0;
  for (const pos of pieces) {
    if (pos === LUDO_FINISH_POS) finished++;
    steps += pos < 0 ? 0 : pos + 1;
  }
  return [finished, steps];
}

export const ludo: GameModule<LudoState, LudoMove> = {
  id: 'ludo',
  title: 'Лудо',
  minPlayers: 2,
  maxPlayers: 4,
  moveSchema: ludoMoveSchema,

  start(playerIds) {
    if (playerIds.length < 2) throw new GameRuleError('NOT_ENOUGH_PLAYERS', 'Нужно минимум 2 игрока');
    if (playerIds.length > 4) throw new GameRuleError('TOO_MANY_PLAYERS', 'В «Лудо» играют максимум вчетвером');
    const order = [...playerIds];
    const pieces: Record<string, LudoPieces> = {};
    for (const id of order) pieces[id] = [-1, -1, -1, -1];
    return {
      order,
      active: [...order],
      slots: assignSlots(order),
      pieces,
      turnId: order[0]!,
      phase: 'roll',
      die: null,
      lastDie: null,
      legalPieces: [],
      bonusStreak: 0,
      lastEvent: null,
      winnerId: null,
    };
  },

  currentPlayer(state) {
    return state.winnerId === null ? state.turnId : null;
  },

  timeoutMove(state, playerId) {
    if (state.winnerId !== null || state.turnId !== playerId) return null;
    if (state.phase === 'roll') return { type: 'roll' };
    const piece = state.legalPieces[0];
    return piece === undefined ? null : { type: 'move', piece };
  },

  applyMove(state, playerId, move, rng) {
    if (state.winnerId !== null) throw new GameRuleError('GAME_OVER', 'Игра уже окончена');
    if (state.turnId !== playerId) throw new GameRuleError('NOT_YOUR_TURN', 'Сейчас не ваш ход');

    const seq = (state.lastEvent?.seq ?? 0) + 1;

    if (move.type === 'roll') {
      if (state.phase !== 'roll') throw new GameRuleError('BAD_MOVE', 'Сначала выберите лошадку для хода');
      const die = rollD6(rng);
      const myPieces = state.pieces[playerId]!;
      const legalPieces = ludoLegalPieces(myPieces, die);

      if (legalPieces.length === 0) {
        return {
          ...state,
          turnId: nextActivePlayer(state.active, playerId),
          phase: 'roll',
          die: null,
          lastDie: die,
          legalPieces: [],
          bonusStreak: 0,
          lastEvent: { seq, type: 'no-moves', playerId, die },
        };
      }

      return {
        ...state,
        phase: 'move',
        die,
        lastDie: die,
        legalPieces,
        lastEvent: { seq, type: 'roll', playerId, die },
      };
    }

    // move.type === 'move'
    if (state.phase !== 'move' || state.die === null) {
      throw new GameRuleError('BAD_MOVE', 'Сначала бросьте кубик');
    }
    if (!state.legalPieces.includes(move.piece)) {
      throw new GameRuleError('BAD_MOVE', 'Этой лошадкой сейчас нельзя сходить');
    }

    const die = state.die;
    const pieces: Record<string, LudoPieces> = {};
    for (const [id, list] of Object.entries(state.pieces)) {
      pieces[id] = [list[0], list[1], list[2], list[3]];
    }

    const myPieces = pieces[playerId]!;
    const from = myPieces[move.piece]!;
    const to = from === -1 ? 0 : from + die;
    myPieces[move.piece] = to;

    // Проверяем сбитие чужой лошадки на внешнем круге.
    let captured: { playerId: string; piece: number } | undefined;
    const mySlot = state.slots[playerId]!;
    const targetTrack = ludoTrackIndex(mySlot, to);
    if (targetTrack !== null) {
      for (const otherId of state.active) {
        if (otherId === playerId) continue;
        const otherSlot = state.slots[otherId]!;
        const otherPieces = pieces[otherId]!;
        for (let i = 0; i < LUDO_PIECES; i++) {
          if (ludoTrackIndex(otherSlot, otherPieces[i]!) === targetTrack) {
            otherPieces[i] = -1;
            captured = { playerId: otherId, piece: i };
            break;
          }
        }
        if (captured) break;
      }
    }

    const finishedNow = to === LUDO_FINISH_POS;
    const won = myPieces.every((pos) => pos === LUDO_FINISH_POS);
    const earnedBonus = !won && (die === 6 || captured !== undefined || finishedNow);
    const extraTurn = earnedBonus && state.bonusStreak < LUDO_MAX_BONUS_STREAK;

    const eventType: LudoEventType = captured ? 'capture' : finishedNow ? 'finish' : from === -1 ? 'enter' : 'move';

    const lastEvent: LudoEvent = {
      seq,
      type: eventType,
      playerId,
      die,
      piece: move.piece,
      from,
      to,
      ...(captured ? { captured } : {}),
      ...(extraTurn ? { extraTurn: true } : {}),
    };

    if (won) {
      return {
        ...state,
        pieces,
        turnId: null,
        phase: 'roll',
        die: null,
        legalPieces: [],
        bonusStreak: 0,
        lastEvent,
        winnerId: playerId,
      };
    }

    return {
      ...state,
      pieces,
      turnId: extraTurn ? playerId : nextActivePlayer(state.active, playerId),
      phase: 'roll',
      die: null,
      legalPieces: [],
      bonusStreak: extraTurn ? state.bonusStreak + 1 : 0,
      lastEvent,
    };
  },

  removePlayer(state, playerId) {
    if (state.winnerId !== null || !state.active.includes(playerId)) return state;
    const oldIdx = state.active.indexOf(playerId);
    const active = state.active.filter((id) => id !== playerId);

    if (active.length <= 1) {
      return {
        ...state,
        active,
        turnId: null,
        phase: 'roll',
        die: null,
        legalPieces: [],
        bonusStreak: 0,
        winnerId: active[0] ?? null,
      };
    }

    const wasTurn = state.turnId === playerId;
    return {
      ...state,
      active,
      turnId: wasTurn ? active[oldIdx % active.length]! : state.turnId,
      phase: wasTurn ? 'roll' : state.phase,
      die: wasTurn ? null : state.die,
      legalPieces: wasTurn ? [] : state.legalPieces,
      bonusStreak: wasTurn ? 0 : state.bonusStreak,
    };
  },

  winner(state) {
    return state.winnerId;
  },

  standings(state) {
    const groups: string[][] = [];
    const scored = state.active
      .filter((id) => id !== state.winnerId)
      .map((id) => {
        const [finished, steps] = progressScore(state.pieces[id]!);
        return { id, finished, steps };
      })
      .sort((a, b) => b.finished - a.finished || b.steps - a.steps);

    if (state.winnerId) groups.push([state.winnerId]);
    for (const entry of scored) {
      const prev = groups.at(-1);
      if (prev && prev[0] !== state.winnerId) {
        const [pf, ps] = progressScore(state.pieces[prev[0]!]!);
        if (pf === entry.finished && ps === entry.steps) {
          prev.push(entry.id);
          continue;
        }
      }
      groups.push([entry.id]);
    }
    return groups;
  },
};
