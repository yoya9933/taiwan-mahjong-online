import { getLegalActions, isSameAction } from './actions';
import { buildClaimWindow, drawableRemaining, resolveClaimResponses } from './claims';
import { isEightFlowersWin } from './hand/winCheck';
import { firstTurnIntact, hasDiscarded } from './firstTurn';
import { STANDARD_TW16_CONFIG } from './rules/presets';
import {
  nextSeat,
  type ClaimResponseAction,
  type CreateRoundParams,
  type GameEvent,
  type Meld,
  type PlayerAction,
  type PlayerState,
  type RoundState,
  type Seat,
  type TransitionResult,
} from './state';
import { isFlower, sortTileIds, tileKindOf, type TileId } from './tiles';
import { shuffleTileIds } from './wall';

function cloneState(state: RoundState): RoundState {
  return {
    ...state,
    wall: state.wall,
    players: [
      {
        ...state.players[0],
        hand: [...state.players[0].hand],
        melds: state.players[0].melds.map((m) => ({ ...m, tiles: [...m.tiles] })),
        flowers: [...state.players[0].flowers],
        discards: [...state.players[0].discards],
      },
      {
        ...state.players[1],
        hand: [...state.players[1].hand],
        melds: state.players[1].melds.map((m) => ({ ...m, tiles: [...m.tiles] })),
        flowers: [...state.players[1].flowers],
        discards: [...state.players[1].discards],
      },
      {
        ...state.players[2],
        hand: [...state.players[2].hand],
        melds: state.players[2].melds.map((m) => ({ ...m, tiles: [...m.tiles] })),
        flowers: [...state.players[2].flowers],
        discards: [...state.players[2].discards],
      },
      {
        ...state.players[3],
        hand: [...state.players[3].hand],
        melds: state.players[3].melds.map((m) => ({ ...m, tiles: [...m.tiles] })),
        flowers: [...state.players[3].flowers],
        discards: [...state.players[3].discards],
      },
    ],
    pendingClaim: state.pendingClaim
      ? {
          ...state.pendingClaim,
          eligibleSeats: [...state.pendingClaim.eligibleSeats],
          winEligibleSeats: [...state.pendingClaim.winEligibleSeats],
          responses: { ...state.pendingClaim.responses },
        }
      : null,
    result: state.result ? { ...state.result, winners: [...state.result.winners] } : null,
    actionLog: [...state.actionLog],
  };
}

function removeTileFromArray(arr: TileId[], tile: TileId): void {
  const idx = arr.indexOf(tile);
  if (idx === -1) {
    throw new Error(`Tile ${tile} not found in target array`);
  }
  arr.splice(idx, 1);
}

function removeTilesFromHand(player: PlayerState, tiles: readonly TileId[]): void {
  for (const t of tiles) {
    removeTileFromArray(player.hand, t);
  }
}

function endExhaustiveDraw(state: RoundState, events: GameEvent[]): void {
  state.phase = 'round_over';
  state.pendingClaim = null;
  state.result = {
    winType: 'exhaustive_draw',
    winners: [],
  };
  events.push({ type: 'exhaustive_draw' });
}

function replaceInitialFlowers(state: RoundState, events: GameEvent[]): boolean {
  for (let offset = 0; offset < 4; offset++) {
    const seat = nextSeat(state.dealer, offset);
    const player = state.players[seat];

    while (true) {
      const flowerIdx = player.hand.findIndex((id) => isFlower(tileKindOf(id)));
      if (flowerIdx === -1) break;

      const [flowerTile] = player.hand.splice(flowerIdx, 1);
      player.flowers.push(flowerTile);
      events.push({ type: 'flower_replaced', seat, flower: flowerTile });

      if (isEightFlowersWin(player.flowers)) {
        state.phase = 'round_over';
        state.result = {
          winType: 'eight_flowers',
          winners: [seat],
          winningTile: flowerTile,
        };
        events.push({
          type: 'self_win',
          seat,
          tile: flowerTile,
          isEightFlowers: true,
          isKongDraw: false,
        });
        return false;
      }

      if (drawableRemaining(state) <= 0) {
        endExhaustiveDraw(state, events);
        return false;
      }

      const replacement = state.wall[state.wallTail--];
      if (seat === state.dealer && state.lastDrawnTile === flowerTile) state.lastDrawnTile = replacement;
      player.hand.push(replacement);
      events.push({ type: 'tile_drawn', seat, fromTail: true });
    }
  }
  return true;
}

function enterDrawTurn(
  state: RoundState,
  seat: Seat,
  fromTail: boolean,
  isKongDraw: boolean,
  events: GameEvent[],
): void {
  const player = state.players[seat];
  let currentFromTail = fromTail;

  while (true) {
    if (drawableRemaining(state) <= 0) {
      endExhaustiveDraw(state, events);
      return;
    }

    const drawn = currentFromTail ? state.wall[state.wallTail--] : state.wall[state.wallHead++];
    player.furitenUntilDraw = false;
    events.push({ type: 'tile_drawn', seat, fromTail: currentFromTail });

    if (state.config.flowersEnabled && isFlower(tileKindOf(drawn))) {
      player.flowers.push(drawn);
      events.push({ type: 'flower_replaced', seat, flower: drawn });

      if (isEightFlowersWin(player.flowers)) {
        state.phase = 'round_over';
        state.pendingClaim = null;
        state.turn = seat;
        state.lastDrawnTile = drawn;
        state.lastDrawWasKongReplacement = isKongDraw;
        state.result = {
          winType: 'eight_flowers',
          winners: [seat],
          winningTile: drawn,
        };
        events.push({
          type: 'self_win',
          seat,
          tile: drawn,
          isEightFlowers: true,
          isKongDraw: false,
        });
        return;
      }

      currentFromTail = true;
      continue;
    }

    player.hand.push(drawn);
    state.turn = seat;
    state.phase = 'self_action';
    state.pendingClaim = null;
    state.lastDrawnTile = drawn;
    state.lastDrawWasKongReplacement = isKongDraw;
    return;
  }
}

export function createRound(params: CreateRoundParams): TransitionResult {
  const config = { ...STANDARD_TW16_CONFIG, ...params.config };
  const dealer: Seat = params.dealer ?? 0;
  const dealerStreak = params.dealerStreak ?? 0;
  const prevailingWind = params.prevailingWind ?? 0;
  const wall = shuffleTileIds(params.seed);

  const players: [PlayerState, PlayerState, PlayerState, PlayerState] = [
    { seat: 0, hand: [], melds: [], flowers: [], discards: [], furitenUntilDraw: false },
    { seat: 1, hand: [], melds: [], flowers: [], discards: [], furitenUntilDraw: false },
    { seat: 2, hand: [], melds: [], flowers: [], discards: [], furitenUntilDraw: false },
    { seat: 3, hand: [], melds: [], flowers: [], discards: [], furitenUntilDraw: false },
  ];

  let wallHead = 0;
  for (let round = 0; round < 4; round++) {
    for (let offset = 0; offset < 4; offset++) {
      const seat = nextSeat(dealer, offset);
      for (let k = 0; k < 4; k++) {
        players[seat].hand.push(wall[wallHead++]);
      }
    }
  }
  const dealerExtra = wall[wallHead++];
  players[dealer].hand.push(dealerExtra);

  const state: RoundState = {
    wall,
    wallHead,
    wallTail: wall.length - 1,
    dealer,
    dealerStreak,
    prevailingWind,
    turn: dealer,
    phase: 'self_action',
    players,
    pendingClaim: null,
    lastDrawnTile: dealerExtra,
    lastDrawWasKongReplacement: false,
    result: null,
    config,
    rngSeed: params.seed,
    actionLog: [],
  };

  const events: GameEvent[] = [
    { type: 'round_started', dealer, dealerStreak, prevailingWind },
  ];

  if (config.flowersEnabled) {
    const ok = replaceInitialFlowers(state, events);
    if (!ok) {
      return { state, events };
    }
  }

  for (const p of state.players) {
    p.hand = sortTileIds(p.hand);
  }
  // Preserve the actual extra dealer tile (or its flower replacement), not
  // the highest tile after sorting. Replay and auto-discard share this value.

  return { state, events };
}

function finalizePendingClaim(state: RoundState, events: GameEvent[]): void {
  const window = state.pendingClaim;
  if (!window) return;

  const resolution = resolveClaimResponses(window, state.config.allowMultiWin);

  if (state.config.strictFuriten) {
    for (const winSeat of window.winEligibleSeats) {
      const resp = window.responses[winSeat];
      const won = resolution.kind === 'win' && resolution.winners.includes(winSeat);
      if (!won && resp?.type === 'pass') {
        state.players[winSeat].furitenUntilDraw = true;
      }
    }
  }

  if (resolution.kind === 'win') {
    const isRobKong = window.kind === 'rob_kong';
    if (!isRobKong) {
      removeTileFromArray(state.players[window.fromSeat].discards, window.targetTile);
    }
    const isLastTile = drawableRemaining(state) === 0;
    state.phase = 'round_over';
    state.pendingClaim = null;
    state.result = {
      winType: isRobKong ? 'rob_kong' : 'discard',
      winners: resolution.winners,
      loser: window.fromSeat,
      winningTile: window.targetTile,
      isLastTile,
      earlyWinBySeat: !isRobKong && firstTurnIntact(state)
        ? Object.fromEntries(resolution.winners.filter(seat => !hasDiscarded(state, seat))
            .map(seat => [seat, 'human' as const]))
        : {},
    };
    events.push({
      type: 'claimed_win',
      winners: resolution.winners,
      fromSeat: window.fromSeat,
      tile: window.targetTile,
      isRobKong,
    });
    return;
  }

  if (resolution.kind === 'meld') {
    const action = resolution.action;
    const claimer = state.players[action.seat];
    removeTileFromArray(state.players[window.fromSeat].discards, window.targetTile);
    removeTilesFromHand(claimer, action.tiles);

    const meldTiles = sortTileIds([...action.tiles, window.targetTile]);
    const meld: Meld = {
      kind: action.type,
      tiles: meldTiles,
      fromSeat: window.fromSeat,
      claimedTile: window.targetTile,
    };
    claimer.melds.push(meld);
    events.push({
      type: 'meld_declared',
      seat: action.seat,
      kind: action.type,
      tiles: meldTiles,
      fromSeat: window.fromSeat,
    });

    state.pendingClaim = null;
    if (action.type === 'kong_exposed') {
      enterDrawTurn(state, action.seat, true, true, events);
    } else {
      state.turn = action.seat;
      state.phase = 'self_action';
      state.lastDrawnTile = null;
      state.lastDrawWasKongReplacement = false;
    }
    return;
  }

  // Everyone passed
  state.pendingClaim = null;
  if (window.kind === 'rob_kong') {
    const kongPlayer = state.players[window.fromSeat];
    const meld = kongPlayer.melds[window.addedKongMeldIndex!];
    meld.kind = 'kong_added';
    meld.tiles = sortTileIds([...meld.tiles, window.targetTile]);
    events.push({
      type: 'meld_declared',
      seat: window.fromSeat,
      kind: 'kong_added',
      tiles: [...meld.tiles],
    });
    enterDrawTurn(state, window.fromSeat, true, true, events);
    return;
  }

  enterDrawTurn(state, nextSeat(window.fromSeat, 1), false, false, events);
}

export function applyAction(prevState: RoundState, action: PlayerAction): TransitionResult {
  const legal = getLegalActions(prevState, action.seat);
  if (!legal.some((candidate) => isSameAction(candidate, action))) {
    throw new Error(
      `Illegal action ${action.type} for seat ${action.seat} in phase ${prevState.phase} (turn=${prevState.turn})`,
    );
  }

  const state = cloneState(prevState);
  state.actionLog.push(action);
  const events: GameEvent[] = [];

  if (state.phase === 'self_action') {
    const player = state.players[action.seat];

    switch (action.type) {
      case 'win_self': {
        const winningTile = state.lastDrawnTile ?? player.hand[player.hand.length - 1];
        const isLastTile = drawableRemaining(state) === 0;
        state.phase = 'round_over';
        state.result = {
          winType: 'self_draw',
          winners: [action.seat],
          winningTile,
          isKongDraw: state.lastDrawWasKongReplacement,
          isLastTile,
          earlyWinBySeat: firstTurnIntact(state) && !hasDiscarded(state, action.seat)
            ? { [action.seat]: action.seat === state.dealer ? 'heavenly' : 'earthly' }
            : {},
        };
        events.push({
          type: 'self_win',
          seat: action.seat,
          tile: winningTile,
          isEightFlowers: false,
          isKongDraw: state.lastDrawWasKongReplacement,
        });
        return { state, events };
      }

      case 'kong_concealed': {
        removeTilesFromHand(player, action.tiles);
        const sortedTiles = sortTileIds(action.tiles);
        player.melds.push({
          kind: 'kong_concealed',
          tiles: sortedTiles,
        });
        events.push({
          type: 'meld_declared',
          seat: action.seat,
          kind: 'kong_concealed',
          tiles: sortedTiles,
        });
        enterDrawTurn(state, action.seat, true, true, events);
        return { state, events };
      }

      case 'kong_added': {
        const targetKind = tileKindOf(action.tile);
        const meldIndex = player.melds.findIndex(
          (m) => m.kind === 'pung' && tileKindOf(m.tiles[0]) === targetKind,
        );
        if (meldIndex === -1) {
          throw new Error(`No matching pung meld for kong_added tile ${action.tile}`);
        }
        removeTileFromArray(player.hand, action.tile);
        state.lastDrawnTile = null;
        state.lastDrawWasKongReplacement = false;

        const robWindow = buildClaimWindow(state, action.seat, action.tile, 'rob_kong', meldIndex);
        if (robWindow) {
          state.phase = 'claim_window';
          state.pendingClaim = robWindow;
          return { state, events };
        }

        const meld = player.melds[meldIndex];
        meld.kind = 'kong_added';
        meld.tiles = sortTileIds([...meld.tiles, action.tile]);
        events.push({
          type: 'meld_declared',
          seat: action.seat,
          kind: 'kong_added',
          tiles: [...meld.tiles],
        });
        enterDrawTurn(state, action.seat, true, true, events);
        return { state, events };
      }

      case 'declare_ready':
      case 'discard': {
        if (action.type === 'declare_ready') {
          player.readyDeclaration = action.seat === state.dealer ? 'heavenly' : 'earthly';
          events.push({ type: 'ready_declared', seat: action.seat, declaration: player.readyDeclaration });
        }
        removeTileFromArray(player.hand, action.tile);
        player.discards.push(action.tile);
        state.lastDrawnTile = null;
        state.lastDrawWasKongReplacement = false;
        events.push({ type: 'tile_discarded', seat: action.seat, tile: action.tile });

        const claimWindow = buildClaimWindow(state, action.seat, action.tile, 'discard');
        if (claimWindow) {
          state.phase = 'claim_window';
          state.pendingClaim = claimWindow;
          return { state, events };
        }

        enterDrawTurn(state, nextSeat(action.seat, 1), false, false, events);
        return { state, events };
      }
    }
  }

  if (state.phase === 'claim_window') {
    const window = state.pendingClaim!;
    const response = action as ClaimResponseAction;
    window.responses[action.seat] = response;
    if (response.type === 'pass') {
      events.push({ type: 'player_passed', seat: action.seat });
    }

    const allResponded = window.eligibleSeats.every((s) => window.responses[s] !== undefined);
    if (allResponded) {
      finalizePendingClaim(state, events);
    }
    return { state, events };
  }

  throw new Error(`Unexpected phase ${state.phase}`);
}

export function resolveClaimTimeout(prevState: RoundState): TransitionResult {
  if (prevState.phase !== 'claim_window' || !prevState.pendingClaim) {
    return { state: prevState, events: [] };
  }
  let current = prevState;
  const allEvents: GameEvent[] = [];

  for (const seat of prevState.pendingClaim.eligibleSeats) {
    if (current.phase !== 'claim_window' || !current.pendingClaim) break;
    if (current.pendingClaim.responses[seat] === undefined) {
      const res = applyAction(current, { type: 'pass', seat });
      current = res.state;
      allEvents.push(...res.events);
    }
  }
  return { state: current, events: allEvents };
}
