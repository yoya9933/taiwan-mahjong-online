import {
  applyAction,
  createRound,
  settleRound,
  tileKindOf,
  tileLabel,
  type GameEvent,
  type PlayerAction,
  type RoundSettlement,
  type RoundState,
  type RuleConfig,
  type Seat,
  type TileId,
  type Wind,
} from '../../engine';

export interface ReplayRecord {
  version: 1;
  id: string;
  createdAt: number;
  mode: 'single' | 'online';
  roomCode?: string;
  roundNumber: number;
  seed: string;
  dealer: Seat;
  dealerStreak: number;
  prevailingWind: Wind;
  config: RuleConfig;
  seatNames: [string, string, string, string];
  seatCharacterIds: [string, string, string, string];
  scoresBefore: [number, number, number, number];
  scoresAfter: [number, number, number, number];
  actions: PlayerAction[];
  settlement: RoundSettlement;
}

export interface ReplayFrame {
  stepIndex: number;
  state: RoundState;
  action: PlayerAction | null;
  events: GameEvent[];
  label: string;
  lastDiscard: { seat: Seat; tile: number } | null;
}

const STORAGE_KEY = 'twmj_replays_v1';
const MAX_REPLAYS = 30;
const MAX_REPLAY_ACTIONS = 10000;

const WIN_TYPES = new Set<RoundSettlement['winType']>([
  'self_draw',
  'discard',
  'rob_kong',
  'eight_flowers',
  'exhaustive_draw',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isSeatValue(value: unknown): value is Seat {
  return value === 0 || value === 1 || value === 2 || value === 3;
}

function isWindValue(value: unknown): value is Wind {
  return value === 0 || value === 1 || value === 2 || value === 3;
}

function isTileIdValue(value: unknown): value is TileId {
  return isFiniteNumber(value) && Number.isInteger(value) && value >= 0 && value < 144;
}

function isStringTuple4(value: unknown): value is [string, string, string, string] {
  return (
    Array.isArray(value) && value.length === 4 && value.every((item) => typeof item === 'string')
  );
}

function isNumberTuple4(value: unknown): value is [number, number, number, number] {
  return Array.isArray(value) && value.length === 4 && value.every(isFiniteNumber);
}

function invalidReplay(): never {
  throw new Error('無效的台灣麻將牌譜 JSON 格式');
}

function validateRuleConfig(value: unknown): RuleConfig {
  if (!isRecord(value)) invalidReplay();

  const booleanKeys = [
    'allowMultiWin',
    'allowLigu',
    'strictFuriten',
    'flowersEnabled',
    'allFlowersCount',
  ] as const;
  for (const key of booleanKeys) {
    if (typeof value[key] !== 'boolean') invalidReplay();
  }
  if (
    value.lastDiscardWinOnly !== undefined &&
    typeof value.lastDiscardWinOnly !== 'boolean'
  ) {
    invalidReplay();
  }

  const numericKeys = [
    'baseScore',
    'taiScore',
    'dealerStreakTaiPerLevel',
    'menQingSelfDrawTai',
  ] as const;
  for (const key of numericKeys) {
    if (!isFiniteNumber(value[key]) || value[key] < 0) invalidReplay();
  }
  if (
    !isFiniteNumber(value.turnTimeoutSec) ||
    value.turnTimeoutSec <= 0 ||
    !isFiniteNumber(value.claimTimeoutSec) ||
    value.claimTimeoutSec <= 0
  ) {
    invalidReplay();
  }
  if (
    !isFiniteNumber(value.reservedWallTiles) ||
    !Number.isInteger(value.reservedWallTiles) ||
    value.reservedWallTiles < 0 ||
    value.reservedWallTiles > 144
  ) {
    invalidReplay();
  }

  return {
    reservedWallTiles: value.reservedWallTiles,
    allowMultiWin: value.allowMultiWin as boolean,
    ...(value.lastDiscardWinOnly !== undefined
      ? { lastDiscardWinOnly: value.lastDiscardWinOnly as boolean }
      : {}),
    allowLigu: value.allowLigu as boolean,
    strictFuriten: value.strictFuriten as boolean,
    flowersEnabled: value.flowersEnabled as boolean,
    allFlowersCount: value.allFlowersCount as boolean,
    baseScore: value.baseScore as number,
    taiScore: value.taiScore as number,
    dealerStreakTaiPerLevel: value.dealerStreakTaiPerLevel as number,
    menQingSelfDrawTai: value.menQingSelfDrawTai as number,
    turnTimeoutSec: value.turnTimeoutSec as number,
    claimTimeoutSec: value.claimTimeoutSec as number,
  };
}

function validateTileTuple(value: unknown, length: number): TileId[] {
  if (
    !Array.isArray(value) ||
    value.length !== length ||
    !value.every(isTileIdValue)
  ) {
    invalidReplay();
  }
  return value as TileId[];
}

function validateAction(value: unknown): PlayerAction {
  if (!isRecord(value) || !isSeatValue(value.seat)) invalidReplay();
  const seat = value.seat;
  switch (value.type) {
    case 'discard': {
      if (!isTileIdValue(value.tile)) invalidReplay();
      return { type: 'discard', seat, tile: value.tile };
    }
    case 'win_self':
      return { type: 'win_self', seat };
    case 'pass':
      return { type: 'pass', seat };
    case 'win_discard':
      return { type: 'win_discard', seat };
    case 'kong_added': {
      if (!isTileIdValue(value.tile)) invalidReplay();
      return { type: 'kong_added', seat, tile: value.tile };
    }
    case 'kong_concealed': {
      const tiles = validateTileTuple(value.tiles, 4);
      return {
        type: 'kong_concealed',
        seat,
        tiles: tiles as [TileId, TileId, TileId, TileId],
      };
    }
    case 'kong_exposed': {
      const tiles = validateTileTuple(value.tiles, 3);
      return {
        type: 'kong_exposed',
        seat,
        tiles: tiles as [TileId, TileId, TileId],
      };
    }
    case 'pung': {
      const tiles = validateTileTuple(value.tiles, 2);
      return { type: 'pung', seat, tiles: tiles as [TileId, TileId] };
    }
    case 'chow': {
      const tiles = validateTileTuple(value.tiles, 2);
      return { type: 'chow', seat, tiles: tiles as [TileId, TileId] };
    }
    default:
      invalidReplay();
  }
}

function validatePayment(value: unknown): RoundSettlement['winners'][number]['paymentsFrom'][number] {
  if (!isRecord(value) || !isSeatValue(value.fromSeat)) invalidReplay();
  const numericKeys = ['handTai', 'dealerExtraTai', 'totalTai', 'amount'] as const;
  for (const key of numericKeys) {
    if (!isFiniteNumber(value[key])) invalidReplay();
  }
  return {
    fromSeat: value.fromSeat,
    handTai: value.handTai as number,
    dealerExtraTai: value.dealerExtraTai as number,
    totalTai: value.totalTai as number,
    amount: value.amount as number,
  };
}

function validateWinner(value: unknown): RoundSettlement['winners'][number] {
  if (!isRecord(value) || !isSeatValue(value.winnerSeat) || !isRecord(value.breakdown)) {
    invalidReplay();
  }
  const breakdownRaw = value.breakdown;
  if (!isFiniteNumber(breakdownRaw.totalTai) || !Array.isArray(breakdownRaw.items)) {
    invalidReplay();
  }
  const items = breakdownRaw.items.map((item) => {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      typeof item.name !== 'string' ||
      !isFiniteNumber(item.tai)
    ) {
      invalidReplay();
    }
    return {
      id: item.id,
      name: item.name,
      tai: item.tai,
      ...(typeof item.detail === 'string' ? { detail: item.detail } : {}),
    };
  });
  let bestDecomposition: RoundSettlement['winners'][number]['breakdown']['bestDecomposition'] =
    null;
  if (breakdownRaw.bestDecomposition !== null && breakdownRaw.bestDecomposition !== undefined) {
    if (!isRecord(breakdownRaw.bestDecomposition)) invalidReplay();
    bestDecomposition =
      breakdownRaw.bestDecomposition as unknown as RoundSettlement['winners'][number]['breakdown']['bestDecomposition'];
  }
  if (!Array.isArray(value.paymentsFrom)) invalidReplay();
  const paymentsFrom = value.paymentsFrom.map(validatePayment);

  return {
    winnerSeat: value.winnerSeat,
    breakdown: {
      items,
      totalTai: breakdownRaw.totalTai as number,
      bestDecomposition,
    },
    paymentsFrom,
  };
}

function validateSettlement(value: unknown): RoundSettlement {
  if (
    !isRecord(value) ||
    typeof value.winType !== 'string' ||
    !WIN_TYPES.has(value.winType as RoundSettlement['winType']) ||
    !isNumberTuple4(value.netDeltas) ||
    !Array.isArray(value.winners)
  ) {
    invalidReplay();
  }
  const winners = value.winners.map(validateWinner);
  if (value.winType === 'exhaustive_draw') {
    if (winners.length !== 0) invalidReplay();
  } else if (winners.length === 0) {
    invalidReplay();
  }
  const netDeltas = [
    value.netDeltas[0],
    value.netDeltas[1],
    value.netDeltas[2],
    value.netDeltas[3],
  ] as [number, number, number, number];
  if (netDeltas.reduce((sum, delta) => sum + delta, 0) !== 0) {
    invalidReplay();
  }
  return {
    winType: value.winType as RoundSettlement['winType'],
    winners,
    netDeltas,
  };
}

function validateReplayRecord(input: unknown): ReplayRecord {
  if (!isRecord(input)) invalidReplay();
  if (input.version !== 1) invalidReplay();
  if (typeof input.id !== 'string' || input.id.trim().length === 0) invalidReplay();
  if (!isFiniteNumber(input.createdAt)) invalidReplay();
  if (input.mode !== 'single' && input.mode !== 'online') invalidReplay();
  if (input.roomCode !== undefined && typeof input.roomCode !== 'string') invalidReplay();
  if (
    !isFiniteNumber(input.roundNumber) ||
    !Number.isInteger(input.roundNumber) ||
    input.roundNumber < 1
  ) {
    invalidReplay();
  }
  if (typeof input.seed !== 'string' || input.seed.trim().length === 0) invalidReplay();
  if (!isSeatValue(input.dealer) || !isWindValue(input.prevailingWind)) invalidReplay();
  if (
    !isFiniteNumber(input.dealerStreak) ||
    !Number.isInteger(input.dealerStreak) ||
    input.dealerStreak < 0
  ) {
    invalidReplay();
  }
  const config = validateRuleConfig(input.config);
  if (
    !isStringTuple4(input.seatNames) ||
    !isStringTuple4(input.seatCharacterIds) ||
    !isNumberTuple4(input.scoresBefore) ||
    !isNumberTuple4(input.scoresAfter)
  ) {
    invalidReplay();
  }
  if (!Array.isArray(input.actions) || input.actions.length > MAX_REPLAY_ACTIONS) {
    invalidReplay();
  }
  const actions = input.actions.map(validateAction);
  const settlement = validateSettlement(input.settlement);

  return {
    version: 1,
    id: input.id,
    createdAt: input.createdAt,
    mode: input.mode,
    ...(input.roomCode !== undefined ? { roomCode: input.roomCode } : {}),
    roundNumber: input.roundNumber,
    seed: input.seed,
    dealer: input.dealer,
    dealerStreak: input.dealerStreak,
    prevailingWind: input.prevailingWind,
    config,
    seatNames: [...input.seatNames] as [string, string, string, string],
    seatCharacterIds: [...input.seatCharacterIds] as [string, string, string, string],
    scoresBefore: [...input.scoresBefore] as [number, number, number, number],
    scoresAfter: [...input.scoresAfter] as [number, number, number, number],
    actions,
    settlement,
  };
}

export function describeAction(
  action: PlayerAction | null,
  events: GameEvent[],
  seatNames: [string, string, string, string],
): string {
  if (!action) {
    return '開局配牌與補花完成';
  }
  const actor = seatNames[action.seat] ?? `座位 ${action.seat + 1}`;
  switch (action.type) {
    case 'discard':
      return `${actor} 打出 ${tileLabel(tileKindOf(action.tile))}`;
    case 'chow':
      return `${actor} 吃牌`;
    case 'pung':
      return `${actor} 碰牌`;
    case 'kong_exposed':
      return `${actor} 明槓`;
    case 'kong_concealed':
      return `${actor} 暗槓 ${tileLabel(tileKindOf(action.tiles[0]))}`;
    case 'kong_added':
      return `${actor} 加槓 ${tileLabel(tileKindOf(action.tile))}`;
    case 'win_self': {
      const ev = events.find((e) => e.type === 'self_win');
      if (ev && ev.type === 'self_win') {
        if (ev.isEightFlowers) return `${actor} 八仙過海！`;
        if (ev.isKongDraw) return `${actor} 槓上開花自摸！`;
      }
      return `${actor} 自摸胡牌！`;
    }
    case 'win_discard': {
      const ev = events.find((e) => e.type === 'claimed_win');
      if (ev && ev.type === 'claimed_win' && ev.isRobKong) {
        return `${actor} 搶槓胡！`;
      }
      return `${actor} 胡牌！`;
    }
    case 'pass':
      return `${actor} 過`;
  }
}

function settlementsEquivalent(a: RoundSettlement, b: RoundSettlement): boolean {
  if (a.winType !== b.winType) return false;
  if (a.netDeltas.some((delta, index) => delta !== b.netDeltas[index])) return false;
  if (a.winners.length !== b.winners.length) return false;
  return a.winners.every((winner, index) => {
    const other = b.winners[index];
    if (
      winner.winnerSeat !== other.winnerSeat ||
      winner.breakdown.totalTai !== other.breakdown.totalTai ||
      winner.breakdown.items.length !== other.breakdown.items.length ||
      winner.paymentsFrom.length !== other.paymentsFrom.length
    ) {
      return false;
    }
    if (
      winner.breakdown.items.some(
        (item, itemIndex) =>
          item.id !== other.breakdown.items[itemIndex].id ||
          item.tai !== other.breakdown.items[itemIndex].tai,
      )
    ) {
      return false;
    }
    return winner.paymentsFrom.every((payment, paymentIndex) => {
      const otherPayment = other.paymentsFrom[paymentIndex];
      return (
        payment.fromSeat === otherPayment.fromSeat &&
        payment.totalTai === otherPayment.totalTai &&
        payment.amount === otherPayment.amount
      );
    });
  });
}

export function clampReplayStep(step: number, frameCount: number): number {
  if (!Number.isFinite(step) || frameCount <= 0) return 0;
  return Math.min(Math.max(0, Math.trunc(step)), frameCount - 1);
}

export function buildReplayTimeline(record: ReplayRecord): ReplayFrame[] {
  const frames: ReplayFrame[] = [];
  const init = createRound({
    seed: record.seed,
    dealer: record.dealer,
    dealerStreak: record.dealerStreak,
    prevailingWind: record.prevailingWind,
    config: { ...record.config, lastDiscardWinOnly: record.config.lastDiscardWinOnly ?? false },
  });

  let curState = init.state;
  let lastDiscard: { seat: Seat; tile: number } | null = null;

  frames.push({
    stepIndex: 0,
    state: curState,
    action: null,
    events: init.events,
    label: describeAction(null, init.events, record.seatNames),
    lastDiscard: null,
  });

  for (let i = 0; i < record.actions.length; i++) {
    const act = record.actions[i];
    if (curState.phase === 'round_over') {
      throw new Error('牌譜動作紀錄超過對局長度');
    }
    const res = applyAction(curState, act);
    curState = res.state;

    for (const ev of res.events) {
      if (ev.type === 'tile_discarded') {
        lastDiscard = { seat: ev.seat, tile: ev.tile };
      } else if (
        (ev.type === 'meld_declared' && ev.fromSeat !== undefined) ||
        ev.type === 'claimed_win'
      ) {
        lastDiscard = null;
      }
    }

    // Skip silent intermediate pass frames only if we want, or keep all for exact 1:1 action stepping.
    // Keeping every non-pass action plus final step makes stepping feel crisp while staying 100% deterministic.
    frames.push({
      stepIndex: frames.length,
      state: curState,
      action: act,
      events: res.events,
      label: describeAction(act, res.events, record.seatNames),
      lastDiscard,
    });
  }

  if (curState.phase !== 'round_over') {
    throw new Error('牌譜動作紀錄不完整，對局尚未結束');
  }
  if (!settlementsEquivalent(settleRound(curState), record.settlement)) {
    throw new Error('牌譜結算資料與動作紀錄不一致');
  }

  return frames;
}

export function parseReplayListJson(raw: string | null): ReplayRecord[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const records: ReplayRecord[] = [];
  for (const item of parsed) {
    try {
      records.push(validateReplayRecord(item));
    } catch {
      // Drop corrupted or incompatible entries instead of breaking the whole list.
    }
  }
  return records;
}

export function listReplays(): ReplayRecord[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return parseReplayListJson(raw);
  } catch {
    return [];
  }
}

export function saveReplay(record: ReplayRecord): ReplayRecord[] {
  const existing = listReplays().filter((r) => r.id !== record.id);
  const next = [record, ...existing].slice(0, MAX_REPLAYS);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota errors
  }
  return next;
}

export function deleteReplay(id: string): ReplayRecord[] {
  const next = listReplays().filter((r) => r.id !== id);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export function exportReplayJson(record: ReplayRecord): string {
  return JSON.stringify(record, null, 2);
}

export function parseReplayJson(raw: string): ReplayRecord {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    throw new Error('請貼上牌譜 JSON 內容');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.trim());
  } catch {
    throw new Error('牌譜 JSON 解析失敗，格式錯誤或內容被截斷');
  }
  return validateReplayRecord(parsed);
}

export function summarizeReplayResult(record: ReplayRecord): string {
  if (record.settlement.winType === 'exhaustive_draw') {
    return '流局';
  }
  if (record.settlement.winners.length === 0) {
    return '無效結算';
  }
  return record.settlement.winners
    .map((w) => {
      const name = record.seatNames[w.winnerSeat] ?? `座位 ${w.winnerSeat + 1}`;
      return `${name} ${w.breakdown.totalTai}台`;
    })
    .join(' / ');
}
