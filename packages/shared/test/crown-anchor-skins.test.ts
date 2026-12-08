import { describe, expect, it } from 'vitest';
import {
  CROWN_ANCHOR_BOARD_HEIGHT,
  CROWN_ANCHOR_BOARD_WIDTH,
  CROWN_ANCHOR_DIE_SIZE,
  CROWN_ANCHOR_SPRITES,
  CROWN_ANCHOR_SYMBOLS,
  EMBLEM_BOARD_SIZE,
  EMBLEM_DICE_SIZE,
  SKIN_RARITIES,
  defaultCrownAnchorBoard,
  defaultCrownAnchorDiceSheet,
  defaultCrownAnchorDie,
  encodeImage,
  generateCrownAnchorBoard,
  generateCrownAnchorDice,
} from '../src/index.js';

const SEEDS = Array.from({ length: 30 }, (_, i) => i * 2654435 + 41);

describe('скины и эмблемы «Корона и Якорь»', () => {
  it('все 6 эмблем имеют точные размеры 28×28 для поля и 15×15 для кубика', () => {
    expect(CROWN_ANCHOR_SYMBOLS).toHaveLength(6);
    for (const symbol of CROWN_ANCHOR_SYMBOLS) {
      const set = CROWN_ANCHOR_SPRITES[symbol];
      expect(set.board).toHaveLength(EMBLEM_BOARD_SIZE);
      for (const row of set.board) expect(row).toHaveLength(EMBLEM_BOARD_SIZE);
      expect(set.dice).toHaveLength(EMBLEM_DICE_SIZE);
      for (const row of set.dice) expect(row).toHaveLength(EMBLEM_DICE_SIZE);
    }
  });

  it('дефолтное поле и дефолтные кубики укладываются в 16 цветов и нужные размеры', () => {
    const board = defaultCrownAnchorBoard();
    expect([board.width, board.height]).toEqual([CROWN_ANCHOR_BOARD_WIDTH, CROWN_ANCHOR_BOARD_HEIGHT]);
    expect(board.palette.length).toBeLessThanOrEqual(16);
    expect(Math.max(...board.pixels)).toBeLessThan(board.palette.length);

    const faces = [1, 2, 3, 4, 5, 6].map((f) => defaultCrownAnchorDie(f));
    const paletteKey = faces[0]!.palette.join(',');
    for (const face of faces) {
      expect([face.width, face.height]).toEqual([CROWN_ANCHOR_DIE_SIZE, CROWN_ANCHOR_DIE_SIZE]);
      expect(face.palette.length).toBeLessThanOrEqual(16);
      expect(face.palette.join(',')).toBe(paletteKey);
    }
    const sheet = defaultCrownAnchorDiceSheet();
    expect([sheet.width, sheet.height]).toEqual([CROWN_ANCHOR_DIE_SIZE * 3 + 2, CROWN_ANCHOR_DIE_SIZE * 2 + 1]);
  });

  it('генератор поля детерминирован и даёт разные картинки для разных seed', () => {
    for (const rarity of SKIN_RARITIES) {
      const seen = new Set<string>();
      for (const seed of SEEDS) {
        const a = generateCrownAnchorBoard(seed, rarity);
        const b = generateCrownAnchorBoard(seed, rarity);
        expect(b.name).toBe(a.name);
        const img = a.render();
        expect([img.width, img.height]).toEqual([CROWN_ANCHOR_BOARD_WIDTH, CROWN_ANCHOR_BOARD_HEIGHT]);
        expect(img.palette.length).toBeLessThanOrEqual(16);
        expect(Math.max(...img.pixels)).toBeLessThan(img.palette.length);
        const encoded = encodeImage(img);
        expect(encodeImage(b.render())).toBe(encoded);
        seen.add(encoded);
      }
      expect(seen.size).toBe(SEEDS.length);
    }
  });

  it('генератор кубиков детерминирован, все 6 граней имеют общую палитру', () => {
    for (const rarity of SKIN_RARITIES) {
      const seen = new Set<string>();
      for (const seed of SEEDS) {
        const a = generateCrownAnchorDice(seed, rarity);
        const b = generateCrownAnchorDice(seed, rarity);
        expect(b.name).toBe(a.name);
        const faces = [1, 2, 3, 4, 5, 6].map((f) => a.render(f));
        const paletteKey = faces[0]!.palette.join(',');
        for (const face of faces) {
          expect([face.width, face.height]).toEqual([CROWN_ANCHOR_DIE_SIZE, CROWN_ANCHOR_DIE_SIZE]);
          expect(face.palette.length).toBeLessThanOrEqual(16);
          expect(face.palette.join(',')).toBe(paletteKey);
        }
        const sheet = encodeImage(a.renderSheet());
        expect(encodeImage(b.renderSheet())).toBe(sheet);
        seen.add(sheet);
      }
      expect(seen.size).toBe(SEEDS.length);
    }
  });
});
