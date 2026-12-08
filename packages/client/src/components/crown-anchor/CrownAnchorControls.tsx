import {
  CROWN_ANCHOR_CHIPS,
  CROWN_ANCHOR_SYMBOLS,
  MAX_CROWN_ANCHOR_BET,
  totalCrownAnchorBet,
  type CrownAnchorBets,
  type CrownAnchorState,
  type CrownAnchorSymbol,
  type PlayerView,
} from '@gamedeck/shared';
import { useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { api } from '../../lib/socket';
import { useClientState } from '../../lib/store';
import { crownAnchorBoardUrl } from './view';

const ignore = () => {};

interface Props {
  view: CrownAnchorState;
  me: PlayerView | undefined;
}

/**
 * Интерактивное поле ставок «Корона и Якорь»:
 * игрок выбирает фишку и раскладывает виртуальные монеты по 6 символам на пиксельном поле 128×96.
 */
export function CrownAnchorControls({ view, me }: Props) {
  const t = useT();
  const balance = useClientState((s) => s.profile?.coins ?? 0);
  const [chip, setChip] = useState<number>(10);
  const [draft, setDraft] = useState<CrownAnchorBets>({});
  const [busy, setBusy] = useState(false);

  const myId = me?.id ?? '';
  const isLocked = view.locked.includes(myId);
  const isBetting = view.phase === 'betting' && view.players.includes(myId);
  const canEdit = isBetting && !isLocked && !busy;

  // Если игрок уже подтвердил ставку или раунд окончен — показываем зафиксированные на сервере ставки.
  const shownBets: CrownAnchorBets = isLocked || view.phase === 'finished' ? (view.bets[myId] ?? {}) : draft;
  const totalBet = totalCrownAnchorBet(shownBets);
  const maxAllowed = Math.min(balance, MAX_CROWN_ANCHOR_BET);
  const remaining = Math.max(0, maxAllowed - totalBet);

  // Сколько раз каждый символ выпал на трёх кубиках (для подсветки выигрышных клеток).
  const hitCount = useMemo(() => {
    const counts: Partial<Record<CrownAnchorSymbol, number>> = {};
    if (view.dice) {
      for (const s of view.dice) counts[s] = (counts[s] ?? 0) + 1;
    }
    return counts;
  }, [view.dice]);

  // Поле рисуется сгенерированным скином игрока (если надет коврик) или базовой морской парусиной.
  const boardUrl = crownAnchorBoardUrl(me?.skins.mat);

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

  return (
    <section className="ca-controls" aria-label={t.games['crown-anchor']?.title ?? 'Корона и Якорь'}>
      <div className="ca-board-wrap">
        <img
          src={boardUrl}
          alt={t.games['crown-anchor']?.title ?? 'Корона и Якорь'}
          className="ca-pixel ca-board-img"
        />
        <div className="ca-cells">
          {CROWN_ANCHOR_SYMBOLS.map((symbol) => {
            const amount = shownBets[symbol] ?? 0;
            const hits = hitCount[symbol] ?? 0;
            const won = view.phase === 'finished' && hits > 0;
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
      </div>

      {isBetting && !isLocked && (
        <>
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
        </>
      )}

      {isBetting && isLocked && <p className="muted center">{t.crownAnchor.waitingOthers}</p>}
    </section>
  );
}
