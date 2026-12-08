import { LUDO_FINISH_POS, LUDO_PIECES, type LudoSlot, type LudoState, type PlayerView } from '@gamedeck/shared';
import { useState } from 'react';
import {
  LUDO_PALETTE,
  LUDO_STAIR_COORDS,
  LUDO_TRACK_COORDS,
  LUDO_YARD_SPOTS,
  ludoPiecePoint,
  ludoTargetPoint,
} from './view';

interface Props {
  state: LudoState;
  players: PlayerView[];
  myId: string;
  canPick: boolean;
  onPickPiece: (piece: number) => void;
}

const SLOTS: readonly LudoSlot[] = [0, 1, 2, 3];

/** Угловые конюшни 6×6: [x, y] в координатах 0..15 и угол для подписи имени игрока. */
const YARD_RECTS: Record<LudoSlot, { x: number; y: number; labelX: number; labelY: number }> = {
  0: { x: 0, y: 9, labelX: 3, labelY: 14.55 },
  1: { x: 9, y: 9, labelX: 12, labelY: 14.55 },
  2: { x: 9, y: 0, labelX: 12, labelY: 0.72 },
  3: { x: 0, y: 0, labelX: 3, labelY: 0.72 },
};

/** Стартовые клетки с двойными стрелками (>>, ^^, <<, vv), как на деревянной доске с фото. */
const START_CHEVRONS: ReadonlyArray<{ slot: LudoSlot; row: number; col: number; angle: number }> = [
  { slot: 0, row: 8, col: 0, angle: 0 }, // >> вправо
  { slot: 1, row: 14, col: 8, angle: -90 }, // ^^ вверх
  { slot: 2, row: 6, col: 14, angle: 180 }, // << влево
  { slot: 3, row: 0, col: 6, angle: 90 }, // vv вниз
];

/** Позиции деревянных зубцов по периметру рамки (16 делений на сторону). */
const FRAME_NOTCHES = Array.from({ length: 16 }, (_, i) => i * (15 / 16));

/** Силуэт деревянной фигурки коня (вид в профиль + круглая подставка). */
function HorseToken({
  x,
  y,
  slot,
  movable,
  selected,
  label,
  onClick,
  onHover,
}: {
  x: number;
  y: number;
  slot: LudoSlot;
  movable: boolean;
  selected: boolean;
  label: string;
  onClick?: () => void;
  onHover?: (over: boolean) => void;
}) {
  const p = LUDO_PALETTE[slot];
  return (
    <g
      className={['ludo-horse', movable && 'ludo-horse--movable', selected && 'ludo-horse--selected']
        .filter(Boolean)
        .join(' ')}
      style={{ transform: `translate(${x}px, ${y}px)` }}
      role={movable ? 'button' : undefined}
      tabIndex={movable ? 0 : undefined}
      aria-label={label}
      onClick={movable ? onClick : undefined}
      onMouseEnter={movable ? () => onHover?.(true) : undefined}
      onMouseLeave={movable ? () => onHover?.(false) : undefined}
      onFocus={movable ? () => onHover?.(true) : undefined}
      onBlur={movable ? () => onHover?.(false) : undefined}
      onKeyDown={
        movable
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick?.();
              }
            }
          : undefined
      }
    >
      {/* Расширенная зона касания для мобильных экранов */}
      {movable && <circle r="0.86" fill="transparent" />}
      {movable && <circle className="ludo-horse-halo" r="0.56" fill="none" stroke="#ffe074" strokeWidth="0.11" />}
      <g className="ludo-horse-body">
        {/* Мягкая тень на доску */}
        <ellipse cx="0.04" cy="0.33" rx="0.38" ry="0.16" fill="rgba(25, 16, 8, 0.36)" />
        {/* Деревянная подставка фигурки */}
        <ellipse cx="0" cy="0.24" rx="0.36" ry="0.16" fill={p.horseShade} />
        <ellipse cx="0" cy="0.2" rx="0.34" ry="0.14" fill={p.horse} stroke={p.ring} strokeWidth="0.035" />
        {/* Силуэт головы и шеи коня */}
        <path
          d="M -0.22 0.22
             C -0.24 0.02, -0.24 -0.18, -0.14 -0.34
             L -0.16 -0.46
             L -0.04 -0.38
             C 0.06 -0.4, 0.16 -0.34, 0.24 -0.22
             L 0.31 -0.1
             C 0.33 -0.05, 0.28 0.01, 0.22 -0.01
             L 0.1 -0.05
             C 0.08 0.03, 0.14 0.12, 0.22 0.22
             Z"
          fill={p.horse}
          stroke={p.horseShade}
          strokeWidth="0.045"
          strokeLinejoin="round"
        />
        {/* Блик на гребне гривы */}
        <path
          d="M -0.15 -0.31 C -0.18 -0.16, -0.18 0.02, -0.14 0.16"
          fill="none"
          stroke={p.horseHighlight}
          strokeWidth="0.06"
          strokeLinecap="round"
        />
        {/* Глаз */}
        <circle cx="0.11" cy="-0.22" r="0.035" fill={p.horseShade} />
      </g>
    </g>
  );
}

/**
 * Деревянная доска 15×15 «Лудо» (Cờ Cá Ngựa):
 * зубчатая кленовая рамка, 4 окрашенные конюшни с круглыми постаментами,
 * 56 клеток внешнего круга со стрелками старта, 4 шестиступенчатые лестницы с золотым ромбом и центр-финиш.
 */
export function LudoBoard({ state, players, myId, canPick, onPickPiece }: Props) {
  const [hoveredPiece, setHoveredPiece] = useState<number | null>(null);

  const playerBySlot = new Map<LudoSlot, PlayerView>();
  for (const id of state.order) {
    const slot = state.slots[id];
    const player = players.find((p) => p.id === id);
    if (slot !== undefined && player) playerBySlot.set(slot, player);
  }

  const activeSlot = state.turnId ? state.slots[state.turnId] : undefined;
  const mySlot = state.slots[myId];

  // Если доступен ровно один ход или наведён курсор/фокус — подсвечиваем клетку, куда встанет конь.
  const previewPiece =
    canPick && mySlot !== undefined
      ? hoveredPiece !== null && state.legalPieces.includes(hoveredPiece)
        ? hoveredPiece
        : state.legalPieces.length === 1
          ? state.legalPieces[0]!
          : null
      : null;
  const previewPoint =
    previewPiece !== null && mySlot !== undefined && state.die !== null
      ? ludoTargetPoint(mySlot, previewPiece, state.pieces[myId]![previewPiece]!, state.die)
      : null;

  return (
    <div className="ludo-board-wrap">
      <svg className="ludo-board-svg" viewBox="-0.82 -0.82 16.64 16.64" role="img" aria-label="Ludo board">
        <defs>
          <linearGradient id="ludo-wood-frame" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#e5cca9" />
            <stop offset="50%" stopColor="#d4b389" />
            <stop offset="100%" stopColor="#bf996d" />
          </linearGradient>
          <linearGradient id="ludo-birch" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f3ead8" />
            <stop offset="100%" stopColor="#e6d9c1" />
          </linearGradient>
        </defs>

        {/* Наружная кленовая рамка с рельефными зубцами, как на доске с фото */}
        <rect
          x="-0.82"
          y="-0.82"
          width="16.64"
          height="16.64"
          rx="0.48"
          fill="url(#ludo-wood-frame)"
          stroke="#8c6943"
          strokeWidth="0.08"
        />
        <g stroke="#a27d52" strokeWidth="0.045" opacity="0.72">
          {FRAME_NOTCHES.map((pos, i) => (
            <g key={i}>
              <line x1={pos} y1="-0.82" x2={pos} y2="-0.08" />
              <line x1={pos} y1="15.08" x2={pos} y2="15.82" />
              <line x1="-0.82" y1={pos} x2="-0.08" y2={pos} />
              <line x1="15.08" y1={pos} x2="15.82" y2={pos} />
            </g>
          ))}
        </g>

        {/* Внутреннее основание поля 15×15 */}
        <rect x="0" y="0" width="15" height="15" fill="url(#ludo-birch)" stroke="#6d563d" strokeWidth="0.09" />

        {/* 4 угловые конюшни 6×6 */}
        {SLOTS.map((slot) => {
          const rect = YARD_RECTS[slot];
          const palette = LUDO_PALETTE[slot];
          const owner = playerBySlot.get(slot);
          const isActive = activeSlot === slot;
          const isMe = owner?.id === myId;
          const finishedCount = owner ? state.pieces[owner.id]!.filter((p) => p === LUDO_FINISH_POS).length : 0;
          const isOut = owner ? !state.active.includes(owner.id) : false;

          return (
            <g key={slot} opacity={owner && !isOut ? 1 : 0.72}>
              <rect
                x={rect.x}
                y={rect.y}
                width="6"
                height="6"
                fill={palette.yard}
                stroke={isActive ? '#ffe074' : '#5e4b38'}
                strokeWidth={isActive ? '0.16' : '0.07'}
              />
              {/* Тонкая текстура дерева на морилке */}
              <rect
                x={rect.x + 0.14}
                y={rect.y + 0.14}
                width="5.72"
                height="5.72"
                fill="none"
                stroke={palette.yardShade}
                strokeWidth="0.05"
                opacity="0.55"
              />
              {/* 4 круглых постамента под коней */}
              {LUDO_YARD_SPOTS[slot].map(([r, c], idx) => (
                <g key={idx}>
                  <circle cx={c} cy={r} r="0.62" fill={palette.yardShade} opacity="0.34" />
                  <circle cx={c} cy={r} r="0.52" fill="none" stroke={palette.ring} strokeWidth="0.075" opacity="0.88" />
                </g>
              ))}
              {/* Имя игрока и счётчик финишировавших лошадок внутри его конюшни */}
              {owner && (
                <g>
                  <rect
                    x={rect.x + 0.45}
                    y={rect.labelY - 0.36}
                    width="5.1"
                    height="0.62"
                    rx="0.22"
                    fill="rgba(22, 18, 14, 0.58)"
                    stroke={isActive ? '#ffe074' : isMe ? 'rgba(255, 224, 116, 0.5)' : 'transparent'}
                    strokeWidth="0.045"
                  />
                  <text
                    x={rect.labelX}
                    y={rect.labelY + 0.08}
                    textAnchor="middle"
                    fill="#fbf6eb"
                    fontSize="0.4"
                    fontWeight="700"
                    style={{ userSelect: 'none' }}
                  >
                    {owner.name.length > 10 ? `${owner.name.slice(0, 9)}…` : owner.name}
                    {finishedCount > 0 ? ` · ${finishedCount}/4` : ''}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {/* 56 клеток внешнего круга */}
        {LUDO_TRACK_COORDS.map(([row, col], idx) => (
          <rect
            key={idx}
            x={col}
            y={row}
            width="1"
            height="1"
            fill={idx % 2 === 0 ? '#f1e7d4' : '#eadec6'}
            stroke="#7e674d"
            strokeWidth="0.055"
          />
        ))}

        {/* Двойные стартовые стрелки (>>, ^^, <<, vv) */}
        {START_CHEVRONS.map(({ slot, row, col, angle }) => {
          const cx = col + 0.5;
          const cy = row + 0.5;
          return (
            <g key={slot} transform={`translate(${cx}, ${cy}) rotate(${angle})`}>
              <path
                d="M -0.22 -0.22 L 0.02 0 L -0.22 0.22 M 0.04 -0.22 L 0.28 0 L 0.04 0.22"
                fill="none"
                stroke={LUDO_PALETTE[slot].chevron}
                strokeWidth="0.11"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          );
        })}

        {/* 4 шестиступенчатые домашние лестницы */}
        {SLOTS.map((slot) => {
          const palette = LUDO_PALETTE[slot];
          return LUDO_STAIR_COORDS[slot].map(([row, col], stepIdx) => {
            const isTop = stepIdx === 5;
            return (
              <g key={`${slot}-${stepIdx}`}>
                <rect
                  x={col}
                  y={row}
                  width="1"
                  height="1"
                  fill={isTop ? palette.stairTop : palette.stair}
                  stroke="#5d4a36"
                  strokeWidth="0.06"
                />
                {/* Светлая грань ступеньки для ощущения подъёма к центру */}
                <rect
                  x={col + 0.07}
                  y={row + 0.07}
                  width="0.86"
                  height="0.86"
                  fill="none"
                  stroke="rgba(255,255,255,0.22)"
                  strokeWidth="0.04"
                />
                {/* Золотой ромб на 6-й ступени перед центром, как на фото */}
                {isTop && (
                  <polygon
                    points={`${col + 0.5},${row + 0.34} ${col + 0.66},${row + 0.5} ${col + 0.5},${row + 0.66} ${col + 0.34},${row + 0.5}`}
                    fill="#f0cc85"
                    stroke="#7a5b28"
                    strokeWidth="0.03"
                  />
                )}
              </g>
            );
          });
        })}

        {/* Центральный квадрат финиша (7,7), разделённый на 4 цветных треугольника */}
        <g stroke="#5d4a36" strokeWidth="0.055">
          <polygon points="7,7 7.5,7.5 7,8" fill={LUDO_PALETTE[0].stairTop} />
          <polygon points="7,8 7.5,7.5 8,8" fill={LUDO_PALETTE[1].stairTop} />
          <polygon points="8,7 7.5,7.5 8,8" fill={LUDO_PALETTE[2].stairTop} />
          <polygon points="7,7 7.5,7.5 8,7" fill={LUDO_PALETTE[3].stairTop} />
        </g>

        {/* Счётчик финишировавших коней прямо в цветных треугольниках центра */}
        {SLOTS.map((slot) => {
          const owner = playerBySlot.get(slot);
          if (!owner) return null;
          const count = state.pieces[owner.id]!.filter((p) => p === LUDO_FINISH_POS).length;
          if (count === 0) return null;
          const [cx, cy] = ludoPiecePoint(slot, 0, LUDO_FINISH_POS);
          return (
            <text
              key={`fin-${slot}`}
              x={cx}
              y={cy + 0.13}
              textAnchor="middle"
              fill="#fff"
              fontSize="0.34"
              fontWeight="800"
              stroke="rgba(0,0,0,0.5)"
              strokeWidth="0.04"
              paintOrder="stroke"
              style={{ userSelect: 'none' }}
            >
              {count}
            </text>
          );
        })}

        {/* Подсветка клетки назначения выбранного коня */}
        {previewPoint && (
          <g className="ludo-target" style={{ transform: `translate(${previewPoint[0]}px, ${previewPoint[1]}px)` }}>
            <circle
              r="0.38"
              fill="rgba(255, 224, 116, 0.28)"
              stroke="#ffe074"
              strokeWidth="0.09"
              strokeDasharray="0.16 0.1"
            />
          </g>
        )}

        {/* Фигурки коней на поле (неподвижные сначала, ходящие сверху — чтобы клик всегда попадал в своего коня) */}
        {state.active
          .flatMap((playerId) => {
            const slot = state.slots[playerId]!;
            const list = state.pieces[playerId]!;
            const isMine = playerId === myId;
            const pieces: Array<{ pieceIdx: number; pos: number; movable: boolean }> = [];
            for (let i = 0; i < LUDO_PIECES; i++) {
              const pos = list[i]!;
              if (pos === LUDO_FINISH_POS) continue;
              pieces.push({ pieceIdx: i, pos, movable: canPick && isMine && state.legalPieces.includes(i) });
            }
            return pieces.map((item) => ({ ...item, playerId, slot }));
          })
          .sort((a, b) => Number(a.movable) - Number(b.movable))
          .map(({ playerId, slot, pieceIdx, pos, movable }) => {
            const [x, y] = ludoPiecePoint(slot, pieceIdx, pos);
            return (
              <HorseToken
                key={`${playerId}-${pieceIdx}`}
                x={x}
                y={y}
                slot={slot}
                movable={movable}
                selected={previewPiece === pieceIdx && movable}
                label={`Horse ${pieceIdx + 1}`}
                onClick={() => onPickPiece(pieceIdx)}
                onHover={(over) => setHoveredPiece(over ? pieceIdx : null)}
              />
            );
          })}
      </svg>
    </div>
  );
}
