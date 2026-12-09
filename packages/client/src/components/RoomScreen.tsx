import { ROOM_TIMEOUTS, games, type RoomView } from '@gamedeck/shared';
import { useState } from 'react';
import { api } from '../lib/socket';
import { useClientState } from '../lib/store';
import { inviteLink as makeInviteLink, shareInvite, tg } from '../lib/telegram';
import { useT } from '../i18n';
import { CrownAnchorControls } from './crown-anchor/CrownAnchorControls';
import { crownAnchorView } from './crown-anchor/view';
import { HostPanel } from './HostPanel';
import { LudoControls } from './ludo/LudoControls';
import { ludoView } from './ludo/view';
import { ReadyCheckModal } from './modals/ReadyCheckModal';
import { RollModal } from './modals/RollModal';
import { TimerBar } from './TimerBar';
import { PerudoControls } from './perudo/PerudoControls';
import { perudoView } from './perudo/view';
import { Table } from './Table';
import { Coach, Hint, TutorialToggle } from './tutorial/Coach';

const ignore = () => {};

export function RoomScreen({ room }: { room: RoomView }) {
  const myId = useClientState((s) => s.playerId) ?? '';
  const telegramAppUrl = useClientState((s) => s.telegramAppUrl);
  const myReferralCode = useClientState((s) => s.profile?.referralCode ?? null);
  const lastMatch = useClientState((s) => s.lastMatch);
  const [copied, setCopied] = useState(false);
  const t = useT();

  const me = room.players.find((p) => p.id === myId);
  const isHost = me?.isHost ?? false;
  const canEdit = isHost && room.status !== 'playing';
  const myTurn = room.game?.currentPlayerId === myId && room.status === 'playing';
  const perudo = room.status === 'playing' ? perudoView(room) : undefined;
  const crownAnchor = room.status !== 'lobby' ? crownAnchorView(room) : undefined;
  const ludo = room.status !== 'lobby' ? ludoView(room) : undefined;
  const selfContainedBoard = Boolean(crownAnchor || ludo);
  // Все вместе бросают кубики в начале раунда перудо — ходов по очереди сейчас нет.
  const rolling = room.status === 'playing' && !!perudo && (room.game?.awaiting.length ?? 0) > 0;
  const minPlayers = games[room.settings.gameId]?.minPlayers ?? 2;
  const currentName = room.players.find((p) => p.id === room.game?.currentPlayerId)?.name;

  // У комнаты с паролем он едет в ссылке: друг войдёт, не вводя его.
  const inviteLink = makeInviteLink(room.code, telegramAppUrl, myReferralCode, room.invitePassword);
  const copyInvite = async () => {
    // В Telegram — системное «Поделиться»: выбрать чат и отправить ссылку.
    if (tg && telegramAppUrl) return shareInvite(inviteLink, t.room.shareText(room.code));
    try {
      await navigator.clipboard.writeText(inviteLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      prompt(t.room.copyLink, inviteLink);
    }
  };

  const showCoach = !rolling && !(room.readyCheck && room.status !== 'playing');
  const kickHandler = canEdit ? (id: string) => void api.kick(id).catch(ignore) : undefined;

  return (
    <main className={crownAnchor ? 'room room--crown-anchor' : ludo ? 'room room--ludo' : 'room'}>
      <header className="room-header">
        <button className="ghost" onClick={() => void api.leaveRoom().catch(ignore)}>
          {t.room.leave}
        </button>
        <TutorialToggle />
        <button className="code" onClick={() => void copyInvite()} title={t.room.invite}>
          {room.code} {copied ? '✓' : tg && telegramAppUrl ? '↗' : '⧉'}
        </button>
      </header>
      {room.status !== 'playing' && (
        <div className="hint-row">
          <Hint id="leave" />
          <Hint id="invite" />
        </div>
      )}

      {crownAnchor ? (
        <CrownAnchorControls
          key={room.status}
          room={room}
          view={crownAnchor}
          me={me}
          myId={myId}
          onKick={kickHandler}
        />
      ) : ludo ? (
        <LudoControls room={room} view={ludo} me={me} myId={myId} />
      ) : (
        <Table room={room} myId={myId} lastMatch={lastMatch} onKick={kickHandler} />
      )}

      {/* В обычных играх подсказка-наставник над кнопками хода; в «Короне и Якоре» и «Лудо» — под доской, чтобы не выталкивать поле за экран. */}
      {!selfContainedBoard && showCoach && <Coach room={room} myId={myId} />}

      {(!selfContainedBoard || room.status !== 'playing') && (
        <div className="actions">
          {room.status === 'playing' && room.game?.currentPlayerId && (
            <TimerBar
              msLeft={room.game.msLeft}
              total={ROOM_TIMEOUTS.turn}
              label={myTurn ? t.room.yourTurn : t.room.turnOf(currentName ?? '—')}
            />
          )}
          {perudo && !rolling && <PerudoControls view={perudo} me={me} myTurn={myTurn} />}
          {isHost && room.status !== 'playing' && !room.readyCheck && (
            <button
              className="primary big"
              disabled={room.players.length < minPlayers}
              onClick={() => void api.startGame().catch(ignore)}
            >
              {t.room.start}
            </button>
          )}
          {isHost && room.status !== 'playing' && !room.readyCheck && <Hint id="start" />}
          {!isHost && room.status !== 'playing' && !room.readyCheck && <p className="muted">{t.room.hostWillStart}</p>}
        </div>
      )}

      {selfContainedBoard && showCoach && <Coach room={room} myId={myId} />}

      {canEdit && !room.readyCheck && <HostPanel room={room} />}

      {/* Модалки потока партии: комната ожидания и общий бросок в начале раунда. */}
      {room.readyCheck && room.status !== 'playing' && (
        <ReadyCheckModal room={room} myId={myId} lastMatch={lastMatch} />
      )}
      {rolling && perudo && <RollModal room={room} view={perudo} myId={myId} />}
    </main>
  );
}
