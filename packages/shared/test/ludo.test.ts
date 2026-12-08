import { describe, expect, it } from 'vitest';
import {
  LUDO_FINISH_POS,
  LUDO_MAX_BONUS_STREAK,
  ludo,
  ludoLegalPieces,
  ludoTrackIndex,
  type LudoState,
  type Rng,
} from '../src/index.js';

/** Генератор, выдающий кубики из списка по очереди. */
const rolls = (...faces: number[]): Rng => {
  let i = 0;
  return () => ((faces[i++] ?? 1) - 0.5) / 6;
};

describe('ludo', () => {
  it('старт: 2 игрока напротив (слоты 0 и 2), 4 лошадки в конюшне', () => {
    const state = ludo.start(['a', 'b'], rolls());
    expect(state.slots).toEqual({ a: 0, b: 2 });
    expect(state.pieces).toEqual({ a: [-1, -1, -1, -1], b: [-1, -1, -1, -1] });
    expect(state.turnId).toBe('a');
    expect(state.phase).toBe('roll');
    expect(ludo.winner(state)).toBeNull();
  });

  it('бросок без доступных ходов (2–5 при всех в конюшне) передаёт ход дальше', () => {
    let s = ludo.start(['a', 'b'], rolls());
    s = ludo.applyMove(s, 'a', { type: 'roll' }, rolls(4));
    expect(s.turnId).toBe('b');
    expect(s.phase).toBe('roll');
    expect(s.lastDie).toBe(4);
    expect(s.lastEvent).toMatchObject({ type: 'no-moves', playerId: 'a', die: 4 });
  });

  it('единица и шестёрка выводят лошадку из конюшни, шестёрка даёт доп. ход', () => {
    let s = ludo.start(['a', 'b'], rolls());
    // 1 выводит на старт (0), ход переходит к Бобу.
    s = ludo.applyMove(s, 'a', { type: 'roll' }, rolls(1));
    expect(s.phase).toBe('move');
    expect(s.legalPieces).toEqual([0, 1, 2, 3]);
    s = ludo.applyMove(s, 'a', { type: 'move', piece: 0 }, rolls());
    expect(s.pieces.a).toEqual([0, -1, -1, -1]);
    expect(s.turnId).toBe('b');
    expect(s.lastEvent).toMatchObject({ type: 'enter', playerId: 'a', piece: 0, from: -1, to: 0 });

    // Боб бросает 6 -> выходит и получает дополнительный бросок.
    s = ludo.applyMove(s, 'b', { type: 'roll' }, rolls(6));
    s = ludo.applyMove(s, 'b', { type: 'move', piece: 0 }, rolls());
    expect(s.pieces.b).toEqual([0, -1, -1, -1]);
    expect(s.turnId).toBe('b');
    expect(s.bonusStreak).toBe(1);
    expect(s.lastEvent).toMatchObject({ type: 'enter', playerId: 'b', extraTurn: true });
  });

  it('нельзя встать на свою лошадку, но можно обогнать её', () => {
    expect(ludoLegalPieces([0, -1, -1, -1], 6)).toEqual([0]); // 1..3 не могут выйти на занятую 0
    expect(ludoLegalPieces([2, 5, -1, -1], 3)).toEqual([1]); // лошадка 0 не может встать на 5
    expect(ludoLegalPieces([2, 5, -1, -1], 4)).toEqual([0, 1]); // лошадка 0 перепрыгивает 5 на 6
  });

  it('сбитие чужой лошадки отправляет её в конюшню и даёт бонусный ход', () => {
    const base = ludo.start(['a', 'b'], rolls());
    // Слот b = 2 (старт на глобальной клетке 28). Лошадка a на 25 + бросок 3 = 28 -> сбитие!
    const setup: LudoState = {
      ...base,
      pieces: { a: [25, -1, -1, -1], b: [0, -1, -1, -1] },
    };
    expect(ludoTrackIndex(0, 28)).toBe(ludoTrackIndex(2, 0));

    let s = ludo.applyMove(setup, 'a', { type: 'roll' }, rolls(3));
    s = ludo.applyMove(s, 'a', { type: 'move', piece: 0 }, rolls());
    expect(s.pieces.a[0]).toBe(28);
    expect(s.pieces.b[0]).toBe(-1);
    expect(s.turnId).toBe('a');
    expect(s.lastEvent).toMatchObject({
      type: 'capture',
      playerId: 'a',
      captured: { playerId: 'b', piece: 0 },
      extraTurn: true,
    });
  });

  it('серия бонусных бросков ограничена LUDO_MAX_BONUS_STREAK', () => {
    let s = ludo.start(['a', 'b'], rolls());
    for (let i = 0; i < LUDO_MAX_BONUS_STREAK; i++) {
      s = ludo.applyMove(s, 'a', { type: 'roll' }, rolls(6));
      s = ludo.applyMove(s, 'a', { type: 'move', piece: 0 }, rolls());
      expect(s.turnId).toBe('a');
    }
    // Третья шестёрка подряд уже передаёт ход сопернику.
    s = ludo.applyMove(s, 'a', { type: 'roll' }, rolls(6));
    s = ludo.applyMove(s, 'a', { type: 'move', piece: 0 }, rolls());
    expect(s.turnId).toBe('b');
    expect(s.bonusStreak).toBe(0);
  });

  it('домашняя лестница и точный финиш приносят победу', () => {
    const base = ludo.start(['a', 'b'], rolls());
    const setup: LudoState = {
      ...base,
      pieces: {
        a: [LUDO_FINISH_POS, LUDO_FINISH_POS, LUDO_FINISH_POS, 59],
        b: [10, -1, -1, -1],
      },
    };

    // Бросок 5 — перелёт (59 + 5 = 64 > 62), ход уходит Бобу.
    const miss = ludo.applyMove(setup, 'a', { type: 'roll' }, rolls(5));
    expect(miss.turnId).toBe('b');

    // Бросок 3 — ровно 62, победа Алисы!
    let win = ludo.applyMove(setup, 'a', { type: 'roll' }, rolls(3));
    win = ludo.applyMove(win, 'a', { type: 'move', piece: 3 }, rolls());
    expect(ludo.winner(win)).toBe('a');
    expect(ludo.currentPlayer(win)).toBeNull();
    expect(ludo.standings(win)).toEqual([['a'], ['b']]);
  });

  it('места при выходе и таймаут-ход работают корректно', () => {
    const base = ludo.start(['a', 'b', 'c'], rolls());
    expect(ludo.timeoutMove!(base, 'a')).toEqual({ type: 'roll' });
    expect(ludo.timeoutMove!(base, 'b')).toBeNull();

    const rolled = ludo.applyMove(base, 'a', { type: 'roll' }, rolls(6));
    expect(ludo.timeoutMove!(rolled, 'a')).toEqual({ type: 'move', piece: 0 });

    const afterLeave = ludo.removePlayer(rolled, 'a');
    expect(afterLeave.turnId).toBe('b');
    expect(afterLeave.phase).toBe('roll');

    const lastStanding = ludo.removePlayer(afterLeave, 'c');
    expect(ludo.winner(lastStanding)).toBe('b');
    expect(ludo.standings(lastStanding)).toEqual([['b']]);
  });

  it('отклоняет неверные ходы и ходы не в свою очередь', () => {
    const s = ludo.start(['a', 'b'], rolls());
    expect(() => ludo.applyMove(s, 'b', { type: 'roll' }, rolls(6))).toThrow('не ваш ход');
    expect(() => ludo.applyMove(s, 'a', { type: 'move', piece: 0 }, rolls())).toThrow('бросьте кубик');
    const rolled = ludo.applyMove(s, 'a', { type: 'roll' }, rolls(1));
    expect(() => ludo.applyMove(rolled, 'a', { type: 'roll' }, rolls(1))).toThrow('выберите лошадку');
  });
});
