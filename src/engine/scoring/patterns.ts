import type { HandDecomposition } from '../hand/decompose';
import {
  isHonor,
  seatFlowerKinds,
  suitOf,
  tileKindOf,
  tileLabel,
  type TileKind,
} from '../tiles';
import type { ScoreBreakdown, TaiItem, WinContext } from './types';

interface NormalizedMeld {
  kind: 'chow' | 'pung' | 'kong';
  tile: TileKind;
  concealed: boolean;
}

const SEASON_FLOWERS: readonly TileKind[] = [34, 35, 36, 37];
const PLANT_FLOWERS: readonly TileKind[] = [38, 39, 40, 41];

function normalizeAllMelds(ctx: WinContext, decomp: HandDecomposition): NormalizedMeld[] {
  const result: NormalizedMeld[] = [];

  for (const m of decomp.melds) {
    result.push({
      kind: m.kind,
      tile: m.tile,
      concealed: true,
    });
  }

  for (const m of ctx.melds) {
    const kinds = m.tiles.map(tileKindOf);
    if (m.kind === 'chow') {
      result.push({
        kind: 'chow',
        tile: Math.min(...kinds),
        concealed: false,
      });
    } else if (m.kind === 'pung') {
      result.push({
        kind: 'pung',
        tile: kinds[0],
        concealed: false,
      });
    } else {
      result.push({
        kind: 'kong',
        tile: kinds[0],
        concealed: m.kind === 'kong_concealed',
      });
    }
  }

  return result;
}

function collectAllRegularKinds(ctx: WinContext, decomp: HandDecomposition): TileKind[] {
  const kinds: TileKind[] = [decomp.pair, decomp.pair];
  for (const m of decomp.melds) {
    if (m.kind === 'chow') {
      kinds.push(m.tile, m.tile + 1, m.tile + 2);
    } else {
      kinds.push(m.tile, m.tile, m.tile);
    }
  }
  for (const m of ctx.melds) {
    for (const id of m.tiles) {
      kinds.push(tileKindOf(id));
    }
  }
  return kinds;
}

function scoreFlowerGroup(
  flowerKinds: Set<TileKind>,
  group: readonly TileKind[],
  properKind: TileKind,
  allFlowersCount: boolean,
  gongId: string,
  gongName: string,
  allId: string,
  allName: string,
  properId: string,
  items: TaiItem[],
): void {
  let count = 0;
  for (const k of group) {
    if (flowerKinds.has(k)) count++;
  }
  if (count === 0) return;

  if (count === 4) {
    items.push({ id: gongId, name: gongName, tai: 2 });
    return;
  }

  if (allFlowersCount) {
    items.push({ id: allId, name: allName, tai: count });
    return;
  }

  if (flowerKinds.has(properKind)) {
    items.push({ id: properId, name: `正花（${tileLabel(properKind)}）`, tai: 1 });
  }
}

export function evaluateDecomposition(
  ctx: WinContext,
  decomp: HandDecomposition,
  waitsBeforeWin: TileKind[],
): ScoreBreakdown {
  const items: TaiItem[] = [];
  const isSelfDraw = ctx.winType === 'self_draw';
  const isConcealed = ctx.melds.every((m) => m.kind === 'kong_concealed');

  // 1. 門清 / 自摸 / 門清一摸三
  if (isConcealed && isSelfDraw) {
    items.push({
      id: 'menqing_self_draw',
      name: '門清自摸',
      tai: ctx.config.menQingSelfDrawTai,
    });
  } else {
    if (isConcealed) {
      items.push({ id: 'menqing', name: '門清', tai: 1 });
    }
    if (isSelfDraw) {
      items.push({ id: 'self_draw', name: '自摸', tai: 1 });
    }
  }

  // 2. 花牌與花槓
  if (ctx.config.flowersEnabled && ctx.flowers.length > 0) {
    const flowerKinds = new Set(ctx.flowers.map(tileKindOf));
    const [properSeason, properPlant] = seatFlowerKinds(ctx.seatWind);

    scoreFlowerGroup(
      flowerKinds,
      SEASON_FLOWERS,
      properSeason,
      ctx.config.allFlowersCount,
      'flower_gong_seasons',
      '花槓（春夏秋冬）',
      'flower_seasons',
      '花牌（季）',
      'proper_flower_season',
      items,
    );

    scoreFlowerGroup(
      flowerKinds,
      PLANT_FLOWERS,
      properPlant,
      ctx.config.allFlowersCount,
      'flower_gong_plants',
      '花槓（梅蘭竹菊）',
      'flower_plants',
      '花牌（花）',
      'proper_flower_plant',
      items,
    );
  }

  const allMelds = normalizeAllMelds(ctx, decomp);
  const allKinds = collectAllRegularKinds(ctx, decomp);

  // 3. 四喜 & 圈風／門風
  const windTriplets = allMelds.filter((m) => m.kind !== 'chow' && m.tile >= 27 && m.tile <= 30);
  const pairIsWind = decomp.pair >= 27 && decomp.pair <= 30;
  if (windTriplets.length === 4) {
    items.push({ id: 'big_four_winds', name: '大四喜', tai: 16 });
  } else if (windTriplets.length === 3 && pairIsWind) {
    items.push({ id: 'small_four_winds', name: '小四喜', tai: 8 });
  } else {
    const prevailingKind = 27 + ctx.prevailingWind;
    const seatKind = 27 + ctx.seatWind;
    if (windTriplets.some((m) => m.tile === prevailingKind)) {
      items.push({
        id: 'prevailing_wind',
        name: `圈風刻（${tileLabel(prevailingKind)}）`,
        tai: 1,
      });
    }
    if (windTriplets.some((m) => m.tile === seatKind)) {
      items.push({
        id: 'seat_wind',
        name: `門風刻（${tileLabel(seatKind)}）`,
        tai: 1,
      });
    }
  }

  // 4. 三元 & 三元刻
  const dragonTriplets = allMelds.filter((m) => m.kind !== 'chow' && m.tile >= 31 && m.tile <= 33);
  const pairIsDragon = decomp.pair >= 31 && decomp.pair <= 33;
  if (dragonTriplets.length === 3) {
    items.push({ id: 'big_three_dragons', name: '大三元', tai: 8 });
  } else if (dragonTriplets.length === 2 && pairIsDragon) {
    items.push({ id: 'small_three_dragons', name: '小三元', tai: 4 });
  } else {
    if (dragonTriplets.some((m) => m.tile === 31)) {
      items.push({ id: 'dragon_zhong', name: '三元台（中）', tai: 1 });
    }
    if (dragonTriplets.some((m) => m.tile === 32)) {
      items.push({ id: 'dragon_fa', name: '三元台（發）', tai: 1 });
    }
    if (dragonTriplets.some((m) => m.tile === 33)) {
      items.push({ id: 'dragon_bai', name: '三元台（白）', tai: 1 });
    }
  }

  // 5. 字一色 / 清一色 / 混一色
  let hasHonor = false;
  const suits = new Set<string>();
  for (const k of allKinds) {
    if (isHonor(k)) {
      hasHonor = true;
    } else {
      const s = suitOf(k);
      if (s) suits.add(s);
    }
  }

  if (hasHonor && suits.size === 0) {
    items.push({ id: 'zi_yi_se', name: '字一色', tai: 16 });
  } else if (!hasHonor && suits.size === 1) {
    items.push({ id: 'qing_yi_se', name: '清一色', tai: 8 });
  } else if (hasHonor && suits.size === 1) {
    items.push({ id: 'hun_yi_se', name: '混一色', tai: 4 });
  }

  // 6. 碰碰胡
  if (allMelds.every((m) => m.kind !== 'chow')) {
    items.push({ id: 'all_pungs', name: '碰碰胡', tai: 4 });
  }

  // 7. 三暗刻 / 四暗刻 / 五暗刻
  const concealedKongs = ctx.melds.filter((m) => m.kind === 'kong_concealed').length;
  const concealedPungs = decomp.melds.filter((m) => m.kind === 'pung').length;
  let concealedTriplets = concealedKongs + concealedPungs;

  if (!isSelfDraw) {
    const winKind = tileKindOf(ctx.winningTile);
    const inPair = decomp.pair === winKind;
    const inChow = decomp.melds.some(
      (m) => m.kind === 'chow' && winKind >= m.tile && winKind <= m.tile + 2,
    );
    const inPung = decomp.melds.some((m) => m.kind === 'pung' && m.tile === winKind);
    if (!inPair && !inChow && inPung) {
      concealedTriplets = Math.max(0, concealedTriplets - 1);
    }
  }

  if (concealedTriplets === 3) {
    items.push({ id: 'three_concealed', name: '三暗刻', tai: 2 });
  } else if (concealedTriplets === 4) {
    items.push({ id: 'four_concealed', name: '四暗刻', tai: 5 });
  } else if (concealedTriplets === 5) {
    items.push({ id: 'five_concealed', name: '五暗刻', tai: 8 });
  }

  // 8. 全求人 & 獨聽
  const isAllClaimed =
    ctx.melds.length === 5 &&
    ctx.melds.every((m) => m.kind !== 'kong_concealed') &&
    !isSelfDraw;

  if (isAllClaimed) {
    items.push({ id: 'all_claimed', name: '全求人', tai: 2 });
  } else if (waitsBeforeWin.length === 1) {
    items.push({ id: 'single_wait', name: '獨聽', tai: 1 });
  }

  // 9. 平胡
  const isPingHu =
    ctx.flowers.length === 0 &&
    !hasHonor &&
    allMelds.every((m) => m.kind === 'chow') &&
    !isSelfDraw &&
    waitsBeforeWin.length >= 2;
  if (isPingHu) {
    items.push({ id: 'ping_hu', name: '平胡', tai: 2 });
  }

  // 10. 情境與天／地／人胡台
  if (isSelfDraw && ctx.isKongDraw) {
    items.push({ id: 'kong_bloom', name: '槓上開花', tai: 1 });
  }
  if (ctx.winType === 'rob_kong') {
    items.push({ id: 'rob_kong', name: '搶槓胡', tai: 1 });
  }
  if (isSelfDraw && ctx.isLastTile) {
    items.push({ id: 'sea_moon', name: '海底撈月', tai: 1 });
  }
  if (ctx.winType === 'discard' && ctx.isLastTile) {
    items.push({ id: 'river_fish', name: '河底撈魚', tai: 1 });
  }
  if (ctx.isHeavenlyWin) {
    items.push({ id: 'heavenly_win', name: '天胡', tai: 24 });
  }
  if (ctx.isEarthlyWin) {
    items.push({ id: 'earthly_win', name: '地胡', tai: 16 });
  }
  if (ctx.isHumanWin) {
    items.push({ id: 'human_win', name: '人胡', tai: 8 });
  }
  if (ctx.isHeavenlyReady) {
    items.push({ id: 'heavenly_ready', name: '天聽', tai: 8 });
  }
  if (ctx.isEarthlyReady) {
    items.push({ id: 'earthly_ready', name: '地聽', tai: 4 });
  }

  let totalTai = 0;
  for (const item of items) {
    totalTai += item.tai;
  }

  return {
    items,
    totalTai,
    bestDecomposition: decomp,
  };
}

/**
 * Scores Taiwan 16-tile Ligu Ligu (嚦咕嚦咕: 7 pairs + 1 triplet, concealed):
 * Base 8 tai (already implies concealed / 不另計門清與單吊), plus self-draw, flowers, flush, and situational bonuses.
 */
export function evaluateLiguWin(ctx: WinContext, fullHandKinds: readonly TileKind[]): ScoreBreakdown {
  const items: TaiItem[] = [{ id: 'ligu_ligu', name: '嚦咕嚦咕', tai: 8 }];
  const isSelfDraw = ctx.winType === 'self_draw';

  if (isSelfDraw) {
    items.push({ id: 'self_draw', name: '自摸', tai: 1 });
  }

  // Flowers
  if (ctx.config.flowersEnabled && ctx.flowers.length > 0) {
    const flowerKinds = new Set(ctx.flowers.map(tileKindOf));
    const [properSeason, properPlant] = seatFlowerKinds(ctx.seatWind);
    scoreFlowerGroup(
      flowerKinds,
      SEASON_FLOWERS,
      properSeason,
      ctx.config.allFlowersCount,
      'flower_gong_season',
      '花槓（春夏秋冬）',
      'flower_all_season',
      '花牌（季）',
      'flower_proper_season',
      items,
    );
    scoreFlowerGroup(
      flowerKinds,
      PLANT_FLOWERS,
      properPlant,
      ctx.config.allFlowersCount,
      'flower_gong_plant',
      '花槓（梅蘭竹菊）',
      'flower_all_plant',
      '花牌（花）',
      'flower_proper_plant',
      items,
    );
  }

  // Flush / All Honors
  const suits = new Set<'wan' | 'tong' | 'tiao'>();
  let hasHonor = false;
  for (const k of fullHandKinds) {
    if (isHonor(k)) {
      hasHonor = true;
    } else {
      const s = suitOf(k);
      if (s) suits.add(s);
    }
  }
  if (hasHonor && suits.size === 0) {
    items.push({ id: 'zi_yi_se', name: '字一色', tai: 16 });
  } else if (!hasHonor && suits.size === 1) {
    items.push({ id: 'qing_yi_se', name: '清一色', tai: 8 });
  } else if (hasHonor && suits.size === 1) {
    items.push({ id: 'hun_yi_se', name: '混一色', tai: 4 });
  }

  // Situational bonuses
  if (isSelfDraw && ctx.isKongDraw) {
    items.push({ id: 'kong_bloom', name: '槓上開花', tai: 1 });
  }
  if (ctx.winType === 'rob_kong') {
    items.push({ id: 'rob_kong', name: '搶槓胡', tai: 1 });
  }
  if (isSelfDraw && ctx.isLastTile) {
    items.push({ id: 'sea_moon', name: '海底撈月', tai: 1 });
  }
  if (ctx.winType === 'discard' && ctx.isLastTile) {
    items.push({ id: 'river_fish', name: '河底撈魚', tai: 1 });
  }
  if (ctx.isHeavenlyWin) {
    items.push({ id: 'heavenly_win', name: '天胡', tai: 24 });
  }
  if (ctx.isEarthlyWin) {
    items.push({ id: 'earthly_win', name: '地胡', tai: 16 });
  }
  if (ctx.isHumanWin) {
    items.push({ id: 'human_win', name: '人胡', tai: 8 });
  }
  if (ctx.isHeavenlyReady) {
    items.push({ id: 'heavenly_ready', name: '天聽', tai: 8 });
  }
  if (ctx.isEarthlyReady) {
    items.push({ id: 'earthly_ready', name: '地聽', tai: 4 });
  }

  let totalTai = 0;
  for (const item of items) {
    totalTai += item.tai;
  }

  return {
    items,
    totalTai,
    bestDecomposition: null,
  };
}
