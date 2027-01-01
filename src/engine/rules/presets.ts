import type { RuleConfig } from './config';

export const STANDARD_TW16_CONFIG: RuleConfig = {
  reservedWallTiles: 16,
  lastDiscardWinOnly: true,
  allowMultiWin: true,
  allowLigu: true,
  strictFuriten: true,
  flowersEnabled: true,
  allFlowersCount: false,
  baseScore: 300,
  taiScore: 100,
  dealerStreakTaiPerLevel: 2,
  menQingSelfDrawTai: 3,
  turnTimeoutSec: 15,
  claimTimeoutSec: 8,
};

export const CASUAL_TW16_CONFIG: RuleConfig = {
  ...STANDARD_TW16_CONFIG,
  allowMultiWin: true,
  allowLigu: true,
  strictFuriten: false,
  allFlowersCount: true,
};

export const COMPETITIVE_TW16_CONFIG: RuleConfig = {
  ...STANDARD_TW16_CONFIG,
  allowMultiWin: false,
  allowLigu: false,
  strictFuriten: true,
  allFlowersCount: false,
};
