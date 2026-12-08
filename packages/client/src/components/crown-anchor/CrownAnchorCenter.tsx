import type { CrownAnchorState, SkinSeed } from '@gamedeck/shared';
import { useT } from '../../i18n';
import { crownAnchorDiceUrls } from './view';

interface Props {
  view: CrownAnchorState;
  diceSkin?: SkinSeed;
  nameOf: (id: string | null) => string;
}

/** Центр стола в «Короне и Якоре»: приём ставок или три выпавших кубика с итогами по игрокам. */
export function CrownAnchorCenter({ view, diceSkin, nameOf }: Props) {
  const t = useT();
  const diceUrls = crownAnchorDiceUrls(diceSkin);

  if (view.phase === 'betting') {
    const solo = view.players.length <= 1;
    return (
      <div className="ca-center">
        <div className="round">{solo ? t.crownAnchor.bettingSoloTitle : t.crownAnchor.bettingTitle}</div>
        <div className="muted">
          {solo ? t.crownAnchor.bettingSoloHint : t.crownAnchor.lockedCount(view.locked.length, view.players.length)}
        </div>
      </div>
    );
  }

  const entries = Object.entries(view.results).sort(([, a], [, b]) => b.net - a.net);

  return (
    <div className="ca-center">
      {view.dice && (
        <div className="ca-rolled-row" aria-label={t.crownAnchor.diceRoll}>
          {view.dice.map((symbol, index) => (
            <div key={`${symbol}-${index}`} className="ca-rolled-item">
              <img src={diceUrls[symbol]} alt={t.crownAnchor.symbols[symbol]} className="ca-pixel ca-die-result" />
              <span>{t.crownAnchor.symbols[symbol]}</span>
            </div>
          ))}
        </div>
      )}
      {entries.length > 0 && (
        <div className="ca-results">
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
