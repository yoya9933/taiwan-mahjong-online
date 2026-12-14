export interface RuleConfig {
  reservedWallTiles: number;
  allowMultiWin: boolean;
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
