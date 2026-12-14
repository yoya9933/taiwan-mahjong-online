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
  exportReplayJson,
  parseReplayJson,
  type ReplayRecord,
} from '../../src/client/replay/replayStore';

describe('Deterministic Replay Timeline (M5)', () => {
  it('reconstructs every frame and final settlement identically from seed + actionLog', () => {
    const bots = [
      createHeuristicBot('normal', 11),
      createHeuristicBot('normal', 22),
      createHeuristicBot('normal', 33),
      createHeuristicBot('normal', 44),
    ];

    const seed = 'replay-determinism-seed-42';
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
      let actor: Seat;
      if (state.phase === 'self_action') {
        actor = state.turn;
      } else {
        actor = state.pendingClaim!.eligibleSeats.find(
          (s) => state.pendingClaim!.responses[s] === undefined,
        )!;
      }
      const view = projectViewForSeat(state, actor);
      const action = bots[actor].chooseAction(view);
      state = applyAction(state, action).state;
    }

    expect(state.phase).toBe('round_over');
    const liveSettlement = settleRound(state);

    const record: ReplayRecord = {
      version: 1,
      id: 'test-replay-1',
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
        20000 + liveSettlement.netDeltas[0],
        20000 + liveSettlement.netDeltas[1],
        20000 + liveSettlement.netDeltas[2],
        20000 + liveSettlement.netDeltas[3],
      ],
      actions: state.actionLog,
      settlement: liveSettlement,
    };

    // Round-trip JSON export/import
    const roundTripped = parseReplayJson(exportReplayJson(record));
    const frames = buildReplayTimeline(roundTripped);

    expect(frames.length).toBe(state.actionLog.length + 1);
    const lastFrame = frames[frames.length - 1];
    expect(lastFrame.state.phase).toBe('round_over');
    expect(settleRound(lastFrame.state)).toEqual(liveSettlement);
  });
});
