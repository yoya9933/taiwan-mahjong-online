import { getWaitingTiles } from '../hand/waits';
import { canWinLigu, getWinDecompositions } from '../hand/winCheck';
import type { RuleConfig } from '../rules/config';
import type { RoundState, Seat, TileId, Wind } from '../state';
import { tileKindOf } from '../tiles';
import { evaluateDecomposition, evaluateLiguWin } from './patterns';
import type {
  PaymentEntry,
  RoundSettlement,
  ScoreBreakdown,
  WinContext,
  WinnerSettlement,
} from './types';

function removeOneTile(hand: readonly TileId[], tile: TileId): TileId[] {
  const idx = hand.indexOf(tile);
  if (idx === -1) {
    throw new Error(`Winning tile ${tile} not found in self-draw hand`);
  }
  return [...hand.slice(0, idx), ...hand.slice(idx + 1)];
}

export function dealerBonusTai(
  dealer: Seat,
  dealerStreak: number,
  winner: Seat,
  payer: Seat,
  config: RuleConfig,
): number {
  if (winner !== dealer && payer !== dealer) return 0;
  return 1 + config.dealerStreakTaiPerLevel * dealerStreak;
}

export function scoreWin(ctx: WinContext): ScoreBreakdown {
  if (ctx.winType === 'eight_flowers') {
    return {
      items: [{ id: 'eight_flowers', name: '八仙過海', tai: 8 }],
      totalTai: 8,
      bestDecomposition: null,
    };
  }
  if (ctx.winType === 'seven_steal_one') {
    return {
      items: [{ id: 'seven_steal_one', name: '七搶一', tai: 8 }],
      totalTai: 8,
      bestDecomposition: null,
    };
  }

  const fullConcealedHand =
    ctx.winType === 'self_draw' ? [...ctx.hand] : [...ctx.hand, ctx.winningTile];
  const handBeforeWin =
    ctx.winType === 'self_draw' ? removeOneTile(ctx.hand, ctx.winningTile) : [...ctx.hand];

  const waitsBeforeWin = getWaitingTiles(handBeforeWin, ctx.melds.length, ctx.config.allowLigu);
  const decompositions = getWinDecompositions(fullConcealedHand, ctx.melds.length);
  const isLigu = ctx.config.allowLigu && canWinLigu(fullConcealedHand, ctx.melds.length);

  if (decompositions.length === 0 && !isLigu) {
    throw new Error(`Cannot score non-winning hand for seat ${ctx.winnerSeat}`);
  }

  let best: ScoreBreakdown | null = null;
  for (const decomp of decompositions) {
    const candidate = evaluateDecomposition(ctx, decomp, waitsBeforeWin);
    if (!best || candidate.totalTai > best.totalTai) {
      best = candidate;
    }
  }

  if (isLigu) {
    const liguCandidate = evaluateLiguWin(ctx, fullConcealedHand.map(tileKindOf));
    if (!best || liguCandidate.totalTai > best.totalTai) {
      best = liguCandidate;
    }
  }

  return best!;
}

export function settleRound(state: RoundState): RoundSettlement {
  if (state.phase !== 'round_over' || !state.result) {
    throw new Error('Cannot settle a round that is not over');
  }

  const { result, config, dealer, dealerStreak, prevailingWind } = state;

  if (result.winType === 'exhaustive_draw') {
    return {
      winType: 'exhaustive_draw',
      winners: [],
      netDeltas: [0, 0, 0, 0],
    };
  }

  const netDeltas: [number, number, number, number] = [0, 0, 0, 0];
  const winnerSettlements: WinnerSettlement[] = [];

  for (const winnerSeat of result.winners) {
    const player = state.players[winnerSeat];
    const seatWind = ((winnerSeat - dealer + 4) % 4) as Wind;
    const winningTile = result.winningTile!;

    const breakdown = scoreWin({
      winnerSeat,
      seatWind,
      prevailingWind,
      dealer,
      dealerStreak,
      hand: player.hand,
      melds: player.melds,
      flowers: player.flowers,
      winningTile,
      winType: result.winType,
      loserSeat: result.loser,
      isKongDraw: result.isKongDraw,
      isLastTile: result.isLastTile,
      isHeavenlyWin: result.earlyWinBySeat?.[winnerSeat] === 'heavenly',
      isEarthlyWin: result.earlyWinBySeat?.[winnerSeat] === 'earthly',
      isHumanWin: result.earlyWinBySeat?.[winnerSeat] === 'human',
      isHeavenlyReady: player.readyDeclaration === 'heavenly',
      isEarthlyReady: player.readyDeclaration === 'earthly',
      config,
    });

    const payers: Seat[] =
      result.winType === 'self_draw' || result.winType === 'eight_flowers'
        ? ([0, 1, 2, 3] as Seat[]).filter((s) => s !== winnerSeat)
        : [result.loser!];

    const paymentsFrom: PaymentEntry[] = [];
    for (const payer of payers) {
      const dealerExtraTai = dealerBonusTai(dealer, dealerStreak, winnerSeat, payer, config);
      const totalTai = breakdown.totalTai + dealerExtraTai;
      const amount = config.baseScore + totalTai * config.taiScore;

      paymentsFrom.push({
        fromSeat: payer,
        handTai: breakdown.totalTai,
        dealerExtraTai,
        totalTai,
        amount,
      });

      netDeltas[payer] -= amount;
      netDeltas[winnerSeat] += amount;
    }

    winnerSettlements.push({
      winnerSeat,
      breakdown,
      paymentsFrom,
    });
  }

  return {
    winType: result.winType,
    winners: winnerSettlements,
    netDeltas,
  };
}
