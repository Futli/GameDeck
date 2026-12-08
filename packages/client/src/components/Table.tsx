import type React from 'react';
import { PLAYER_COLOR_HEX, type DiceHighState, type MatchRecord, type RoomView } from '@gamedeck/shared';
import { isSidePosition, seatLayout, tableSize } from '../lib/table';
import { skinImageUrl } from '../lib/skins';
import { useT } from '../i18n';
import { Avatar } from './Avatar';
import { CrownAnchorCenter } from './crown-anchor/CrownAnchorCenter';
import { CrownAnchorMat } from './crown-anchor/CrownAnchorMat';
import { crownAnchorView } from './crown-anchor/view';
import { gameTitle } from './GamePicker';
import { Die } from './Die';
import { PerudoCenter } from './perudo/PerudoCenter';
import { PerudoMat } from './perudo/PerudoMat';
import { perudoView } from './perudo/view';

interface Props {
  room: RoomView;
  myId: string;
  lastMatch: MatchRecord | null;
  onKick?: (playerId: string) => void;
}

/** Броски, которые показываем на ковриках: текущего раунда, а если он пуст — прошлого. */
function visibleRolls(state: DiceHighState | undefined): Record<string, number> {
  if (!state) return {};
  if (Object.keys(state.rolls).length > 0) return state.rolls;
  return state.history.at(-1)?.rolls ?? {};
}

/**
 * Стол под число игроков: пустых мест нет, раскладка и размер стола зависят от того,
 * сколько людей в комнате (`lib/table.ts`). Свой коврик всегда снизу. Центр стола — информация о партии.
 */
export function Table({ room, myId, lastMatch, onKick }: Props) {
  const t = useT();
  const game = room.game;
  // У каждой игры своё состояние: стол знает, как нарисовать коврик и центр для каждой.
  const state = game?.gameId === 'dice-high' ? (game.state as DiceHighState) : undefined;
  const perudo = perudoView(room);
  const crownAnchor = crownAnchorView(room);
  const rolls = visibleRolls(state);
  const myDiceSkin = room.players.find((p) => p.id === myId)?.skins.dice;
  const nameOf = (id: string | null) => room.players.find((p) => p.id === id)?.name ?? '—';

  return (
    <div className={`table table--${tableSize(room.players.length)}`}>
      {seatLayout(room.players, myId).map(({ player, position }) => {
        const side = isSidePosition(position) && 'seat--side';

        const isTurn = game?.currentPlayerId === player.id;
        const isWinner = game?.winnerId === player.id;
        const out =
          room.status === 'playing' &&
          ((state && !state.contenders.includes(player.id)) || (perudo && (perudo.hands[player.id]?.count ?? 0) === 0));
        const change = lastMatch?.players.find((p) => p.playerId === player.id);
        const delta = change ? change.ratingAfter - change.ratingBefore : null;

        return (
          <div
            key={player.id}
            className={[
              'seat',
              `seat--${position}`,
              side,
              isTurn && 'seat--turn',
              isWinner && 'seat--winner',
              out && 'seat--out',
              !player.connected && 'seat--offline',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            <div
              className={player.skins.mat ? 'mat mat--skin' : 'mat'}
              style={
                {
                  '--light': PLAYER_COLOR_HEX[player.color].light,
                  '--main': PLAYER_COLOR_HEX[player.color].main,
                  '--shade': PLAYER_COLOR_HEX[player.color].shade,
                  // Сгенерированный коврик — картинкой; на боковых местах он повёрнут вдоль края.
                  backgroundImage: player.skins.mat
                    ? `url(${skinImageUrl(player.skins.mat, { playerColor: PLAYER_COLOR_HEX[player.color].main, rotated: !!side })})`
                    : undefined,
                } as React.CSSProperties
              }
            >
              {rolls[player.id] !== undefined && (
                <Die value={rolls[player.id]!} style={player.dice} skin={player.skins.dice} />
              )}
              {perudo && room.status !== 'lobby' && <PerudoMat view={perudo} player={player} myId={myId} />}
              {crownAnchor && room.status !== 'lobby' && <CrownAnchorMat view={crownAnchor} player={player} />}
            </div>
            <div className="seat-name">
              {player.avatarUrl && <Avatar url={player.avatarUrl} name={player.name} />}
              {player.isHost && <span title={t.table.host}>♛ </span>}
              {player.name}
              {player.id === myId && <span className="muted"> {t.table.you}</span>}
              {delta !== null && (
                <span className={delta >= 0 ? 'delta up' : 'delta down'}>
                  {' '}
                  {delta >= 0 ? '+' : ''}
                  {delta}
                </span>
              )}
              {change && change.coins !== 0 && (
                <span className={change.coins > 0 ? 'delta up' : 'delta down'}>
                  {' '}
                  {change.coins > 0 ? '+' : ''}
                  {t.table.coins(change.coins)}
                </span>
              )}
            </div>
            {onKick && player.id !== myId && (
              <button className="kick" onClick={() => onKick(player.id)} title={t.table.kick}>
                ✕
              </button>
            )}
          </div>
        );
      })}

      <div className="table-center">
        <div className="game-title">{gameTitle(room.settings.gameId, t)}</div>
        {room.status === 'lobby' && (
          <div className="muted">{t.table.waiting(room.players.length, room.settings.maxPlayers)}</div>
        )}
        {room.status === 'playing' && game && !state && !perudo && !crownAnchor && (
          <div className="muted">{t.table.notReady}</div>
        )}
        {room.status !== 'lobby' && perudo && <PerudoCenter view={perudo} nameOf={nameOf} />}
        {room.status !== 'lobby' && crownAnchor && (
          <CrownAnchorCenter view={crownAnchor} diceSkin={myDiceSkin} nameOf={nameOf} />
        )}
        {room.status === 'playing' && state && (
          <>
            {state.round > 1 && <div className="round">{t.table.reroll(state.round)}</div>}
            <div>
              {t.table.turn} <b>{nameOf(game!.currentPlayerId)}</b>
            </div>
          </>
        )}
        {room.status === 'finished' && game && !crownAnchor && (
          <div className="winner">
            🏆 <b>{nameOf(game.winnerId)}</b>
          </div>
        )}
        {room.settings.stake > 0 && room.settings.gameId !== 'crown-anchor' && (
          <div className="muted">{t.table.stake(room.settings.stake)}</div>
        )}
      </div>
    </div>
  );
}
