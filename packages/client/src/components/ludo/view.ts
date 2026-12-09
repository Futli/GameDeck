import {
  LUDO_FINISH_POS,
  LUDO_TRACK_LENGTH,
  ludoTrackIndex,
  type LudoSlot,
  type LudoState,
  type RoomView,
} from '@gamedeck/shared';

/** Состояние «Лудо», если в комнате сейчас открыта эта игра. */
export const ludoView = (room: RoomView): LudoState | undefined =>
  room.game?.gameId === 'ludo' ? (room.game.state as LudoState) : undefined;

/**
 * 56 клеток внешнего круга на доске 15×15 (против часовой стрелки), точно по схеме Cờ Cá Ngựa:
 * 0 — старт розового (8,0), 14 — оливкового (14,8), 28 — синего (6,14), 42 — янтарного (0,6).
 */
export const LUDO_TRACK_COORDS: readonly [number, number][] = [
  // Розовый сектор (низ-лево -> вниз по левому краю нижней ветви)
  [8, 0],
  [8, 1],
  [8, 2],
  [8, 3],
  [8, 4],
  [8, 5],
  [8, 6],
  [9, 6],
  [10, 6],
  [11, 6],
  [12, 6],
  [13, 6],
  [14, 6],
  [14, 7],
  // Оливковый сектор (низ-право -> вверх, затем вправо)
  [14, 8],
  [13, 8],
  [12, 8],
  [11, 8],
  [10, 8],
  [9, 8],
  [8, 8],
  [8, 9],
  [8, 10],
  [8, 11],
  [8, 12],
  [8, 13],
  [8, 14],
  [7, 14],
  // Синий сектор (верх-право -> влево, затем вверх)
  [6, 14],
  [6, 13],
  [6, 12],
  [6, 11],
  [6, 10],
  [6, 9],
  [6, 8],
  [5, 8],
  [4, 8],
  [3, 8],
  [2, 8],
  [1, 8],
  [0, 8],
  [0, 7],
  // Янтарный сектор (верх-лево -> вниз, затем влево)
  [0, 6],
  [1, 6],
  [2, 6],
  [3, 6],
  [4, 6],
  [5, 6],
  [6, 6],
  [6, 5],
  [6, 4],
  [6, 3],
  [6, 2],
  [6, 1],
  [6, 0],
  [7, 0],
];

/** 6 ступеней домашней лестницы каждого угла (от внешнего края к центру). */
export const LUDO_STAIR_COORDS: Record<LudoSlot, readonly [number, number][]> = {
  0: [
    [7, 1],
    [7, 2],
    [7, 3],
    [7, 4],
    [7, 5],
    [7, 6],
  ],
  1: [
    [13, 7],
    [12, 7],
    [11, 7],
    [10, 7],
    [9, 7],
    [8, 7],
  ],
  2: [
    [7, 13],
    [7, 12],
    [7, 11],
    [7, 10],
    [7, 9],
    [7, 8],
  ],
  3: [
    [1, 7],
    [2, 7],
    [3, 7],
    [4, 7],
    [5, 7],
    [6, 7],
  ],
};

/** Координаты 4 постаментов в конюшне каждого угла (в системе 0..15, центры кругов). */
export const LUDO_YARD_SPOTS: Record<LudoSlot, readonly [number, number][]> = {
  0: [
    [10.9, 1.9],
    [10.9, 4.1],
    [13.1, 1.9],
    [13.1, 4.1],
  ],
  1: [
    [10.9, 10.9],
    [10.9, 13.1],
    [13.1, 10.9],
    [13.1, 13.1],
  ],
  2: [
    [1.9, 10.9],
    [1.9, 13.1],
    [4.1, 10.9],
    [4.1, 13.1],
  ],
  3: [
    [1.9, 1.9],
    [1.9, 4.1],
    [4.1, 1.9],
    [4.1, 4.1],
  ],
};

/** Координаты центрального треугольника финиша для каждого угла. */
const FINISH_CENTERS: Record<LudoSlot, [number, number]> = {
  0: [7.5, 7.22],
  1: [7.78, 7.5],
  2: [7.5, 7.78],
  3: [7.22, 7.5],
};

export interface LudoSlotPalette {
  yard: string;
  yardShade: string;
  stair: string;
  stairTop: string;
  horse: string;
  horseShade: string;
  horseHighlight: string;
  ring: string;
  chevron: string;
  badgeBg: string;
}

/** Палитра деревянной доски с фото: приглушённые морилки и тонированные деревянные фигурки коней. */
export const LUDO_PALETTE: Record<LudoSlot, LudoSlotPalette> = {
  0: {
    yard: '#d67e8b',
    yardShade: '#b86270',
    stair: '#d67e8b',
    stairTop: '#e3939f',
    horse: '#934433',
    horseShade: '#5d261a',
    horseHighlight: '#c7705b',
    ring: '#f2c9b8',
    chevron: '#b64f61',
    badgeBg: '#934433',
  },
  1: {
    yard: '#6c7269',
    yardShade: '#525850',
    stair: '#6c7269',
    stairTop: '#81887d',
    horse: '#8e9a87',
    horseShade: '#4f594a',
    horseHighlight: '#bcc8b4',
    ring: '#d9ba91',
    chevron: '#575e54',
    badgeBg: '#4f594a',
  },
  2: {
    yard: '#7c869e',
    yardShade: '#5d6780',
    stair: '#7c869e',
    stairTop: '#949eb6',
    horse: '#7e8899',
    horseShade: '#495261',
    horseHighlight: '#b2bccd',
    ring: '#d9ba91',
    chevron: '#596581',
    badgeBg: '#4f5b75',
  },
  3: {
    yard: '#d9965d',
    yardShade: '#ba7740',
    stair: '#d9965d',
    stairTop: '#e7ad7a',
    horse: '#baa78a',
    horseShade: '#79684f',
    horseHighlight: '#e2d4be',
    ring: '#f2d9b8',
    chevron: '#bd763a',
    badgeBg: '#a66530',
  },
};

/** Координаты [x, y] (в системе 0..15) для лошадки по её позиции (-1..62). */
export function ludoPiecePoint(slot: LudoSlot, pieceIndex: number, pos: number): [number, number] {
  if (pos < 0) {
    const [row, col] = LUDO_YARD_SPOTS[slot][pieceIndex]!;
    return [col, row];
  }
  if (pos < LUDO_TRACK_LENGTH) {
    const trackIdx = ludoTrackIndex(slot, pos)!;
    const [row, col] = LUDO_TRACK_COORDS[trackIdx]!;
    return [col + 0.5, row + 0.5];
  }
  if (pos < LUDO_FINISH_POS) {
    const [row, col] = LUDO_STAIR_COORDS[slot][pos - LUDO_TRACK_LENGTH]!;
    return [col + 0.5, row + 0.5];
  }
  const [row, col] = FINISH_CENTERS[slot];
  return [col, row];
}

/** Целевая точка хода лошадки (для подсветки клетки назначения при выборе). */
export function ludoTargetPoint(slot: LudoSlot, pieceIndex: number, pos: number, die: number): [number, number] | null {
  if (pos === LUDO_FINISH_POS) return null;
  const target = pos === -1 ? 0 : pos + die;
  if (target > LUDO_FINISH_POS) return null;
  return ludoPiecePoint(slot, pieceIndex, target);
}
