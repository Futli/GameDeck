import type { CrownAnchorState, SkinSeed } from '@gamedeck/shared';
import { useT } from '../../i18n';
import { crownAnchorDiceUrls } from './view';

interface Props {
  view: CrownAnchorState;
  diceSkin?: SkinSeed;
  nameOf: (id: string | null) => string;
}

/** Центр стола в «Короне и Якоре»: ход приёма ставок или три выпавших кубика банка. */
export function CrownAnchorCenter({ view, diceSkin, nameOf }: Props) {
  const t = useT();
  const diceUrls = crownAnchorDiceUrls(diceSkin);

  if (view.phase === 'betting') {
    return (
      <div className="ca-center">
        <div className="round">{t.crownAnchor.bettingTitle}</div>
        <div className="muted">{t.crownAnchor.lockedCount(view.locked.length, view.players.length)}</div>
      </div>
    );
  }

  return (
    <div className="ca-center">
      {view.dice && (
        <div className="ca-rolled-row" aria-label={t.crownAnchor.bankRoll}>
          {view.dice.map((symbol, index) => (
            <div key={`${symbol}-${index}`} className="ca-rolled-item">
              <img src={diceUrls[symbol]} alt={t.crownAnchor.symbols[symbol]} className="ca-pixel ca-die-result" />
              <span>{t.crownAnchor.symbols[symbol]}</span>
            </div>
          ))}
        </div>
      )}
      <div className="winner">
        {view.winnerId ? (
          <>
            🏆 <b>{nameOf(view.winnerId)}</b>
          </>
        ) : (
          <span>{t.crownAnchor.bankWon}</span>
        )}
      </div>
    </div>
  );
}
