import { PLAYER_COLOR_HEX, SKIN_KINDS, type SkinKind, type SkinView } from '@gamedeck/shared';
import type React from 'react';
import { useEffect, useState } from 'react';
import { useT } from '../i18n';
import { http } from '../lib/socket';
import { skinImageUrl } from '../lib/skins';
import { crownAnchorBoardUrl, defaultCrownAnchorDiceSheetUrl } from './crown-anchor/view';
import { Die } from './Die';
import { Cup } from './perudo/Cup';

/**
 * Цвет игрока на превью (нитка коврика, ободок стакана и стандартные предметы).
 * За столом он свой у каждого, а здесь стола ещё нет — берём синий, как у первого места.
 */
const PREVIEW_PLAYER_COLOR = 'blue' as const;
const PREVIEW_HEX = PLAYER_COLOR_HEX[PREVIEW_PLAYER_COLOR];

/** Картинка скина: коврик и поле целиком, кубик пятёркой, кубики «Короны и Якоря» листом 3×2, стакан. */
export function SkinPreview({ skin }: { skin: SkinView }) {
  return (
    <img
      className={`skin-preview skin-preview--${skin.kind}`}
      src={skinImageUrl(skin, { playerColor: PREVIEW_HEX.main, ...(skin.kind === 'dice' ? { value: 5 } : {}) })}
      alt=""
    />
  );
}

/** Превью стандартного (ненадетого) варианта для каждого вида скинов. */
function DefaultSkinPreview({ kind }: { kind: SkinKind }) {
  switch (kind) {
    case 'mat':
      return (
        <span
          className="skin-preview skin-preview--default-mat"
          style={
            {
              '--light': PREVIEW_HEX.light,
              '--main': PREVIEW_HEX.main,
              '--shade': PREVIEW_HEX.shade,
            } as React.CSSProperties
          }
          aria-hidden
        />
      );
    case 'dice':
      return (
        <span className="skin-preview skin-preview--dice skin-preview--default-item" aria-hidden>
          <Die value={5} size={63} />
        </span>
      );
    case 'cup':
      return (
        <span className="skin-preview skin-preview--cup skin-preview--default-item" aria-hidden>
          <Cup color={PREVIEW_PLAYER_COLOR} size={64} />
        </span>
      );
    case 'crown-anchor-board':
      return <img className="skin-preview skin-preview--crown-anchor-board" src={crownAnchorBoardUrl()} alt="" />;
    case 'crown-anchor-dice':
      return (
        <img className="skin-preview skin-preview--crown-anchor-dice" src={defaultCrownAnchorDiceSheetUrl()} alt="" />
      );
  }
}

/**
 * «Мои скины»: по вкладке на каждый предмет стола. Нажатие на скин надевает его,
 * выбор сохраняется на сервере (skin_equipment) и виден всем за столом.
 * «Стандартный» снимает скин — предмет рисуется как раньше.
 */
export function SkinsScreen({ onBack }: { onBack: () => void }) {
  const [skins, setSkins] = useState<SkinView[] | null>(null);
  const [kind, setKind] = useState<SkinKind>('mat');
  const [busy, setBusy] = useState(false);
  const t = useT();

  useEffect(() => {
    http<{ skins: SkinView[] }>('/api/me/skins')
      .then((r) => setSkins(r.skins))
      .catch(() => setSkins([]));
  }, []);

  const change = async (request: () => Promise<{ skins: SkinView[] }>) => {
    setBusy(true);
    try {
      setSkins((await request()).skins);
    } catch {
      // текст ошибки уже внизу экрана
    } finally {
      setBusy(false);
    }
  };

  const ofKind = skins?.filter((s) => s.kind === kind) ?? [];
  const equipped = ofKind.find((s) => s.equipped);

  return (
    <main className="screen">
      <header className="screen-header">
        <button className="ghost" onClick={onBack}>
          {t.skins.back}
        </button>
        <h2>{t.skins.title}</h2>
      </header>

      <div className="tabs" role="tablist">
        {SKIN_KINDS.map((k) => (
          <button
            key={k}
            role="tab"
            aria-selected={k === kind}
            className={k === kind ? 'tab tab--active' : 'tab'}
            onClick={() => setKind(k)}
          >
            {t.skins.kinds[k]}
            <span className="tab__count">{skins?.filter((s) => s.kind === k).length ?? ''}</span>
          </button>
        ))}
      </div>

      {skins === null ? (
        <p className="muted center">{t.skins.loading}</p>
      ) : (
        <div className="skin-grid">
          <button
            className="skin-card"
            disabled={busy || !equipped}
            onClick={() => change(() => http('/api/me/skins/unequip', { kind }))}
          >
            <DefaultSkinPreview kind={kind} />
            <b>{t.skins.standard}</b>
            {!equipped && <span className="skin-card__badge">{t.skins.equipped}</span>}
          </button>
          {ofKind.map((skin) => (
            <button
              key={skin.id}
              className={`skin-card rarity--${skin.rarity}`}
              disabled={busy || skin.equipped}
              onClick={() => change(() => http(`/api/skins/${skin.id}/equip`, {}))}
            >
              <SkinPreview skin={skin} />
              <b>{skin.name}</b>
              <span className="muted">
                <span className="rarity-label">{t.skins.rarities[skin.rarity]}</span> · {t.skins.serial(skin.serial)}
              </span>
              {skin.equipped && <span className="skin-card__badge">{t.skins.equipped}</span>}
            </button>
          ))}
        </div>
      )}

      {skins !== null && ofKind.length === 0 && <p className="muted center">{t.skins.empty(kind)}</p>}
    </main>
  );
}
