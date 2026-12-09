import {
  CROWN_ANCHOR_CHIPS,
  CROWN_ANCHOR_SYMBOLS,
  MAX_CROWN_ANCHOR_BET,
  PLAYER_COLOR_HEX,
  ROOM_TIMEOUTS,
  totalCrownAnchorBet,
  type CrownAnchorBets,
  type CrownAnchorState,
  type CrownAnchorSymbol,
  type PlayerView,
  type RoomView,
} from '@gamedeck/shared';
import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { skinImageUrl } from '../../lib/skins';
import { api } from '../../lib/socket';
import { useClientState } from '../../lib/store';
import { tg } from '../../lib/telegram';
import { Avatar } from '../Avatar';
import { gameTitle } from '../GamePicker';
import { TimerBar } from '../TimerBar';
import { CrownAnchorCenter } from './CrownAnchorCenter';
import { CrownAnchorMat } from './CrownAnchorMat';
import { crownAnchorBoardUrl, crownAnchorDiceUrls } from './view';

const ignore = () => {};

/** Моменты остановки трёх кубиков (мс): укладываются с запасом до выезда шторки реванша (1800 мс). */
const SETTLE_TIMES_MS = [380, 560, 740] as const;
const ROLL_TICK_MS = 80;

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

interface Props {
  room: RoomView;
  view: CrownAnchorState;
  me: PlayerView | undefined;
  myId: string;
  onKick?: (playerId: string) => void;
}

/**
 * Единый стол и панель ставок «Короны и Якоря»:
 * поле 3×2 лежит прямо на зелёном сукне без лишнего коврика сверху,
 * после броска поверх поля проигрывается анимация трёх кубиков с итогами по игрокам,
 * внизу стола видна компактная лента последних бросков, а фишки и кнопка ставки закреплены без скролла.
 */
export function CrownAnchorControls({ room, view, me, myId, onKick }: Props) {
  const t = useT();
  const balance = useClientState((s) => s.profile?.coins ?? 0);
  const history = useClientState((s) => s.crownAnchorHistory);
  const [chip, setChip] = useState<number>(10);
  const [draft, setDraft] = useState<CrownAnchorBets>({});
  const [busy, setBusy] = useState(false);

  const hasFinishedDice = view.phase === 'finished' && view.dice !== null;
  const [settledCount, setSettledCount] = useState<number>(() => (hasFinishedDice && !prefersReducedMotion() ? 0 : 3));
  const [tick, setTick] = useState(0);

  const myNet = view.results[myId]?.net ?? 0;

  useEffect(() => {
    if (!hasFinishedDice || prefersReducedMotion()) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const interval = setInterval(() => setTick((n) => n + 1), ROLL_TICK_MS);

    SETTLE_TIMES_MS.forEach((delay, index) => {
      timers.push(
        setTimeout(() => {
          const nextSettled = index + 1;
          setSettledCount(nextSettled);
          if (nextSettled < SETTLE_TIMES_MS.length) {
            tg?.HapticFeedback?.impactOccurred?.('light');
          } else {
            clearInterval(interval);
            if (myNet > 0) tg?.HapticFeedback?.notificationOccurred('success');
            else tg?.HapticFeedback?.impactOccurred?.('medium');
          }
        }, delay),
      );
    });

    return () => {
      clearInterval(interval);
      timers.forEach(clearTimeout);
    };
  }, [hasFinishedDice, myNet]);

  const isRolling = hasFinishedDice && settledCount < 3;
  const revealed = view.phase === 'finished' && !isRolling;

  const isLocked = view.locked.includes(myId);
  const isBetting = view.phase === 'betting' && view.players.includes(myId);
  const canEdit = isBetting && !isLocked && !busy;
  const solo = view.players.length <= 1;
  const nameOf = (id: string | null) => room.players.find((p) => p.id === id)?.name ?? '—';

  // Если игрок уже подтвердил ставку или раунд окончен — показываем зафиксированные на сервере ставки.
  const shownBets: CrownAnchorBets = isLocked || view.phase === 'finished' ? (view.bets[myId] ?? {}) : draft;
  const totalBet = totalCrownAnchorBet(shownBets);
  const maxAllowed = Math.min(balance, MAX_CROWN_ANCHOR_BET);
  const remaining = Math.max(0, maxAllowed - totalBet);

  // Сколько раз каждый символ выпал на трёх кубиках (для подсветки выигрышных клеток после остановки броска).
  const hitCount = useMemo(() => {
    const counts: Partial<Record<CrownAnchorSymbol, number>> = {};
    if (view.dice) {
      for (const s of view.dice) counts[s] = (counts[s] ?? 0) + 1;
    }
    return counts;
  }, [view.dice]);

  // Коврик под столом — личный коврик игрока; поле и кубики «Короны и Якоря» живут в своих отдельных слотах.
  const matUrl = me?.skins.mat
    ? skinImageUrl(me.skins.mat, { playerColor: PLAYER_COLOR_HEX[me.color].main })
    : undefined;
  const boardUrl = crownAnchorBoardUrl(me?.skins['crown-anchor-board']);
  const diceUrls = crownAnchorDiceUrls(me?.skins['crown-anchor-dice']);

  // Пока кубики крутятся, новый раунд ещё не показываем в ленте истории, чтобы не спойлерить результат.
  const visibleHistory = isRolling ? history.slice(1) : history;

  // Выбор активной фишки: если текущая больше остатка монет, автоматически подбираем наибольшую доступную.
  const effectiveChip =
    remaining >= chip ? chip : ([...CROWN_ANCHOR_CHIPS].reverse().find((c) => c <= remaining) ?? CROWN_ANCHOR_CHIPS[0]);

  const addBet = (symbol: CrownAnchorSymbol) => {
    if (!canEdit || remaining <= 0) return;
    const add = Math.min(effectiveChip, remaining);
    if (add <= 0) return;
    setDraft((prev) => ({ ...prev, [symbol]: (prev[symbol] ?? 0) + add }));
  };

  const removeOneBet = (symbol: CrownAnchorSymbol) => {
    if (!canEdit) return;
    setDraft((prev) => {
      const current = prev[symbol] ?? 0;
      if (current <= 0) return prev;
      const nextAmount = current - effectiveChip;
      if (nextAmount <= 0) {
        const { [symbol]: _removed, ...rest } = prev;
        return rest;
      }
      return { ...prev, [symbol]: nextAmount };
    });
  };

  const submitBet = async () => {
    if (!canEdit) return;
    setBusy(true);
    try {
      await api.move({ type: 'bet', bets: draft });
    } catch {
      // Ошибка уже показана в notice через socket.ts
    } finally {
      setBusy(false);
    }
  };

  const phaseCue =
    view.phase === 'betting'
      ? solo
        ? t.crownAnchor.bettingSoloTitle
        : t.crownAnchor.lockedCount(view.locked.length, view.players.length)
      : isRolling
        ? t.crownAnchor.rolling
        : t.crownAnchor.diceRoll;

  return (
    <section className="ca-controls" aria-label={gameTitle('crown-anchor', t)}>
      <div
        className={matUrl ? 'table table--crown-anchor table--crown-anchor-mat' : 'table table--crown-anchor'}
        style={matUrl ? { backgroundImage: `url(${matUrl})` } : undefined}
      >
        <div className="ca-table-head">
          <span className="ca-table-title">{gameTitle('crown-anchor', t)}</span>
          <span className={revealed ? 'ca-phase-tag ca-phase-tag--done' : 'ca-phase-tag'}>{phaseCue}</span>
        </div>

        {/* В одиночной игре отдельный список игроков не нужен: баланс и ставка уже под полем. */}
        {room.players.length > 1 && (
          <div className="ca-players">
            {room.players.map((player) => (
              <div
                key={player.id}
                className={[
                  'ca-player',
                  player.id === myId && 'ca-player--me',
                  !player.connected && 'ca-player--offline',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                {player.avatarUrl && <Avatar url={player.avatarUrl} name={player.name} />}
                <span className="ca-player-name">
                  {player.isHost && <span title={t.table.host}>♛ </span>}
                  {player.name}
                  {player.id === myId && <span className="muted"> {t.table.you}</span>}
                </span>
                <CrownAnchorMat view={view} player={player} revealResult={revealed} />
                {onKick && player.id !== myId && (
                  <button
                    type="button"
                    className="ca-player-kick"
                    onClick={() => onKick(player.id)}
                    title={t.table.kick}
                    aria-label={t.table.kick}
                  >
                    ✕
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="ca-board-wrap">
          <img src={boardUrl} alt={gameTitle('crown-anchor', t)} className="ca-pixel ca-board-img" />
          <div className="ca-cells">
            {CROWN_ANCHOR_SYMBOLS.map((symbol) => {
              const amount = shownBets[symbol] ?? 0;
              const hits = hitCount[symbol] ?? 0;
              const won = revealed && hits > 0;
              return (
                <button
                  key={symbol}
                  type="button"
                  className={[
                    'ca-cell',
                    amount > 0 && 'ca-cell--staked',
                    won && 'ca-cell--hit',
                    !canEdit && 'ca-cell--readonly',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  disabled={!canEdit}
                  aria-label={`${t.crownAnchor.symbols[symbol]}${amount > 0 ? `: ${amount}` : ''}`}
                  onClick={() => addBet(symbol)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    removeOneBet(symbol);
                  }}
                >
                  <span className="ca-cell-label">{t.crownAnchor.symbols[symbol]}</span>
                  {won && <span className="ca-cell-mult">×{hits}</span>}
                  {amount > 0 && <span className="ca-cell-bet">{amount}</span>}
                </button>
              );
            })}
          </div>
          {view.phase === 'finished' && (
            <CrownAnchorCenter
              view={view}
              diceSkin={me?.skins['crown-anchor-dice']}
              nameOf={nameOf}
              settledCount={settledCount}
              tick={tick}
            />
          )}
        </div>

        {visibleHistory.length > 0 && (
          <div className="ca-history" aria-label={t.crownAnchor.historyLabel}>
            <span className="ca-history-label">{t.crownAnchor.historyLabel}</span>
            <div className="ca-history-list">
              {visibleHistory.map((roll, idx) => (
                <div
                  key={`${idx}-${roll.join('-')}`}
                  className={idx === 0 ? 'ca-history-round ca-history-round--latest' : 'ca-history-round'}
                  title={roll.map((s) => t.crownAnchor.symbols[s]).join(' · ')}
                >
                  {roll.map((s, dieIdx) => (
                    <img
                      key={`${dieIdx}-${s}`}
                      src={diceUrls[s]}
                      alt={t.crownAnchor.symbols[s]}
                      className="ca-pixel ca-history-die"
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {room.status === 'playing' && view.phase === 'betting' && (
        <TimerBar
          msLeft={room.game?.msLeft ?? null}
          total={ROOM_TIMEOUTS.bet}
          label={isLocked ? t.flow.waitOthersTimer : t.crownAnchor.placeBetsTimer}
        />
      )}

      {isBetting && !isLocked && (
        <div className="ca-dock">
          <div className="ca-status-bar">
            <span>
              {t.crownAnchor.balance}: <b>{t.table.coins(balance)}</b>
            </span>
            <span>
              {t.crownAnchor.yourBet}: <b>{t.table.coins(totalBet)}</b>
            </span>
          </div>

          {balance > 0 ? (
            <div className="ca-chips" role="group" aria-label={t.crownAnchor.chipAria}>
              {CROWN_ANCHOR_CHIPS.map((value) => {
                const disabled = value > remaining && value > balance;
                const active = effectiveChip === value;
                return (
                  <button
                    key={value}
                    type="button"
                    className={active ? 'ca-chip ca-chip--active' : 'ca-chip'}
                    disabled={disabled}
                    onClick={() => setChip(value)}
                  >
                    +{value}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="muted center ca-zero-hint">{t.crownAnchor.noCoinsHint}</p>
          )}

          <div className="ca-submit-row">
            <button type="button" className="ghost" disabled={busy || totalBet === 0} onClick={() => setDraft({})}>
              {t.crownAnchor.clear}
            </button>
            <button
              type="button"
              className="primary big"
              disabled={busy}
              onClick={() => void submitBet().catch(ignore)}
            >
              {totalBet > 0 ? t.crownAnchor.placeBet(totalBet) : t.crownAnchor.rollFree}
            </button>
          </div>
          <p className="muted center ca-payout-rule">{t.crownAnchor.payoutRule}</p>
        </div>
      )}

      {isBetting && isLocked && <p className="muted center">{t.crownAnchor.waitingOthers}</p>}
    </section>
  );
}
