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

/** Типизированное состояние игры «Корона и Якорь» из RoomView, или undefined для других игр. */
export function crownAnchorView(room: RoomView): CrownAnchorState | undefined {
  return room.game?.gameId === 'crown-anchor' ? (room.game.state as CrownAnchorState) : undefined;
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
