import type { PlayerAction, PlayerView } from '../engine';

export type BotDifficulty = 'easy' | 'normal' | 'hard';

export interface MahjongBot {
  readonly difficulty: BotDifficulty;
  chooseAction(view: PlayerView): PlayerAction;
}
