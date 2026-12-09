import {
  CROWN_ANCHOR_SYMBOLS,
  defaultCrownAnchorBoard,
  defaultCrownAnchorDie,
  generateCrownAnchorBoard,
  generateCrownAnchorDice,
  type CrownAnchorState,
  type CrownAnchorSymbol,
  type RoomView,
  type SkinSeed,
} from '@gamedeck/shared';
import { pixelImageToDataUrl } from '../../lib/skins';

/** Один завершённый бросок трёх кубиков в ленте истории комнаты. */
export type CrownAnchorRoll = readonly [CrownAnchorSymbol, CrownAnchorSymbol, CrownAnchorSymbol];

export const MAX_ROLL_HISTORY = 8;

/** Типизированное состояние игры «Корона и Якорь» из RoomView, или undefined для других игр. */
export function crownAnchorView(room: RoomView): CrownAnchorState | undefined {
  return room.game?.gameId === 'crown-anchor' ? (room.game.state as CrownAnchorState) : undefined;
}

/**
 * Обновить ленту последних бросков комнаты при переходе «Короны и Якоря» в завершённый раунд.
 * Повторные обновления того же завершённого раунда (например, нажатие «Играть ещё») не дублируют запись,
 * а смена комнаты или игры очищает историю.
 */
export function nextCrownAnchorHistory(
  prevRoom: RoomView | null,
  nextRoom: RoomView | null,
  prevHistory: readonly CrownAnchorRoll[],
): CrownAnchorRoll[] {
  if (!nextRoom || nextRoom.settings.gameId !== 'crown-anchor') return [];
  if (prevRoom && prevRoom.code !== nextRoom.code) return [];
  const ca = crownAnchorView(nextRoom);
  const justFinished =
    nextRoom.status === 'finished' &&
    ca?.phase === 'finished' &&
    ca.dice !== null &&
    (prevRoom?.status !== 'finished' || prevHistory.length === 0);
  if (!justFinished || !ca?.dice) return [...prevHistory];
  return [ca.dice, ...prevHistory].slice(0, MAX_ROLL_HISTORY);
}

const boardCache = new Map<string, string>();
const diceCache = new Map<string, Record<CrownAnchorSymbol, string>>();

/** Data URL поля 128×96: сгенерированный скин (если у игрока надет коврик) или дефолтная морская парусина. */
export function crownAnchorBoardUrl(matSkin?: SkinSeed): string {
  const key = matSkin ? `${matSkin.rarity}:${matSkin.seed}` : 'default';
  const hit = boardCache.get(key);
  if (hit) return hit;
  const img = matSkin ? generateCrownAnchorBoard(matSkin.seed, matSkin.rarity).render() : defaultCrownAnchorBoard();
  const url = pixelImageToDataUrl(img);
  boardCache.set(key, url);
  return url;
}

/** Data URL всех 6 граней кубика 21×21 по символам (сгенерированный скин или дефолтные костяные). */
export function crownAnchorDiceUrls(diceSkin?: SkinSeed): Record<CrownAnchorSymbol, string> {
  const key = diceSkin ? `${diceSkin.rarity}:${diceSkin.seed}` : 'default';
  const hit = diceCache.get(key);
  if (hit) return hit;
  const generated = diceSkin ? generateCrownAnchorDice(diceSkin.seed, diceSkin.rarity) : null;
  const map = {} as Record<CrownAnchorSymbol, string>;
  CROWN_ANCHOR_SYMBOLS.forEach((symbol, index) => {
    const img = generated ? generated.render(index + 1) : defaultCrownAnchorDie(index + 1);
    map[symbol] = pixelImageToDataUrl(img);
  });
  diceCache.set(key, map);
  return map;
}
