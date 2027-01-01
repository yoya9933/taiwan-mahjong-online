export interface RuleConfig {
  reservedWallTiles: number;
  allowMultiWin: boolean;
  /** Absent in older saved rounds which allowed melds on the last discard. */
  lastDiscardWinOnly?: boolean;
  allowLigu: boolean;
  strictFuriten: boolean;
  flowersEnabled: boolean;
  allFlowersCount: boolean;
  baseScore: number;
  taiScore: number;
  dealerStreakTaiPerLevel: number;
  menQingSelfDrawTai: number;
  turnTimeoutSec: number;
  claimTimeoutSec: number;
}
