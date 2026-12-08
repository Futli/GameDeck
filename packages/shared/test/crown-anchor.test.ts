import { describe, expect, it } from 'vitest';
import {
  CROWN_ANCHOR_SYMBOLS,
  GameRuleError,
  MAX_CROWN_ANCHOR_BET,
  crownAnchor,
  crownAnchorMoveSchema,
  settleCrownAnchorBet,
  totalCrownAnchorBet,
  type Rng,
} from '../src/index.js';

/** Детерминированный ГСЧ по списку индексов 0..5 в порядке CROWN_ANCHOR_SYMBOLS. */
function rngForIndices(indices: number[]): Rng {
  let i = 0;
  return () => (indices[i++]! + 0.1) / 6;
}

describe('игра «Корона и Якорь» (Crown & Anchor)', () => {
  it('считает выплаты 0×, 1×, 2× и 3× по классическим правилам', () => {
    expect(settleCrownAnchorBet({ crown: 10 }, ['spade', 'heart', 'club'])).toEqual({ staked: 10, net: -10 });
    expect(settleCrownAnchorBet({ crown: 10 }, ['crown', 'heart', 'club'])).toEqual({ staked: 10, net: 10 });
    expect(settleCrownAnchorBet({ crown: 10 }, ['crown', 'crown', 'club'])).toEqual({ staked: 10, net: 20 });
    expect(settleCrownAnchorBet({ crown: 10 }, ['crown', 'crown', 'crown'])).toEqual({ staked: 10, net: 30 });

    // Комбинированная ставка: Корона выпала 2 раза (+20), Черви 0 раз (−15) => итог +5.
    expect(settleCrownAnchorBet({ crown: 10, heart: 15 }, ['crown', 'crown', 'anchor'])).toEqual({
      staked: 25,
      net: 5,
    });
  });

  it('поддерживает игру в одиночку против банка: бросает 3 кубика сразу после ставки', () => {
    const start = crownAnchor.start(['p1'], () => 0);
    expect(crownAnchor.awaiting?.(start)).toEqual(['p1']);
    expect(crownAnchor.isFinished?.(start)).toBe(false);

    // Индексы [0, 0, 3] => crown, crown, anchor.
    const finished = crownAnchor.applyMove(start, 'p1', { type: 'bet', bets: { crown: 20 } }, rngForIndices([0, 0, 3]));
    expect(finished.phase).toBe('finished');
    expect(crownAnchor.isFinished?.(finished)).toBe(true);
    expect(finished.dice).toEqual(['crown', 'crown', 'anchor']);
    expect(finished.results.p1).toEqual({ staked: 20, net: 40 });
    expect(crownAnchor.winner(finished)).toBe('p1');
    expect(crownAnchor.bankSettlement?.(finished)).toEqual({ p1: { staked: 20, net: 40 } });
  });

  it('при проигрыше всех игроков банку раунд завершается без победителя (winner === null)', () => {
    const s0 = crownAnchor.start(['p1', 'p2'], () => 0);
    const s1 = crownAnchor.applyMove(s0, 'p1', { type: 'bet', bets: { crown: 10 } }, () => 0);
    expect(s1.phase).toBe('betting');
    expect(crownAnchor.awaiting?.(s1)).toEqual(['p2']);

    // Выпали три трефы (индекс 5): оба игрока проиграли банку.
    const s2 = crownAnchor.applyMove(s1, 'p2', { type: 'bet', bets: { heart: 25 } }, rngForIndices([5, 5, 5]));
    expect(s2.phase).toBe('finished');
    expect(crownAnchor.isFinished?.(s2)).toBe(true);
    expect(crownAnchor.winner(s2)).toBeNull();
    expect(s2.results).toEqual({
      p1: { staked: 10, net: -10 },
      p2: { staked: 25, net: -25 },
    });
    // p1 проиграл меньше — он выше в итоговом протоколе.
    expect(crownAnchor.standings(s2)).toEqual([['p1'], ['p2']]);
  });

  it('в мультиплеере делит первое место при равной прибыли и не назначает единственного победителя', () => {
    let s = crownAnchor.start(['p1', 'p2', 'p3'], () => 0);
    s = crownAnchor.applyMove(s, 'p1', { type: 'bet', bets: { anchor: 10 } }, () => 0);
    s = crownAnchor.applyMove(s, 'p2', { type: 'bet', bets: { anchor: 10 } }, () => 0);
    // Индексы [3, 1, 2] => anchor, spade, heart.
    s = crownAnchor.applyMove(s, 'p3', { type: 'bet', bets: { club: 10 } }, rngForIndices([3, 1, 2]));

    expect(s.results.p1).toEqual({ staked: 10, net: 10 });
    expect(s.results.p2).toEqual({ staked: 10, net: 10 });
    expect(s.results.p3).toEqual({ staked: 10, net: -10 });
    expect(crownAnchor.winner(s)).toBeNull();
    expect(crownAnchor.standings(s)).toEqual([['p1', 'p2'], ['p3']]);
  });

  it('отклоняет повторную ставку, превышение лимита и невалидные данные схемы', () => {
    const s0 = crownAnchor.start(['p1', 'p2'], () => 0);
    const s1 = crownAnchor.applyMove(s0, 'p1', { type: 'bet', bets: { spade: 5 } }, () => 0);

    expect(() => crownAnchor.applyMove(s1, 'p1', { type: 'bet', bets: { spade: 5 } }, () => 0)).toThrow(GameRuleError);
    expect(() =>
      crownAnchor.applyMove(s1, 'p2', { type: 'bet', bets: { crown: MAX_CROWN_ANCHOR_BET, heart: 1 } }, () => 0),
    ).toThrow(GameRuleError);

    expect(crownAnchorMoveSchema.safeParse({ type: 'bet', bets: { crown: -5 } }).success).toBe(false);
    expect(crownAnchorMoveSchema.safeParse({ type: 'bet', bets: { crown: 1.5 } }).success).toBe(false);
    expect(crownAnchorMoveSchema.safeParse({ type: 'bet', bets: { unknown: 10 } }).success).toBe(false);
    expect(totalCrownAnchorBet({ crown: 10, anchor: 20 })).toBe(30);
    expect(CROWN_ANCHOR_SYMBOLS).toEqual(['crown', 'spade', 'heart', 'anchor', 'diamond', 'club']);
  });

  it('корректно завершает раунд, если последний непоставивший игрок вышел', () => {
    const s0 = crownAnchor.start(['p1', 'p2'], () => 0);
    const s1 = crownAnchor.applyMove(s0, 'p1', { type: 'bet', bets: { diamond: 15 } }, () => 0);
    // p2 выходит до ставки => p1 уже поставил, раунд честно разыгрывается.
    const s2 = crownAnchor.removePlayer(s1, 'p2', rngForIndices([4, 0, 1]));
    expect(s2.phase).toBe('finished');
    expect(s2.dice).toEqual(['diamond', 'crown', 'spade']);
    expect(s2.results.p1).toEqual({ staked: 15, net: 15 });
  });
});
