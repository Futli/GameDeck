import { ROOM_TIMEOUTS, games, type MatchRecord, type RoomView } from '@gamedeck/shared';
import { useState } from 'react';
import { useT } from '../../i18n';
import { api } from '../../lib/socket';
import { Avatar } from '../Avatar';
import { crownAnchorView } from '../crown-anchor/view';
import { TimerBar } from '../TimerBar';
import { Sheet } from './Sheet';

const ignore = () => {};

/** Итог партии для меня: победа или поражение, сколько монет. */
function Outcome({ room, myId, lastMatch }: { room: RoomView; myId: string; lastMatch: MatchRecord | null }) {
  const t = useT();
  const ca = crownAnchorView(room);
  const coins = lastMatch?.players.find((p) => p.playerId === myId)?.coins ?? ca?.results[myId]?.net ?? 0;

  if (ca) {
    const myRes = ca.results[myId];
    const staked = myRes?.staked ?? 0;
    const won = coins > 0;
    const lost = coins < 0;
    const nameOf = (id: string) => room.players.find((p) => p.id === id)?.name ?? t.flow.someone;
    const otherEntries = Object.entries(ca.results)
      .filter(([id]) => id !== myId)
      .sort(([, a], [, b]) => b.net - a.net);

    const headline =
      staked === 0 && coins === 0
        ? t.crownAnchor.outcomeNoBet
        : won
          ? t.crownAnchor.outcomeWin(coins)
          : lost
            ? t.crownAnchor.outcomeLose(Math.abs(coins))
            : t.crownAnchor.outcomePush;

    return (
      <div className={won ? 'outcome outcome--win' : 'outcome outcome--lose'}>
        <div className="outcome-icon" aria-hidden>
          {won ? '🏆' : '🎲'}
        </div>
        <div className="outcome-text">{headline}</div>
        {otherEntries.length > 0 && (
          <div className="ca-modal-others">
            {otherEntries.map(([id, res]) => {
              const name = nameOf(id);
              const line =
                res.staked === 0
                  ? t.crownAnchor.playerNoBet(name)
                  : res.net > 0
                    ? t.crownAnchor.playerWon(name, res.net)
                    : res.net < 0
                      ? t.crownAnchor.playerLost(name, Math.abs(res.net))
                      : t.crownAnchor.playerPush(name);
              return (
                <div
                  key={id}
                  className={
                    res.net > 0
                      ? 'ca-result-line ca-result-line--win'
                      : res.net < 0
                        ? 'ca-result-line ca-result-line--lose'
                        : 'ca-result-line muted'
                  }
                >
                  {line}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  const winnerId = room.game?.winnerId;
  const winner = room.players.find((p) => p.id === winnerId);
  const won = winnerId === myId;
  return (
    <div className={won ? 'outcome outcome--win' : 'outcome outcome--lose'}>
      <div className="outcome-icon" aria-hidden>
        {won ? '🏆' : '🎲'}
      </div>
      <div className="outcome-text">{won ? t.flow.win : t.flow.winner(winner?.name ?? t.flow.someone)}</div>
      {coins !== 0 && (
        <div className={coins > 0 ? 'delta up' : 'delta down'}>
          {coins > 0 ? '+' : ''}
          {t.table.coins(coins)}
        </div>
      )}
    </div>
  );
}

/** Ставку следующей партии меняет хост. Все подтверждают заново. */
function StakeEditor({ stake }: { stake: number }) {
  const t = useT();
  const [value, setValue] = useState(String(stake));
  const next = Number(value);
  const valid = value !== '' && Number.isInteger(next) && next >= 0;
  return (
    <form
      className="stake-editor"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && next !== stake) void api.updateSettings({ stake: next }).catch(ignore);
      }}
    >
      <span>{t.flow.stakeLabel}</span>
      <input type="number" min={0} inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} />
      <button disabled={!valid || next === stake}>{t.flow.changeStake}</button>
    </form>
  );
}

/**
 * Комната ожидания: «Партия начинается» или «Партия окончена — играем ещё?».
 * Каждый видит, кто уже подтвердил. Кто не ответит до конца таймера — выйдет
 * из комнаты, а партия начнётся без него.
 */
export function ReadyCheckModal({
  room,
  myId,
  lastMatch,
}: {
  room: RoomView;
  myId: string;
  lastMatch: MatchRecord | null;
}) {
  const t = useT();
  const check = room.readyCheck!;
  const me = room.players.find((p) => p.id === myId);
  const isHost = me?.isHost ?? false;
  const ready = new Set(check.ready);
  const iAmReady = ready.has(myId);
  const everyoneReady = room.players.every((p) => ready.has(p.id));
  const game = games[room.settings.gameId];
  const title = t.games[room.settings.gameId]?.title ?? game?.title ?? room.settings.gameId;
  const enough = room.players.length >= (game?.minPlayers ?? 2);
  const rematch = check.reason === 'rematch';

  return (
    <Sheet title={rematch ? t.flow.endTitle : t.flow.startTitle} late={rematch}>
      {rematch && <Outcome room={room} myId={myId} lastMatch={lastMatch} />}

      <div className="sheet-info">
        <b>{title}</b>
        {room.settings.gameId !== 'crown-anchor' && (
          <span className="muted">{room.settings.stake > 0 ? t.flow.stake(room.settings.stake) : t.flow.noStake}</span>
        )}
      </div>
      {isHost && rematch && room.settings.gameId !== 'crown-anchor' && (
        <StakeEditor key={room.settings.stake} stake={room.settings.stake} />
      )}

      <ul className="ready-list">
        {room.players.map((p) => (
          <li key={p.id} className={ready.has(p.id) ? 'ready-item ready-item--yes' : 'ready-item'}>
            <Avatar url={p.avatarUrl} name={p.name} />
            <span className="ready-name">
              {p.isHost && '♛ '}
              {p.name}
              {p.id === myId && <span className="muted"> {t.table.you}</span>}
            </span>
            <span className="ready-status">{ready.has(p.id) ? t.flow.playing : t.flow.thinking}</span>
          </li>
        ))}
      </ul>

      <TimerBar
        msLeft={check.msLeft}
        total={rematch ? ROOM_TIMEOUTS.rematch : ROOM_TIMEOUTS.start}
        label={iAmReady ? t.flow.waitOthersTimer : t.flow.answerOrLeave}
      />
      {check.hostDecides && <p className="muted center">{enough ? t.flow.hostDecides : t.flow.notEnough}</p>}

      <div className="sheet-actions">
        {!iAmReady && (
          <button className="primary big" onClick={() => void api.ready().catch(ignore)}>
            {rematch ? t.flow.playAgain : t.flow.play}
          </button>
        )}
        {iAmReady && isHost && check.hostDecides && (
          <button
            className="primary big"
            disabled={!everyoneReady || !enough}
            onClick={() => void api.startGame().catch(ignore)}
          >
            {t.flow.startWithout}
          </button>
        )}
        {iAmReady && !(isHost && check.hostDecides) && <p className="muted center sheet-wait">{t.flow.waitOthers}</p>}
        <button className="ghost-button" onClick={() => void api.leaveRoom().catch(ignore)}>
          {t.flow.leaveRoom}
        </button>
      </div>
    </Sheet>
  );
}
