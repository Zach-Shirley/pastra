import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES, newHand, playCard, scoreHand, seededRng } from '../src/engine';
import { chooseMove, DIFFICULTIES, type Difficulty, type SearchOptions } from '../src/bot';

/**
 * Average points per hand by which level `a` beats level `b` in 2-player hands.
 * Every deal is played twice with the seats swapped, so card luck mostly cancels.
 */
function edge(a: Difficulty, b: Difficulty, deals: number, options?: Partial<SearchOptions>): number {
  let total = 0;
  for (let d = 0; d < deals; d++) {
    for (const aSeat of [0, 1]) {
      const s = newHand(2, d % 2, DEFAULT_RULES, seededRng(500 + d));
      const rng = seededRng(9000 + d * 2 + aSeat);
      while (!s.over) {
        const m = chooseMove(s, s.turn, rng, s.turn === aSeat ? a : b, { timeMs: undefined, ...options });
        playCard(s, s.turn, m.cardId, m.capture);
      }
      const sc = scoreHand(s);
      total += sc[aSeat].total - sc[1 - aSeat].total;
    }
  }
  return total / (deals * 2);
}

describe('bot strength ladder', () => {
  it('medium beats easy', () => {
    expect(edge('medium', 'easy', 100)).toBeGreaterThan(2);
  });
  it('hard beats medium', () => {
    expect(edge('hard', 'medium', 100)).toBeGreaterThan(0.5);
  }, 120000);
  it('expert beats medium', () => {
    expect(edge('expert', 'medium', 80, { samples: 30 })).toBeGreaterThan(0.5);
  }, 120000);
  it('every level plays legal 4-player hands', () => {
    for (const level of DIFFICULTIES) {
      const rng = seededRng(42);
      const s = newHand(4, 0, DEFAULT_RULES, rng);
      while (!s.over) {
        const m = chooseMove(s, s.turn, rng, level, { samples: 6, timeMs: undefined });
        playCard(s, s.turn, m.cardId, m.capture);
      }
      expect(s.piles[0].cards.length + s.piles[1].cards.length).toBe(52);
    }
  }, 60000);
});
