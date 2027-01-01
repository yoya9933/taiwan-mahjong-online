import { describe, expect, it } from 'vitest';
import { createHeuristicBot } from '../../src/ai';
import {
  createRound,
  projectViewForSeat,
  type PlayerAction,
  type PlayerView,
  type PublicPlayerView,
  type TileId,
  type TileKind,
} from '../../src/engine';

function makeTileIds(kinds: TileKind[]): TileId[] {
  const used = new Map<TileKind, number>();
  return kinds.map((k) => {
    const c = used.get(k) ?? 0;
    used.set(k, c + 1);
    return k * 4 + c;
  });
}

function baseView(): PlayerView {
  const { state } = createRound({ seed: 'ai-strategy-fixture', dealer: 0 });
  return projectViewForSeat(state, 0);
}

function emptyPlayers(
  base: PlayerView,
): [PublicPlayerView, PublicPlayerView, PublicPlayerView, PublicPlayerView] {
  return base.players.map((p) => ({
    ...p,
    melds: [],
    discards: [],
    flowers: [],
    handCount: 16,
    hand: undefined,
  })) as unknown as [PublicPlayerView, PublicPlayerView, PublicPlayerView, PublicPlayerView];
}

function createdMeld(kind: PublicPlayerView['melds'][number]['kind'], kinds: TileKind[]) {
  return { kind, tiles: makeTileIds(kinds) };
}

function makeSelfActionView(
  handKinds: TileKind[],
  overrides: Partial<PlayerView> = {},
  legalActionsOverride?: PlayerAction[],
): PlayerView {
  const base = baseView();
  const hand = makeTileIds(handKinds);
  const legalActions =
    legalActionsOverride ??
    hand.map<PlayerAction>((tile) => ({ type: 'discard', seat: 0, tile }));
  return {
    ...base,
    phase: 'self_action',
    turn: 0,
    hand,
    legalActions,
    players: emptyPlayers(base),
    config: { ...base.config, allowLigu: true },
    ...overrides,
  };
}

describe('heuristic AI strategy (Taiwan 16-tile)', () => {
  it('maximizes effective tile acceptance (ukeire) on a tenpai discard choice', () => {
    // 4 honor pungs + pair 中中 + 2m 3m 4m.
    // Discarding 4m waits on 1m/4m (7 live copies); discarding 2m waits on a dead 2m and 5m (4 live copies).
    const base = baseView();
    const players = emptyPlayers(base);
    players[1] = { ...players[1], discards: makeTileIds([1, 1, 1]), handCount: 13 };
    const view = makeSelfActionView(
      [27, 27, 27, 28, 28, 28, 29, 29, 29, 30, 30, 30, 31, 31, 1, 2, 3],
      { players },
    );

    for (const difficulty of ['normal', 'hard'] as const) {
      const action = createHeuristicBot(difficulty, 1).chooseAction(view);
      expect(action.type).toBe('discard');
      if (action.type === 'discard') {
        // 4m is kind 3 (1m=0, 2m=1, 3m=2, 4m=3)
        expect(Math.floor(action.tile / 4)).toBe(3);
      }
    }
  });

  it('hard AI prefers an opponent genbutsu over a live honor when waits are otherwise equal', () => {
    const base = baseView();
    const players = emptyPlayers(base);
    players[1] = {
      ...players[1],
      melds: [createdMeld('pung', [0, 0, 0]), createdMeld('pung', [3, 3, 3])],
      discards: makeTileIds([29]), // discarded 西 (kind 29) -> genbutsu
      handCount: 10,
    };
    players[2] = {
      ...players[2],
      melds: [createdMeld('pung', [6, 6, 6]), createdMeld('pung', [9, 9, 9])],
      discards: makeTileIds([5]),
      handCount: 10,
    };
    players[3] = {
      ...players[3],
      discards: makeTileIds([30]), // one 北 visible so live-copy counts match 西
      handCount: 15,
    };

    // 北 (kind 30) is listed first so the tie-break of normal picks the live tile
    const view = makeSelfActionView(
      [9, 10, 11, 12, 13, 14, 18, 19, 20, 17, 17, 22, 23, 24, 25, 30, 29],
      { players, remainingTiles: 16 },
    );

    const normalAction = createHeuristicBot('normal', 1).chooseAction(view);
    const hardAction = createHeuristicBot('hard', 1).chooseAction(view);

    expect(normalAction.type).toBe('discard');
    if (normalAction.type === 'discard') {
      expect(Math.floor(normalAction.tile / 4)).toBe(30);
    }
    expect(hardAction.type).toBe('discard');
    if (hardAction.type === 'discard') {
      expect(Math.floor(hardAction.tile / 4)).toBe(29);
    }
  });

  it('hard AI preserves a competitive concealed Ligu Ligu route instead of opening a meld', () => {
    const hand = makeTileIds([
      10, 12, 12, 12, 17, 17, 17, 17, 18, 18, 19, 19, 23, 23, 25, 26,
    ]);
    const base = baseView();
    const players = emptyPlayers(base);

    const pairKind = 18;
    const pungTiles = hand
      .filter((id) => Math.floor(id / 4) === pairKind)
      .slice(0, 2) as [TileId, TileId];
    const legalActions: PlayerAction[] = [
      { type: 'pung', seat: 0, tiles: pungTiles },
      { type: 'pass', seat: 0 },
    ];

    const view: PlayerView = {
      ...base,
      phase: 'claim_window',
      turn: 1,
      hand,
      legalActions,
      players,
      config: { ...base.config, allowLigu: true },
      pendingClaim: {
        kind: 'discard',
        fromSeat: 1,
        targetTile: pairKind * 4 + 2,
        eligibleSeats: [0],
        respondedSeats: [],
      },
    };

    // Normal (non-ligu-aware) opens to improve standard shanten; hard keeps 8-tai ligu alive.
    expect(createHeuristicBot('normal', 1).chooseAction(view).type).toBe('pung');
    expect(createHeuristicBot('hard', 1).chooseAction(view).type).toBe('pass');
  });

  it('hard AI avoids an added kong when an opponent likely has a tenpai robbing chance', () => {
    const base = baseView();
    const players = emptyPlayers(base);
    players[0] = {
      ...players[0],
      melds: [createdMeld('pung', [4, 4, 4])], // open pung of 5m (ids 16,17,18)
      handCount: 14,
    };
    players[1] = {
      ...players[1],
      melds: [createdMeld('pung', [0, 0, 0]), createdMeld('pung', [3, 3, 3])],
      handCount: 10,
    };

    const otherIds = makeTileIds([9, 10, 11, 12, 13, 14, 18, 19, 20, 17, 17, 24, 25]);
    const addedKongTile = 19; // fourth 5m
    const hand = [...otherIds, addedKongTile];
    const legalActions: PlayerAction[] = [
      { type: 'kong_added', seat: 0, tile: addedKongTile },
      ...hand.map<PlayerAction>((tile) => ({ type: 'discard', seat: 0, tile })),
    ];

    const view: PlayerView = {
      ...base,
      phase: 'self_action',
      turn: 0,
      hand,
      legalActions,
      players,
      config: { ...base.config, allowLigu: true },
    };

    expect(createHeuristicBot('normal', 1).chooseAction(view).type).toBe('kong_added');
    expect(createHeuristicBot('hard', 1).chooseAction(view).type).toBe('discard');
  });
});
