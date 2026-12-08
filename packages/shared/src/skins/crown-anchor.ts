/**
 * Дефолтное поле, дефолтные кубики и процедурный генератор скинов для игры
 * «Корона и Якорь» (Crown & Anchor).
 *
 * Поле — 128×96 (формат коврика GameDeck, сетка 3×2: корона, якорь, черви, пики, бубны, трефы).
 * Кубик — 21×21 (формат кубика GameDeck, 6 граней с 6 эмблемами).
 * Палитра строго до 16 цветов — подходит для 4-битного PNG и on-chain TON NFT (<= 2 КБ).
 */
import { contrast, ramp } from './color.js';
import {
  CROWN_ANCHOR_SPRITES,
  CROWN_ANCHOR_SYMBOLS,
  EMBLEM_BOARD_SIZE,
  EMBLEM_DICE_SIZE,
  type CrownAnchorSymbol,
  type EmblemRole,
} from './crown-anchor-sprites.js';
import { createImage, getPixel, setPixel, type PixelImage } from './image.js';
import { createRng, ditherTone, fbm, pixelNoise, valueNoise, type Rng } from './random.js';
import { pickPalette, type SkinRarity } from './themes.js';

export const CROWN_ANCHOR_BOARD_WIDTH = 128;
export const CROWN_ANCHOR_BOARD_HEIGHT = 96;
export const CROWN_ANCHOR_DIE_SIZE = 21;

export type CrownAnchorSkinKind = 'crown-anchor-board' | 'crown-anchor-dice';

export interface CrownAnchorSkinTrait {
  trait: string;
  value: string;
}

export interface GeneratedCrownAnchorBoard {
  kind: 'crown-anchor-board';
  seed: number;
  rarity: SkinRarity;
  name: string;
  traits: CrownAnchorSkinTrait[];
  render: () => PixelImage;
}

export interface GeneratedCrownAnchorDice {
  kind: 'crown-anchor-dice';
  seed: number;
  rarity: SkinRarity;
  name: string;
  traits: CrownAnchorSkinTrait[];
  /** Грань кубика 1..6 в порядке CROWN_ANCHOR_SYMBOLS. */
  render: (face?: number) => PixelImage;
  /** Лист 3×2 со всеми шестью гранями для витрины и NFT (65×43). */
  renderSheet: () => PixelImage;
}

type RoleMap = Record<EmblemRole, number>;

/** Сетка 3×2 на поле 128×96: слева Корона и Якорь, справа блок 2×2 из карточных мастей. */
const CELL_BOUNDS: ReadonlyArray<{ x0: number; y0: number; x1: number; y1: number; symbol: CrownAnchorSymbol }> = [
  { x0: 4, y0: 4, x1: 41, y1: 46, symbol: 'crown' },
  { x0: 44, y0: 4, x1: 83, y1: 46, symbol: 'spade' },
  { x0: 86, y0: 4, x1: 123, y1: 46, symbol: 'heart' },
  { x0: 4, y0: 49, x1: 41, y1: 91, symbol: 'anchor' },
  { x0: 44, y0: 49, x1: 83, y1: 91, symbol: 'diamond' },
  { x0: 86, y0: 49, x1: 123, y1: 91, symbol: 'club' },
];

function drawEmblem(image: PixelImage, sprite: readonly string[], ox: number, oy: number, roles: RoleMap): void {
  for (let y = 0; y < sprite.length; y++) {
    const row = sprite[y]!;
    for (let x = 0; x < row.length; x++) {
      const ch = row[x]!;
      if (ch === '.') continue;
      const color = roles[ch as EmblemRole];
      if (color !== undefined) setPixel(image, ox + x, oy + y, color);
    }
  }
}

/** Собрать лист 3×2 из 6 граней кубика с промежутком 1px (формат NFT-листа). */
export function packCrownAnchorDiceSheet(faces: readonly PixelImage[]): PixelImage {
  const first = faces[0]!;
  const palette = [...first.palette];
  let gap = palette.indexOf('');
  if (gap < 0) gap = palette.push('') - 1;
  const sheet = createImage(first.width * 3 + 2, first.height * 2 + 1, palette);
  sheet.pixels.fill(gap);
  faces.forEach((f, i) => {
    const left = (i % 3) * (f.width + 1);
    const top = Math.floor(i / 3) * (f.height + 1);
    for (let y = 0; y < f.height; y++)
      for (let x = 0; x < f.width; x++) setPixel(sheet, left + x, top + y, getPixel(f, x, y));
  });
  return sheet;
}

// ============================================================================
// ДЕФОЛТНЫЙ НАБОР: морская парусина, королевский флотский синий и латунь (16 цветов)
// ============================================================================

/** Общая 16-цветная палитра дефолтного поля и костяных кубиков «Корона и Якорь». */
const DEFAULT_PALETTE = [
  '', // 0: прозрачный
  '#151924', // 1: глубокий чернильный контур
  '#c9ba9c', // 2: парусина (тень / кайма)
  '#e7dcc2', // 3: парусина (основа)
  '#f6eedb', // 4: слоновая кость (свет ячейки / блик кубика)
  '#1c304f', // 5: флотский тёмный (рамка / тёмные масти / якорь)
  '#355682', // 6: морская сталь средняя
  '#6d94c2', // 7: стальной блик
  '#861924', // 8: рубин тёмный (черви / бубны / бархат короны)
  '#cf2d37', // 9: королевский алый
  '#f56e67', // 10: рубиновый свет
  '#8c5512', // 11: бронза / золото тёмное
  '#d89624', // 12: латунное золото среднее
  '#ffe074', // 13: солнечное золото
  '#236b58', // 14: морской изумруд (акцент углов и медальона)
  '#fffaf0', // 15: жемчужный блик
];

/** Раскраска каждой эмблемы в дефолтной морской 16-цветной палитре. */
const DEFAULT_SYMBOL_ROLES: Record<CrownAnchorSymbol, RoleMap> = {
  // Золотая корона с рубиновым бархатом и жемчугом.
  crown: { o: 1, '1': 11, '2': 12, '3': 13, a: 8, b: 9, c: 10, m: 14, w: 15 },
  // Морской стальной якорь с латунным штоком.
  anchor: { o: 1, '1': 5, '2': 6, '3': 7, a: 11, b: 12, c: 13, m: 12, w: 15 },
  // Рубиновые черви.
  heart: { o: 1, '1': 8, '2': 9, '3': 10, a: 11, b: 12, c: 13, m: 12, w: 15 },
  // Глубокие флотские пики с латунной сердцевиной.
  spade: { o: 1, '1': 5, '2': 6, '3': 7, a: 11, b: 12, c: 13, m: 12, w: 15 },
  // Гранёные рубиновые бубны.
  diamond: { o: 1, '1': 8, '2': 9, '3': 10, a: 11, b: 12, c: 13, m: 12, w: 15 },
  // Флотские трефы с латунной заклёпкой.
  club: { o: 1, '1': 5, '2': 6, '3': 7, a: 11, b: 12, c: 13, m: 12, w: 15 },
};

/** Компасная роза на стыке четырёх ячеек поля. */
function drawCompassRosette(
  image: PixelImage,
  cx: number,
  cy: number,
  outline: number,
  ring: number,
  mid: number,
  core: number,
  glint: number,
): void {
  for (let dy = -5; dy <= 5; dy++) {
    for (let dx = -5; dx <= 5; dx++) {
      const dist = Math.abs(dx) + Math.abs(dy);
      if (dist > 5) continue;
      let color = core;
      if (dist === 5) color = outline;
      else if (dist === 4) color = dx === 0 || dy === 0 ? glint : ring;
      else if (dist === 3) color = mid;
      else if (dist === 2) color = ring;
      else if (dx === 0 && dy === 0) color = glint;
      setPixel(image, cx + dx, cy + dy, color);
    }
  }
}

/** Латунные уголки-заклёпки по четырём углам поля. */
function drawCornerRivets(image: PixelImage, dark: number, light: number): void {
  const w = image.width;
  const h = image.height;
  const pts: ReadonlyArray<[number, number, boolean]> = [
    [4, 4, true],
    [5, 4, true],
    [6, 4, false],
    [4, 5, true],
    [5, 5, false],
    [4, 6, false],
  ];
  for (const [x, y, hi] of pts) {
    const c = hi ? light : dark;
    setPixel(image, x, y, c);
    setPixel(image, w - 1 - x, y, c);
    setPixel(image, x, h - 1 - y, c);
    setPixel(image, w - 1 - x, h - 1 - y, c);
  }
}

/** Дефолтное игровое поле «Корона и Якорь» 128×96 (морская парусина + флотская латунь). */
export function defaultCrownAnchorBoard(): PixelImage {
  const image = createImage(CROWN_ANCHOR_BOARD_WIDTH, CROWN_ANCHOR_BOARD_HEIGHT, DEFAULT_PALETTE);
  const w = CROWN_ANCHOR_BOARD_WIDTH;
  const h = CROWN_ANCHOR_BOARD_HEIGHT;

  // 1. Базовая тёплая парусина.
  image.pixels.fill(3);

  // 2. Светлые картуши внутри 6 ячеек.
  for (const cell of CELL_BOUNDS) {
    for (let y = cell.y0 + 2; y <= cell.y1 - 2; y++) {
      for (let x = cell.x0 + 2; x <= cell.x1 - 2; x++) {
        const edge = x === cell.x0 + 2 || x === cell.x1 - 2 || y === cell.y0 + 2 || y === cell.y1 - 2;
        const isCorner = (x === cell.x0 + 2 || x === cell.x1 - 2) && (y === cell.y0 + 2 || y === cell.y1 - 2);
        if (edge && !isCorner) setPixel(image, x, y, 2);
        else if (!edge) setPixel(image, x, y, 4);
      }
    }
  }

  // 3. Внешняя флотская рамка с латунной прострочкой (4px, свет слева сверху).
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = Math.min(x, y, w - 1 - x, h - 1 - y);
      if (d === 0) setPixel(image, x, y, 1);
      else if (d === 1) setPixel(image, x, y, x === 1 || y === 1 ? 7 : 5);
      else if (d === 2) setPixel(image, x, y, 6);
      else if (d === 3) setPixel(image, x, y, (x + y) % 8 === 0 ? 13 : 11);
    }
  }
  drawCornerRivets(image, 11, 13);

  // 4. Разделители 3×2 сетки (флотский + латунь).
  for (let y = 4; y < h - 4; y++) {
    setPixel(image, 42, y, 5);
    setPixel(image, 43, y, 12);
    setPixel(image, 84, y, 5);
    setPixel(image, 85, y, 12);
  }
  for (let x = 4; x < w - 4; x++) {
    setPixel(image, x, 47, 5);
    setPixel(image, x, 48, 12);
  }

  // 5. Компасные розетки на стыках сетки.
  drawCompassRosette(image, 42, 47, 1, 5, 12, 13, 15);
  drawCompassRosette(image, 85, 47, 1, 5, 12, 13, 15);

  // 6. Шесть оригинальных эмблем.
  for (const cell of CELL_BOUNDS) {
    const ox = cell.x0 + Math.floor((cell.x1 - cell.x0 + 1 - EMBLEM_BOARD_SIZE) / 2);
    const oy = cell.y0 + Math.floor((cell.y1 - cell.y0 + 1 - EMBLEM_BOARD_SIZE) / 2);
    drawEmblem(image, CROWN_ANCHOR_SPRITES[cell.symbol].board, ox, oy, DEFAULT_SYMBOL_ROLES[cell.symbol]);
  }

  return image;
}

/** Дефолтный костяной кубик «Корона и Якорь» 21×21 (грань 1..6 = корона..трефы). */
export function defaultCrownAnchorDie(face = 1): PixelImage {
  const symbol = CROWN_ANCHOR_SYMBOLS[(((face - 1) % 6) + 6) % 6]!;
  const image = createImage(CROWN_ANCHOR_DIE_SIZE, CROWN_ANCHOR_DIE_SIZE, DEFAULT_PALETTE);
  const last = CROWN_ANCHOR_DIE_SIZE - 1;

  for (let y = 0; y < CROWN_ANCHOR_DIE_SIZE; y++) {
    for (let x = 0; x < CROWN_ANCHOR_DIE_SIZE; x++) {
      const corner = (x === 0 || x === last) && (y === 0 || y === last);
      if (corner) continue;
      const edge = x === 0 || y === 0 || x === last || y === last;
      const innerCorner = (x === 1 || x === last - 1) && (y === 1 || y === last - 1);
      if (edge || innerCorner) {
        setPixel(image, x, y, 1);
        continue;
      }
      if (x === 1 || y === 1) setPixel(image, x, y, 15);
      else if (x === last - 1 || y === last - 1) setPixel(image, x, y, 2);
      else setPixel(image, x, y, x + y < 16 ? 4 : 3);
    }
  }

  const offset = Math.floor((CROWN_ANCHOR_DIE_SIZE - EMBLEM_DICE_SIZE) / 2);
  drawEmblem(image, CROWN_ANCHOR_SPRITES[symbol].dice, offset, offset, DEFAULT_SYMBOL_ROLES[symbol]);
  return image;
}

/** Лист 3×2 всех шести граней дефолтного кубика. */
export function defaultCrownAnchorDiceSheet(): PixelImage {
  return packCrownAnchorDiceSheet([1, 2, 3, 4, 5, 6].map((f) => defaultCrownAnchorDie(f)));
}

// ============================================================================
// ПРОЦЕДУРНЫЙ ГЕНЕРАТОР СКИНОВ (Common / Rare / Epic по seed)
// ============================================================================

const QUALITY: Record<SkinRarity, string> = { common: 'Common', rare: 'Rare', epic: 'Epic' };

/** Подобрать 3-ступенчатую рампу, гарантированно читаемую на заданном фоне. */
function readableRamp(bgHex: string, hue: number, sat: number): [string, string, string] {
  const lightOnDark = contrast(bgHex, '#ffffff') > contrast(bgHex, '#000000');
  for (let step = 0; step <= 6; step++) {
    const midL = lightOnDark ? Math.min(0.56 + step * 0.05, 0.8) : Math.max(0.42 - step * 0.04, 0.22);
    const tones = ramp(hue, sat, midL, 3, 0.24, 16) as [string, string, string];
    if (contrast(bgHex, tones[1]) >= 3.2 || step === 6) return tones;
  }
  return ramp(hue, sat, lightOnDark ? 0.7 : 0.3, 3, 0.24, 16) as [string, string, string];
}

// Индексы 16-цветной палитры генерируемого поля и кубиков.
const BG = (t: number) => 1 + t; // 1..4 — 4 тона основы
const PRI = (t: number) => 5 + t; // 5..7 — 3 тона красной пары мастей (Черви / Бубны) и акцента Короны
const SEC = (t: number) => 8 + t; // 8..10 — 3 тона тёмной пары мастей (Пики / Трефы) и Якоря
const MET = (t: number) => 11 + t; // 11..13 — 3 тона металла (Корона, рамка, отделка)
const INK = 14; // контур
const GLINT = 15; // блик

/**
 * Семантические роли 6 символов в любом скине:
 * - Корона всегда благородного металлического тона (золото/серебро) с акцентным бархатом;
 * - Якорь — контрастный вторичный тон с металлической перекладиной;
 * - Черви и Бубны всегда в одной ведущей паре цветов;
 * - Пики и Трефы всегда в парном втором цвете с металлической инкрустацией.
 */
function skinSymbolRoles(symbol: CrownAnchorSymbol, rarity: SkinRarity): RoleMap {
  switch (symbol) {
    case 'crown':
      return {
        o: INK,
        '1': MET(0),
        '2': MET(1),
        '3': MET(2),
        a: PRI(0),
        b: PRI(1),
        c: PRI(2),
        m: SEC(1),
        w: GLINT,
      };
    case 'anchor':
      return {
        o: INK,
        '1': SEC(0),
        '2': SEC(1),
        '3': SEC(2),
        a: MET(0),
        b: MET(1),
        c: MET(2),
        m: MET(1),
        w: GLINT,
      };
    case 'heart':
    case 'diamond':
      return {
        o: INK,
        '1': PRI(0),
        '2': PRI(1),
        '3': PRI(2),
        a: MET(0),
        b: MET(1),
        c: MET(2),
        m: MET(1),
        w: GLINT,
      };
    case 'spade':
    case 'club':
      return {
        o: INK,
        '1': SEC(0),
        '2': SEC(1),
        '3': SEC(2),
        a: rarity === 'common' ? PRI(0) : MET(0),
        b: rarity === 'common' ? PRI(1) : MET(1),
        c: rarity === 'common' ? PRI(2) : MET(2),
        m: MET(1),
        w: GLINT,
      };
  }
}

type BoardPattern =
  | 'felt'
  | 'linen'
  | 'stripes'
  | 'checker'
  | 'dots'
  | 'plaid'
  | 'waves'
  | 'scales'
  | 'diamonds'
  | 'honeycomb'
  | 'marble'
  | 'cosmos'
  | 'aurora'
  | 'rift';

const BOARD_PATTERNS: Record<SkinRarity, BoardPattern[]> = {
  common: ['felt', 'linen', 'stripes', 'checker', 'dots'],
  rare: ['plaid', 'waves', 'scales', 'diamonds', 'honeycomb'],
  epic: ['marble', 'cosmos', 'aurora', 'rift'],
};

const BOARD_STYLE_NAME: Record<BoardPattern, string> = {
  felt: 'Felt',
  linen: 'Linen',
  stripes: 'Striped',
  checker: 'Checkered',
  dots: 'Polka Dot',
  plaid: 'Plaid',
  waves: 'Wave',
  scales: 'Scaled',
  diamonds: 'Diamond',
  honeycomb: 'Honeycomb',
  marble: 'Marble',
  cosmos: 'Cosmic',
  aurora: 'Aurora',
  rift: 'Rift',
};

/** Крупные чистые узоры поля 128×96: PNG всегда компактный и укладывается в TON NFT (<= 2 КБ). */
function makeBoardPattern(kind: BoardPattern, rng: Rng, seed: number): (x: number, y: number) => number {
  switch (kind) {
    case 'felt': {
      const cell = rng.range(24, 34);
      return (x, y) => BG(1 + (valueNoise(x & ~3, y & ~3, cell, seed) > 0.52 ? 1 : 0));
    }
    case 'linen': {
      const step = rng.pick([4, 8]);
      return (x, y) => ((x >> 3) % 2 === (y >> 2) % 2 && (x + y) % step < 2 ? BG(2) : BG(1));
    }
    case 'stripes': {
      const step = rng.pick([8, 12]);
      const dir = rng.pick([1, -1]);
      return (x, y) => (Math.floor((x + dir * y + 256) / step) % 2 ? BG(2) : BG(1));
    }
    case 'checker': {
      const size = rng.pick([8, 16]);
      return (x, y) => ((Math.floor(x / size) + Math.floor(y / size)) % 2 ? BG(2) : BG(1));
    }
    case 'dots': {
      const step = rng.pick([10, 12]);
      return (x, y) => {
        const cx = ((x + (Math.floor(y / step) % 2) * (step / 2)) % step) - step / 2 + 0.5;
        const cy = (y % step) - step / 2 + 0.5;
        return Math.hypot(cx, cy) < 1.8 ? BG(3) : BG(1);
      };
    }
    case 'plaid': {
      const step = rng.pick([14, 18]);
      return (x, y) => {
        const hBand = y % step < 2;
        const vBand = x % step < 2;
        if (hBand && vBand) return BG(3);
        if (hBand || vBand) return BG(2);
        return BG(1);
      };
    }
    case 'waves': {
      const step = 10;
      return (x, y) => {
        const row = Math.floor(y / step);
        const shift = (row % 2) * 6;
        const arch = Math.abs(((x + shift) % 12) - 6);
        return y % step === Math.floor(arch * 0.45) ? BG(3) : BG(1);
      };
    }
    case 'scales': {
      const r = 8;
      return (x, y) => {
        const row = Math.floor(y / r);
        const cx = ((x + (row % 2) * r) % (r * 2)) - r + 0.5;
        const cy = (y % r) + 0.5;
        const d = Math.hypot(cx, cy);
        return d > r - 1.1 && d < r + 0.3 ? BG(3) : BG(1);
      };
    }
    case 'diamonds': {
      const step = rng.pick([12, 16]);
      return (x, y) => {
        const dx = Math.abs((x % step) - step / 2);
        const dy = Math.abs((y % step) - step / 2);
        return Math.abs(dx + dy - step / 2) < 1.1 ? BG(3) : BG(1);
      };
    }
    case 'honeycomb': {
      const s = 8;
      return (x, y) => {
        const row = Math.floor(y / s);
        const bx = (x + (row % 2) * s) % (s * 2);
        const by = y % s;
        return bx === 0 || (by === 0 && bx < s) ? BG(2) : BG(1);
      };
    }
    case 'marble': {
      const cell = 32;
      return (x, y) => {
        const qx = x & ~3;
        const qy = y & ~3;
        const v = Math.abs(Math.sin((qx + qy) * 0.08 + valueNoise(qx, qy, cell, seed) * 3.8));
        return v < 0.14 ? BG(3) : v < 0.32 ? BG(2) : BG(1);
      };
    }
    case 'cosmos': {
      return (x, y) => {
        if ((x & 3) === 0 && (y & 3) === 0 && pixelNoise(x, y, seed) > 0.94) return GLINT;
        const n = valueNoise(x & ~3, y & ~3, 32, seed);
        return n > 0.65 ? BG(2) : n < 0.3 ? BG(0) : BG(1);
      };
    }
    case 'aurora': {
      return (x, y) => {
        const qx = x & ~3;
        const qy = y & ~3;
        const band = Math.sin(qx * 0.055 + valueNoise(qx, qy, 32, seed) * 3.2) * 0.5 + 0.5;
        return band > 0.7 ? BG(2) : band < 0.3 ? BG(0) : BG(1);
      };
    }
    case 'rift': {
      return (x, y) => {
        const ridge = Math.abs(valueNoise(x & ~3, y & ~3, 28, seed) - 0.5);
        return ridge < 0.045 ? MET(1) : ridge < 0.12 ? BG(2) : BG(0);
      };
    }
  }
}

/** Сгенерировать скин игрового поля «Корона и Якорь» 128×96 по (seed, rarity). */
export function generateCrownAnchorBoard(seed: number, rarity: SkinRarity): GeneratedCrownAnchorBoard {
  const rng = createRng(seed ^ 0x62a8c41f ^ (rarity === 'epic' ? 2 << 28 : rarity === 'rare' ? 1 << 28 : 0));
  const palette = pickPalette(rng, rarity, 4, 3, 0);
  const patternKind = rng.pick(BOARD_PATTERNS[rarity]);
  const pattern = makeBoardPattern(patternKind, rng, seed);

  const bgMid = palette.base[1]!;
  // Черви/Бубны тяготеют к тёплому контрасту, Пики/Трефы/Якорь — к холодному или парному контрасту.
  const priHue = palette.hue + (rarity === 'common' ? rng.pick([150, 210]) : rng.pick([170, 195, 145]));
  const secHue = priHue + rng.pick([120, 145, 220]);
  const priRamp = readableRamp(bgMid, priHue, rarity === 'common' ? 0.56 : 0.76);
  const secRamp = readableRamp(bgMid, secHue, rarity === 'common' ? 0.45 : 0.66);

  const darkBg = contrast(bgMid, '#ffffff') > contrast(bgMid, '#000000');
  const outlineHex = darkBg ? '#090a10' : palette.outline;

  const colors = [
    '', // 0
    ...palette.base, // 1..4
    ...priRamp, // 5..7
    ...secRamp, // 8..10
    ...palette.metal, // 11..13
    outlineHex, // 14
    palette.sparkle, // 15
  ];

  const frameName =
    rarity === 'epic' ? (palette.metalName === 'gold' ? 'Gold' : 'Silver') : rarity === 'rare' ? 'Inlay' : 'Classic';
  const compassStyle = rarity === 'epic' ? 'Gem' : rarity === 'rare' ? 'Brass' : null;
  const styleName = BOARD_STYLE_NAME[patternKind];
  const name = `${palette.name} ${styleName} Cloth`;

  const traits: CrownAnchorSkinTrait[] = [
    { trait: 'Quality', value: QUALITY[rarity] },
    { trait: 'Color', value: palette.name },
    { trait: 'Pattern', value: styleName },
    { trait: 'Frame', value: frameName },
    ...(compassStyle ? [{ trait: 'Compass', value: compassStyle }] : []),
  ];

  const render = (): PixelImage => {
    const image = createImage(CROWN_ANCHOR_BOARD_WIDTH, CROWN_ANCHOR_BOARD_HEIGHT, colors);
    const w = CROWN_ANCHOR_BOARD_WIDTH;
    const h = CROWN_ANCHOR_BOARD_HEIGHT;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) setPixel(image, x, y, pattern(x, y));
    }

    // Внутренние рамки 6 ячеек.
    const cellBorder = rarity === 'epic' ? MET(0) : rarity === 'rare' ? BG(3) : BG(0);
    for (const cell of CELL_BOUNDS) {
      for (let y = cell.y0 + 2; y <= cell.y1 - 2; y++) {
        for (let x = cell.x0 + 2; x <= cell.x1 - 2; x++) {
          const onEdge = x === cell.x0 + 2 || x === cell.x1 - 2 || y === cell.y0 + 2 || y === cell.y1 - 2;
          const isCorner = (x === cell.x0 + 2 || x === cell.x1 - 2) && (y === cell.y0 + 2 || y === cell.y1 - 2);
          if (onEdge && !isCorner) setPixel(image, x, y, cellBorder);
        }
      }
    }

    // Внешняя рамка (4px, свет слева сверху).
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const d = Math.min(x, y, w - 1 - x, h - 1 - y);
        if (d === 0) setPixel(image, x, y, INK);
        else if (d === 1) {
          const lit = x === 1 || y === 1;
          if (rarity === 'epic') setPixel(image, x, y, lit ? MET(2) : MET(0));
          else setPixel(image, x, y, lit ? BG(3) : BG(0));
        } else if (d === 2) {
          setPixel(image, x, y, rarity === 'epic' ? MET(1) : rarity === 'rare' ? PRI(1) : BG(2));
        } else if (d === 3) {
          if (rarity === 'epic') setPixel(image, x, y, (x + y) % 6 === 0 ? GLINT : MET(0));
          else if (rarity === 'rare') setPixel(image, x, y, (x + y) % 8 === 0 ? MET(2) : BG(0));
          else setPixel(image, x, y, BG(0));
        }
      }
    }

    if (rarity !== 'common') {
      drawCornerRivets(image, rarity === 'epic' ? MET(1) : SEC(1), rarity === 'epic' ? GLINT : MET(2));
    }

    // Разделители 3×2.
    const divDark = rarity === 'epic' ? MET(0) : INK;
    const divLight = rarity === 'epic' ? MET(2) : rarity === 'rare' ? MET(1) : BG(3);
    for (let y = 4; y < h - 4; y++) {
      setPixel(image, 42, y, divDark);
      setPixel(image, 43, y, divLight);
      setPixel(image, 84, y, divDark);
      setPixel(image, 85, y, divLight);
    }
    for (let x = 4; x < w - 4; x++) {
      setPixel(image, x, 47, divDark);
      setPixel(image, x, 48, divLight);
    }

    // Компасные розетки на пересечениях.
    if (rarity === 'epic') {
      drawCompassRosette(image, 42, 47, INK, MET(1), PRI(1), PRI(2), GLINT);
      drawCompassRosette(image, 85, 47, INK, MET(1), SEC(1), SEC(2), GLINT);
    } else if (rarity === 'rare') {
      drawCompassRosette(image, 42, 47, INK, BG(0), MET(1), MET(2), GLINT);
      drawCompassRosette(image, 85, 47, INK, BG(0), MET(1), MET(2), GLINT);
    } else {
      drawCompassRosette(image, 42, 47, INK, BG(0), BG(2), BG(3), GLINT);
      drawCompassRosette(image, 85, 47, INK, BG(0), BG(2), BG(3), GLINT);
    }

    // Шесть эмблем с сохранением парности мастей и благородного металла Короны.
    for (const cell of CELL_BOUNDS) {
      const ox = cell.x0 + Math.floor((cell.x1 - cell.x0 + 1 - EMBLEM_BOARD_SIZE) / 2);
      const oy = cell.y0 + Math.floor((cell.y1 - cell.y0 + 1 - EMBLEM_BOARD_SIZE) / 2);
      drawEmblem(image, CROWN_ANCHOR_SPRITES[cell.symbol].board, ox, oy, skinSymbolRoles(cell.symbol, rarity));
    }

    return image;
  };

  return { kind: 'crown-anchor-board', seed, rarity, name, traits, render };
}

type DieTexture = 'plain' | 'speckle' | 'marble' | 'split' | 'stripes' | 'gradient' | 'stars' | 'facets';

const DIE_TEXTURES: Record<SkinRarity, DieTexture[]> = {
  common: ['plain', 'speckle', 'gradient'],
  rare: ['speckle', 'marble', 'split', 'stripes', 'gradient'],
  epic: ['marble', 'stars', 'facets', 'split'],
};

const DIE_STYLE_NAME: Record<DieTexture, string> = {
  plain: 'Plain',
  speckle: 'Speckled',
  marble: 'Marble',
  split: 'Yin-Yang',
  stripes: 'Striped',
  gradient: 'Gradient',
  stars: 'Starry',
  facets: 'Faceted',
};

/** Сгенерировать скин кубиков «Корона и Якорь» (6 граней 21×21) по (seed, rarity). */
export function generateCrownAnchorDice(seed: number, rarity: SkinRarity): GeneratedCrownAnchorDice {
  const rng = createRng(seed ^ 0x4b1e7d53 ^ (rarity === 'epic' ? 2 << 28 : rarity === 'rare' ? 1 << 28 : 0));
  const palette = pickPalette(rng, rarity, 4, 3, 0.22);
  const texture = rng.pick(DIE_TEXTURES[rarity]);
  const stripeStep = rng.pick([3, 4]);
  const splitDir = rng.pick([1, -1]);
  const metalEdge = rarity === 'epic';

  const faceMid = palette.base[2]!;
  const priHue = palette.hue + rng.pick([160, 180, 200]);
  const secHue = priHue + rng.pick([120, 145, 220]);
  const priRamp = readableRamp(faceMid, priHue, rarity === 'common' ? 0.56 : 0.76);
  const secRamp = readableRamp(faceMid, secHue, rarity === 'common' ? 0.45 : 0.66);
  const darkFace = contrast(faceMid, '#ffffff') > contrast(faceMid, '#000000');

  const colors = [
    '', // 0
    ...palette.base, // 1..4
    ...priRamp, // 5..7
    ...secRamp, // 8..10
    ...palette.metal, // 11..13
    darkFace ? '#090a10' : palette.outline, // 14
    palette.sparkle, // 15
  ];

  const faceTone = (x: number, y: number): number => {
    const light = 1 - (x + y) / (CROWN_ANCHOR_DIE_SIZE * 2);
    switch (texture) {
      case 'plain':
        return BG(2);
      case 'gradient':
        return BG(1 + ditherTone(light, 3, x, y));
      case 'speckle':
        return pixelNoise(x, y, seed) > 0.94 ? (rarity === 'common' ? BG(1) : BG(3)) : BG(2);
      case 'marble': {
        const v = Math.abs(Math.sin((x + y) * 0.35 + fbm(x, y, 6, seed) * 6));
        return v < 0.14 ? BG(3) : v < 0.32 ? BG(1) : BG(2);
      }
      case 'split':
        return (splitDir > 0 ? x + y : x - y + CROWN_ANCHOR_DIE_SIZE) < CROWN_ANCHOR_DIE_SIZE ? BG(3) : BG(1);
      case 'stripes':
        return Math.floor((x + y) / stripeStep) % 2 ? BG(2) : BG(1);
      case 'stars':
        return pixelNoise(x, y, seed) > 0.96 ? GLINT : BG(ditherTone(light * 0.7, 3, x, y));
      case 'facets': {
        const d = Math.abs(x - 10) + Math.abs(y - 10);
        return BG(3 - Math.min(3, Math.floor(d / 4)));
      }
    }
  };

  const render = (face = 1): PixelImage => {
    const idx = (((face - 1) % 6) + 6) % 6;
    const symbol = CROWN_ANCHOR_SYMBOLS[idx]!;
    const image = createImage(CROWN_ANCHOR_DIE_SIZE, CROWN_ANCHOR_DIE_SIZE, colors);
    const last = CROWN_ANCHOR_DIE_SIZE - 1;

    for (let y = 0; y < CROWN_ANCHOR_DIE_SIZE; y++) {
      for (let x = 0; x < CROWN_ANCHOR_DIE_SIZE; x++) {
        const corner = (x === 0 || x === last) && (y === 0 || y === last);
        if (corner) continue;
        const edge = x === 0 || y === 0 || x === last || y === last;
        const innerCorner = (x === 1 || x === last - 1) && (y === 1 || y === last - 1);
        if (edge || innerCorner) {
          setPixel(image, x, y, metalEdge ? (x + y < CROWN_ANCHOR_DIE_SIZE ? MET(2) : MET(0)) : INK);
          continue;
        }
        let color = faceTone(x, y);
        if (y === 1 || x === 1) color = metalEdge ? MET(1) : BG(3);
        else if (y === last - 1 || x === last - 1) color = metalEdge ? MET(0) : BG(0);
        setPixel(image, x, y, color);
      }
    }

    if (metalEdge) {
      for (const [x, y] of [
        [1, 1],
        [last - 1, 1],
        [1, last - 1],
        [last - 1, last - 1],
      ] as const) {
        setPixel(image, x, y, INK);
      }
    }

    const offset = Math.floor((CROWN_ANCHOR_DIE_SIZE - EMBLEM_DICE_SIZE) / 2);
    drawEmblem(image, CROWN_ANCHOR_SPRITES[symbol].dice, offset, offset, skinSymbolRoles(symbol, rarity));
    return image;
  };

  const styleName = DIE_STYLE_NAME[texture];
  const unnamed = styleName === 'Plain' || styleName === 'Gradient';
  const name = [palette.name, unnamed ? null : styleName, 'Crown Dice'].filter(Boolean).join(' ');
  const edgeName = metalEdge ? (palette.metalName === 'gold' ? 'Gold' : 'Silver') : null;
  const traits: CrownAnchorSkinTrait[] = [
    { trait: 'Quality', value: QUALITY[rarity] },
    { trait: 'Color', value: palette.name },
    { trait: 'Texture', value: styleName },
    ...(edgeName ? [{ trait: 'Edge', value: edgeName }] : []),
  ];

  return {
    kind: 'crown-anchor-dice',
    seed,
    rarity,
    name,
    traits,
    render,
    renderSheet: () => packCrownAnchorDiceSheet([1, 2, 3, 4, 5, 6].map((f) => render(f))),
  };
}
