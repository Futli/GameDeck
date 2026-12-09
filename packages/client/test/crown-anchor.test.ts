import type { CrownAnchorState, CrownAnchorSymbol, RoomView } from '@gamedeck/shared';
import { describe, expect, it } from 'vitest';
import { MAX_ROLL_HISTORY, nextCrownAnchorHistory } from '../src/components/crown-anchor/view';

function roomWith(
  status: RoomView['status'],
  dice: [CrownAnchorSymbol, CrownAnchorSymbol, CrownAnchorSymbol] | null,
  overrides: Partial<RoomView> = {},
): RoomView {
  const state: CrownAnchorState = {
    phase: status === 'finished' ? 'finished' : 'betting',
    players: ['p1'],
    bets: {},
    locked: status === 'finished' ? ['p1'] : [],
    dice,
    results: {},
    winnerId: null,
  };
  return {
    code: 'ABC12',
    status,
    settings: { gameId: 'crown-anchor', maxPlayers: 6, stake: 0, hasPassword: false },
    players: [],
    game:
      status === 'lobby'
        ? null
        : {
            gameId: 'crown-anchor',
            state,
            currentPlayerId: null,
            awaiting: status === 'playing' ? ['p1'] : [],
            winnerId: null,
            msLeft: null,
          },
    readyCheck: null,
    ...overrides,
  };
}

describe('лента истории бросков «Короны и Якоря»', () => {
  it('записывает новый бросок один раз и сохраняет историю в следующем раунде', () => {
    const playing1 = roomWith('playing', null);
    const finished1 = roomWith('finished', ['crown', 'heart', 'anchor']);
    const playing2 = roomWith('playing', null);
    const finished2 = roomWith('finished', ['spade', 'spade', 'club']);

    const h1 = nextCrownAnchorHistory(null, playing1, []);
    expect(h1).toEqual([]);

    const h2 = nextCrownAnchorHistory(playing1, finished1, h1);
    expect(h2).toEqual([['crown', 'heart', 'anchor']]);

    // Повторное обновление того же завершённого раунда (например, клик «Играть ещё») не дублирует запись.
    const h2Dup = nextCrownAnchorHistory(finished1, finished1, h2);
    expect(h2Dup).toEqual([['crown', 'heart', 'anchor']]);

    // Новый раунд ставок сохраняет прошлые броски на столе.
    const h3 = nextCrownAnchorHistory(finished1, playing2, h2Dup);
    expect(h3).toEqual([['crown', 'heart', 'anchor']]);

    // Второй бросок встаёт первым в ленту.
    const h4 = nextCrownAnchorHistory(playing2, finished2, h3);
    expect(h4).toEqual([
      ['spade', 'spade', 'club'],
      ['crown', 'heart', 'anchor'],
    ]);
  });

  it('ограничивает длину ленты и очищает её при смене комнаты или игры', () => {
    const playing = roomWith('playing', null);
    let history: Array<readonly [CrownAnchorSymbol, CrownAnchorSymbol, CrownAnchorSymbol]> = [];
    for (let i = 0; i < MAX_ROLL_HISTORY + 3; i++) {
      const finished = roomWith('finished', ['crown', 'diamond', 'club']);
      history = nextCrownAnchorHistory(playing, finished, history);
    }
    expect(history).toHaveLength(MAX_ROLL_HISTORY);

    // Смена комнаты очищает ленту.
    expect(nextCrownAnchorHistory(playing, roomWith('playing', null, { code: 'XYZ99' }), history)).toEqual([]);
    // Смена игры очищает ленту.
    expect(
      nextCrownAnchorHistory(
        playing,
        roomWith('lobby', null, {
          settings: { gameId: 'perudo', maxPlayers: 6, stake: 0, hasPassword: false },
        }),
        history,
      ),
    ).toEqual([]);
    // Выход из комнаты очищает ленту.
    expect(nextCrownAnchorHistory(playing, null, history)).toEqual([]);
  });
});
