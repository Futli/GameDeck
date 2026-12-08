import { ROOM_TIMEOUTS, type LudoState, type PlayerView, type RoomView } from '@gamedeck/shared';
import { useEffect, useState } from 'react';
import { useT } from '../../i18n';
import { api } from '../../lib/socket';
import { tg } from '../../lib/telegram';
import { Die } from '../Die';
import { TimerBar } from '../TimerBar';
import { LudoBoard } from './LudoBoard';

const ignore = () => {};

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

interface Props {
  room: RoomView;
  view: LudoState;
  me: PlayerView | undefined;
  myId: string;
}

/**
 * Единый безскролльный экран партии «Лудо»:
 * сверху — краткий статус последнего хода и полоска таймера,
 * в центре — квадратная деревянная доска 15×15 с лошадками,
 * внизу — кубик активного игрока и кнопка броска / подсказка выбора коня.
 */
export function LudoControls({ room, view, me, myId }: Props) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [rollingSeq, setRollingSeq] = useState<number | null>(null);
  const [tumbleFace, setTumbleFace] = useState<number>(1);

  const event = view.lastEvent;
  const eventSeq = event?.seq ?? 0;
  const isRollEvent = event?.type === 'roll' || event?.type === 'no-moves';

  useEffect(() => {
    if (!event) return;
    if (event.type === 'capture' || event.type === 'finish') {
      tg?.HapticFeedback?.notificationOccurred?.('success');
      return;
    }
    if (!isRollEvent || prefersReducedMotion()) return;

    setRollingSeq(eventSeq);
    tg?.HapticFeedback?.impactOccurred?.('light');
    const interval = setInterval(() => setTumbleFace((f) => (f % 6) + 1), 70);
    const done = setTimeout(() => {
      clearInterval(interval);
      setRollingSeq(null);
      tg?.HapticFeedback?.impactOccurred?.('medium');
    }, 300);

    return () => {
      clearInterval(interval);
      clearTimeout(done);
    };
  }, [event, eventSeq, isRollEvent]);

  const isPlaying = room.status === 'playing';
  const myTurn = isPlaying && view.turnId === myId;
  const canRoll = myTurn && view.phase === 'roll' && !busy;
  const canPick = myTurn && view.phase === 'move' && !busy;

  const nameOf = (id: string | null) => room.players.find((p) => p.id === id)?.name ?? '—';
  const dieOwner = room.players.find((p) => p.id === (event?.playerId ?? view.turnId)) ?? me;
  const shownDie = rollingSeq === eventSeq ? tumbleFace : (view.die ?? view.lastDie ?? 6);

  const runMove = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
    } catch {
      ignore();
    } finally {
      setBusy(false);
    }
  };

  const roll = () => void runMove(() => api.roll());
  const pickPiece = (piece: number) => void runMove(() => api.move({ type: 'move', piece }));

  // Короткое сообщение о последнем событии на доске.
  const banner = (() => {
    if (view.winnerId) {
      return view.winnerId === myId ? t.flow.win : t.flow.winner(nameOf(view.winnerId));
    }
    if (event) {
      const actor = nameOf(event.playerId);
      if (event.type === 'capture' && event.captured) {
        return t.ludo.captured(actor, nameOf(event.captured.playerId));
      }
      if (event.type === 'finish') {
        return t.ludo.finishedHorse(actor);
      }
      if (event.type === 'no-moves') {
        return t.ludo.noMoves(actor, event.die);
      }
      if (event.extraTurn) {
        return t.ludo.bonusTurn(actor);
      }
    }
    if (myTurn) {
      return view.phase === 'roll' ? t.ludo.yourRoll : t.ludo.pickHorse;
    }
    return t.room.turnOf(nameOf(view.turnId));
  })();

  const singleLegal = canPick && view.legalPieces.length === 1 ? view.legalPieces[0]! : null;

  return (
    <section className="ludo-stage">
      <div className="ludo-status-strip">
        <div className={myTurn ? 'ludo-banner ludo-banner--mine' : 'ludo-banner'}>{banner}</div>
        {isPlaying && room.game?.currentPlayerId && room.game.msLeft !== null && (
          <TimerBar
            msLeft={room.game.msLeft}
            total={ROOM_TIMEOUTS.turn}
            label={myTurn ? t.room.yourTurn : t.room.turnOf(nameOf(room.game.currentPlayerId))}
          />
        )}
      </div>

      <LudoBoard state={view} players={room.players} myId={myId} canPick={canPick} onPickPiece={pickPiece} />

      <div className="ludo-dock">
        <div className={rollingSeq === eventSeq ? 'ludo-die-box ludo-die-box--rolling' : 'ludo-die-box'}>
          <Die value={shownDie} size={44} style={dieOwner?.dice} skin={dieOwner?.skins.dice} />
        </div>

        <div className="ludo-dock-action">
          {canRoll && (
            <button className="primary big ludo-action-btn" onClick={roll}>
              {t.room.roll}
            </button>
          )}
          {canPick && singleLegal !== null && (
            <button className="primary big ludo-action-btn" onClick={() => pickPiece(singleLegal)}>
              {t.ludo.moveHorse}
            </button>
          )}
          {canPick && singleLegal === null && (
            <div className="ludo-pick-cue">
              <strong>{t.ludo.rolled(view.die ?? 1)}</strong>
              <span>{t.ludo.tapHighlighted}</span>
            </div>
          )}
          {isPlaying && !myTurn && (
            <div className="ludo-wait-cue">
              <span>{t.room.turnOf(nameOf(view.turnId))}</span>
            </div>
          )}
          {!isPlaying && view.winnerId && (
            <div className="ludo-wait-cue">
              <strong>🏆 {nameOf(view.winnerId)}</strong>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
