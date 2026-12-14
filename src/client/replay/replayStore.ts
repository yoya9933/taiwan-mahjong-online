import {
  applyAction,
  createRound,
  tileKindOf,
  tileLabel,
  type GameEvent,
  type PlayerAction,
  type RoundSettlement,
  type RoundState,
  type RuleConfig,
  type Seat,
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
    case 'declare_ready':
      return `${actor} 宣告咪幾，打出 ${tileLabel(tileKindOf(action.tile))}`;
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

export function buildReplayTimeline(record: ReplayRecord): ReplayFrame[] {
  const frames: ReplayFrame[] = [];
  const init = createRound({
    seed: record.seed,
    dealer: record.dealer,
    dealerStreak: record.dealerStreak,
    prevailingWind: record.prevailingWind,
    config: record.config,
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
    if (curState.phase === 'round_over') break;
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

  return frames;
}

export function listReplays(): ReplayRecord[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ReplayRecord[];
    return Array.isArray(parsed) ? parsed : [];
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
  const parsed = JSON.parse(raw) as Partial<ReplayRecord>;
  if (
    parsed.version !== 1 ||
    typeof parsed.seed !== 'string' ||
    !Array.isArray(parsed.actions) ||
    !Array.isArray(parsed.seatNames) ||
    parsed.seatNames.length !== 4
  ) {
    throw new Error('無效的台灣麻將牌譜 JSON 格式');
  }
  return parsed as ReplayRecord;
}

export function summarizeReplayResult(record: ReplayRecord): string {
  if (record.settlement.winType === 'exhaustive_draw') {
    return '流局';
  }
  return record.settlement.winners
    .map((w) => `${record.seatNames[w.winnerSeat]} ${w.breakdown.totalTai}台`)
    .join(' / ');
}
