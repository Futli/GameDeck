import { crownAnchor, type CrownAnchorMove } from './crown-anchor.js';
import { ludo, type LudoMove } from './ludo.js';
import { perudo, type PerudoMove } from './perudo.js';
import type { GameModule } from './types.js';

export * from './types.js';
export * from './ludo.js';
export * from './perudo.js';
export * from './crown-anchor.js';

/**
 * Реестр игр. Чтобы добавить новую игру, достаточно написать модуль по интерфейсу
 * GameModule и прописать его здесь — комнаты и сокеты подхватят его сами.
 */
export const games: Record<string, GameModule<unknown, unknown>> = {
  ludo: ludo as GameModule<unknown, unknown>,
  perudo: perudo as GameModule<unknown, unknown>,
  'crown-anchor': crownAnchor as GameModule<unknown, unknown>,
};

export const gameIds = Object.keys(games) as [string, ...string[]];

/** Объединение ходов всех игр — для типизации клиента. */
export type GameMove = LudoMove | PerudoMove | CrownAnchorMove;
