import { CROWN_ANCHOR_SYMBOLS, type CrownAnchorState, type SkinSeed } from '@gamedeck/shared';
import { useT } from '../../i18n';
import { crownAnchorDiceUrls } from './view';

interface Props {
  view: CrownAnchorState;
  diceSkin?: SkinSeed;
  nameOf: (id: string | null) => string;
  /** Сколько кубиков (0..3) уже остановились на выпавшей грани. */
  settledCount: number;
  /** Счётчик тиков перебора граней для ещё крутящихся кубиков. */
  tick: number;
}

/** Итог раунда «Короны и Якоря» поверх поля ставок: анимация трёх кубиков и результат каждого игрока. */
export function CrownAnchorCenter({ view, diceSkin, nameOf, settledCount, tick }: Props) {
  const t = useT();
  const diceUrls = crownAnchorDiceUrls(diceSkin);
  const entries = Object.entries(view.results).sort(([, a], [, b]) => b.net - a.net);
  const revealed = !view.dice || settledCount >= view.dice.length;

  return (
    <div className="ca-result-overlay" role="status" aria-live="polite">
      {view.dice && (
        <div className="ca-rolled-row" aria-label={revealed ? t.crownAnchor.diceRoll : t.crownAnchor.rolling}>
          {view.dice.map((symbol, index) => {
            const landed = index < settledCount;
            const shown = landed ? symbol : CROWN_ANCHOR_SYMBOLS[(tick + index * 2) % CROWN_ANCHOR_SYMBOLS.length]!;
            return (
              <div
                key={index}
                className={landed ? 'ca-rolled-item ca-rolled-item--landed' : 'ca-rolled-item ca-rolled-item--rolling'}
              >
                <img
                  src={diceUrls[shown]}
                  alt={landed ? t.crownAnchor.symbols[symbol] : ''}
                  className="ca-pixel ca-die-result"
                />
                <span>{landed ? t.crownAnchor.symbols[symbol] : '…'}</span>
              </div>
            );
          })}
        </div>
      )}
      {entries.length > 0 && (
        <div className={revealed ? 'ca-results ca-results--shown' : 'ca-results ca-results--hidden'}>
          {entries.map(([id, res]) => {
            const name = nameOf(id);
            if (res.staked === 0) {
              return (
                <div key={id} className="ca-result-line muted">
                  {t.crownAnchor.playerNoBet(name)}
                </div>
              );
            }
            if (res.net > 0) {
              return (
                <div key={id} className="ca-result-line ca-result-line--win">
                  🏆 {t.crownAnchor.playerWon(name, res.net)}
                </div>
              );
            }
            if (res.net < 0) {
              return (
                <div key={id} className="ca-result-line ca-result-line--lose">
                  {t.crownAnchor.playerLost(name, Math.abs(res.net))}
                </div>
              );
            }
            return (
              <div key={id} className="ca-result-line muted">
                {t.crownAnchor.playerPush(name)}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
