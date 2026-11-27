// Runs the slower bots (Monte Carlo search) off the main thread.
import { chooseMove, type Difficulty } from './bot';
import type { HandState } from './engine';

self.onmessage = (e: MessageEvent<{ id: number; state: HandState; player: number; difficulty: Difficulty }>) => {
  const { id, state, player, difficulty } = e.data;
  const move = chooseMove(state, player, Math.random, difficulty);
  (self as unknown as Worker).postMessage({ id, move });
};
