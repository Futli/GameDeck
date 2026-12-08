import { crownAnchor, type CrownAnchorMove } from './crown-anchor.js';
import { diceHigh, type DiceHighMove } from './dice-high.js';
import { perudo, type PerudoMove } from './perudo.js';
import type { GameModule } from './types.js';

export * from './types.js';
export * from './crown-anchor.js';
export * from './dice-high.js';
export * from './perudo.js';

/** Реестр игр: новая игра = новый модуль + строчка здесь. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- реестр разнотипных игр, ход проверяет moveSchema конкретной игры
export const games: Record<string, GameModule<any, any>> = {
  [diceHigh.id]: diceHigh,
  [perudo.id]: perudo,
  [crownAnchor.id]: crownAnchor,
};

export const gameIds = Object.keys(games) as [string, ...string[]];

/** Любой ход любой игры — для типизации протокола. Проверяет ход схема конкретной игры. */
export type GameMove = DiceHighMove | PerudoMove | CrownAnchorMove;
