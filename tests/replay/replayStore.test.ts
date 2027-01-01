import { describe, expect, it } from 'vitest';
import { createHeuristicBot } from '../../src/ai';
import {
  applyAction,
  createRound,
  projectViewForSeat,
  settleRound,
  STANDARD_TW16_CONFIG,
  type Seat,
} from '../../src/engine';
import {
  buildReplayTimeline,
  clampReplayStep,
  exportReplayJson,
  parseReplayJson,
  parseReplayListJson,
  summarizeReplayResult,
  type ReplayRecord,
} from '../../src/client/replay/replayStore';

function makeFinishedRecord(seed = 'replay-store-validation-seed'): ReplayRecord {
  const bots = [
    createHeuristicBot('normal', 5),
    createHeuristicBot('normal', 6),
    createHeuristicBot('normal', 7),
    createHeuristicBot('normal', 8),
  ];
  let { state } = createRound({
    seed,
    dealer: 0,
    dealerStreak: 0,
    prevailingWind: 0,
    config: STANDARD_TW16_CONFIG,
  });
  let guard = 0;
  while (state.phase !== 'round_over' && guard < 2000) {
    guard++;
    const actor: Seat =
      state.phase === 'self_action'
        ? state.turn
        : state.pendingClaim!.eligibleSeats.find(
            (s) => state.pendingClaim!.responses[s] === undefined,
          )!;
    const view = projectViewForSeat(state, actor);
    state = applyAction(state, bots[actor].chooseAction(view)).state;
  }
  expect(state.phase).toBe('round_over');
  const settlement = settleRound(state);
  return {
    version: 1,
    id: 'store-validation-replay',
    createdAt: 1_700_000_000_000,
    mode: 'single',
    roundNumber: 1,
    seed,
    dealer: 0,
    dealerStreak: 0,
    prevailingWind: 0,
    config: STANDARD_TW16_CONFIG,
    seatNames: ['東家', '南家', '西家', '北家'],
    seatCharacterIds: ['lin-qinghe', 'chen-yuxuan', 'su-yuqing', 'zhou-mingyuan'],
    scoresBefore: [20000, 20000, 20000, 20000],
    scoresAfter: [
      20000 + settlement.netDeltas[0],
      20000 + settlement.netDeltas[1],
      20000 + settlement.netDeltas[2],
      20000 + settlement.netDeltas[3],
    ],
    actions: state.actionLog,
    settlement,
  };
}

describe('replay import validation and timeline safety', () => {
  it('rejects blank, malformed, truncated JSON and missing fields with friendly errors', () => {
    expect(() => parseReplayJson('')).toThrow('請貼上牌譜 JSON 內容');
    expect(() => parseReplayJson('   \n\t ')).toThrow('請貼上牌譜 JSON 內容');
    expect(() => parseReplayJson('{bad json')).toThrow('牌譜 JSON 解析失敗');
    expect(() => parseReplayJson('{"version":1')).toThrow('牌譜 JSON 解析失敗');

    const valid = makeFinishedRecord();
    const raw = exportReplayJson(valid);
    expect(() => parseReplayJson(raw.slice(0, raw.length - 20))).toThrow('牌譜 JSON 解析失敗');

    expect(() => parseReplayJson('[]')).toThrow('無效的台灣麻將牌譜 JSON 格式');
    expect(() => parseReplayJson('null')).toThrow('無效的台灣麻將牌譜 JSON 格式');
    expect(() =>
      parseReplayJson(JSON.stringify({ ...valid, version: 2 })),
    ).toThrow('無效的台灣麻將牌譜 JSON 格式');
    expect(() =>
      parseReplayJson(JSON.stringify({ ...valid, settlement: undefined })),
    ).toThrow('無效的台灣麻將牌譜 JSON 格式');
    expect(() =>
      parseReplayJson(JSON.stringify({ ...valid, config: undefined })),
    ).toThrow('無效的台灣麻將牌譜 JSON 格式');
    expect(() =>
      parseReplayJson(JSON.stringify({ ...valid, seatCharacterIds: ['a', 'b'] })),
    ).toThrow('無效的台灣麻將牌譜 JSON 格式');
    expect(() =>
      parseReplayJson(JSON.stringify({ ...valid, scoresAfter: [1, 2, 3] })),
    ).toThrow('無效的台灣麻將牌譜 JSON 格式');
    expect(() =>
      parseReplayJson(JSON.stringify({ ...valid, actions: [...valid.actions, { type: 'bogus', seat: 0 }] })),
    ).toThrow('無效的台灣麻將牌譜 JSON 格式');
    expect(() =>
      parseReplayJson(JSON.stringify({ ...valid, actions: [{ type: 'discard', seat: 0, tile: 999 }] })),
    ).toThrow('無效的台灣麻將牌譜 JSON 格式');
    expect(() =>
      parseReplayJson(JSON.stringify({ ...valid, actions: [{ type: 'pung', seat: 0, tiles: [1] }] })),
    ).toThrow('無效的台灣麻將牌譜 JSON 格式');
  });

  it('accepts valid exported JSON with surrounding whitespace', () => {
    const record = makeFinishedRecord();
    const parsed = parseReplayJson(`  \n${exportReplayJson(record)}\n `);
    expect(parsed.id).toBe(record.id);
    expect(parsed.actions).toEqual(record.actions);
    expect(parsed.settlement).toEqual(record.settlement);
    expect(buildReplayTimeline(parsed).length).toBe(record.actions.length + 1);
  });

  it('rejects truncated, overlong, and settlement-mismatched action logs', () => {
    const record = makeFinishedRecord();
    expect(record.actions.length).toBeGreaterThan(1);

    expect(() =>
      buildReplayTimeline({ ...record, actions: record.actions.slice(0, -1) }),
    ).toThrow('牌譜動作紀錄不完整');

    expect(() =>
      buildReplayTimeline({ ...record, actions: [...record.actions, record.actions[0]] }),
    ).toThrow('牌譜動作紀錄超過對局長度');

    const tampered: ReplayRecord = {
      ...record,
      settlement: {
        ...record.settlement,
        netDeltas: [0, 0, 0, 0],
      },
    };
    expect(() => buildReplayTimeline(tampered)).toThrow('牌譜結算資料與動作紀錄不一致');
  });

  it('filters corrupted stored entries and tolerates missing or invalid storage JSON', () => {
    const record = makeFinishedRecord();
    expect(parseReplayListJson(null)).toEqual([]);
    expect(parseReplayListJson('')).toEqual([]);
    expect(parseReplayListJson('not-json')).toEqual([]);
    expect(parseReplayListJson('{"version":1}')).toEqual([]);

    const raw = JSON.stringify([
      record,
      { ...record, id: '' },
      { ...record, settlement: { winType: 'discard', winners: [], netDeltas: [0, 0, 0, 0] } },
      null,
      { ...record, id: 'second-record', mode: 'online', roomCode: 'ABC123' },
    ]);
    const list = parseReplayListJson(raw);
    expect(list.map((item) => item.id)).toEqual(['store-validation-replay', 'second-record']);
    expect(summarizeReplayResult(record)).toContain('台');
  });
});

describe('replay playback step clamping', () => {
  it('clamps out-of-range, fractional, and non-finite steps safely', () => {
    expect(clampReplayStep(-5, 10)).toBe(0);
    expect(clampReplayStep(0, 10)).toBe(0);
    expect(clampReplayStep(4.9, 10)).toBe(4);
    expect(clampReplayStep(10, 10)).toBe(9);
    expect(clampReplayStep(999, 10)).toBe(9);
    expect(clampReplayStep(Number.NaN, 10)).toBe(0);
    expect(clampReplayStep(Infinity, 10)).toBe(0);
    expect(clampReplayStep(0, 0)).toBe(0);
    expect(clampReplayStep(5, 0)).toBe(0);
    expect(clampReplayStep(2, 1)).toBe(0);
  });

  it('summarizes exhaustive draws', () => {
    const record = makeFinishedRecord();
    const drawRecord: ReplayRecord = {
      ...record,
      settlement: { winType: 'exhaustive_draw', winners: [], netDeltas: [0, 0, 0, 0] },
    };
    expect(summarizeReplayResult(drawRecord)).toBe('流局');
  });
});
