import { totalCrownAnchorBet, type CrownAnchorState, type PlayerView } from '@gamedeck/shared';
import { useT } from '../../i18n';

interface Props {
  view: CrownAnchorState;
  player: PlayerView;
  /** Пока кубики ещё крутятся, показываем ставку, чтобы не спойлерить итог раньше броска. */
  revealResult?: boolean;
}

/** Бейдж игрока в «Короне и Якоре»: статус ставки или чистый итог раунда. */
export function CrownAnchorMat({ view, player, revealResult = true }: Props) {
  const t = useT();
  const locked = view.locked.includes(player.id);
  const betTotal = totalCrownAnchorBet(view.bets[player.id] ?? {});
  const result = view.results[player.id];

  if (view.phase === 'betting' || !revealResult) {
    if (!locked) {
      if (view.players.length <= 1) return null;
      return <span className="ca-mat-badge ca-mat-badge--wait">{t.flow.thinking}</span>;
    }
    return (
      <span className="ca-mat-badge ca-mat-badge--locked">
        {betTotal > 0 ? t.table.coins(betTotal) : t.crownAnchor.passShort}
      </span>
    );
  }

  if (!result || result.staked === 0) {
    return <span className="ca-mat-badge ca-mat-badge--wait">—</span>;
  }

  const cls =
    result.net > 0
      ? 'ca-mat-badge ca-mat-badge--win'
      : result.net < 0
        ? 'ca-mat-badge ca-mat-badge--lose'
        : 'ca-mat-badge ca-mat-badge--locked';

  return (
    <span className={cls}>
      {result.net > 0 ? '+' : ''}
      {t.table.coins(result.net)}
    </span>
  );
}
