import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES, newHand, playCard, scoreHand, seededRng, type HandState } from '../src/engine';
import { chooseMove, type Difficulty } from '../src/bot';

/** Play `hands` 2-player hands, alternating seats, and return average points per hand for each level. */
function match(a: Difficulty, b: Difficulty, hands: number, seed: number, samples?: number) {
  let pa = 0;
  let pb = 0;
  for (let i = 0; i < hands; i++) {
    const rng = seededRng(seed + i * 101);
    const s: HandState = newHand(2, i % 2, DEFAULT_RULES, rng);
    const aSeat = i % 2; // swap seats each hand
    while (!s.over) {
      const lvl = s.turn === aSeat ? a : b;
      const m = chooseMove(s, s.turn, rng, lvl, samples ? { samples, timeMs: undefined } : undefined);
      playCard(s, s.turn, m.cardId, m.capture);
    }
    const sc = scoreHand(s);
    pa += sc[aSeat].total;
    pb += sc[1 - aSeat].total;
  }
  return { a: pa / hands, b: pb / hands };
}

describe('bot strength ladder', () => {
  it('medium beats easy', () => {
    const r = match('medium', 'easy', 200, 1);
    console.log('medium vs easy', r);
    expect(r.a).toBeGreaterThan(r.b + 2);
  });
  it('hard beats medium', () => {
    const r = match('hard', 'medium', 120, 7, 20);
    console.log('hard vs medium', r);
    expect(r.a).toBeGreaterThan(r.b);
  }, 120000);
  it('every level plays legal 4-player hands', () => {
    for (const lvl of ['easy', 'medium', 'hard', 'expert'] as Difficulty[]) {
      const rng = seededRng(42);
      const s = newHand(4, 0, DEFAULT_RULES, rng);
      while (!s.over) {
        const m = chooseMove(s, s.turn, rng, lvl, { samples: 6, timeMs: undefined });
        playCard(s, s.turn, m.cardId, m.capture);
      }
      expect(s.piles[0].cards.length + s.piles[1].cards.length).toBe(52);
    }
  }, 60000);
});
