import { describe, expect, it } from 'vitest';
import {
  type Card,
  type HandState,
  DEFAULT_RULES,
  JACK,
  canPartition,
  captureOptions,
  bestCapture,
  isValidCapture,
  newHand,
  playCard,
  scoreHand,
  seededRng,
  gameWinner,
  legalMoves,
} from '../src/engine';
import { chooseMove, chooseRandomMove } from '../src/bot';

let nextId = 1000;
const c = (rank: number, suit: Card['suit'] = 'H'): Card => ({ id: nextId++, rank, suit });

describe('canPartition', () => {
  it('splits into groups of the target', () => {
    expect(canPartition([4, 3], 7)).toBe(true);
    expect(canPartition([7], 7)).toBe(true);
    expect(canPartition([5, 1, 1], 7)).toBe(true);
    expect(canPartition([4, 3, 7, 6, 1], 7)).toBe(true);
    expect(canPartition([4, 4], 7)).toBe(false);
    expect(canPartition([5, 3, 3, 3], 7)).toBe(false); // 14 total but no split
    expect(canPartition([6, 6, 2, 2, 2, 2], 8)).toBe(false); // 20 not a multiple
    expect(canPartition([6, 2, 5, 3], 8)).toBe(true);
    expect(canPartition([], 5)).toBe(false);
  });
});

describe('captures', () => {
  const R = DEFAULT_RULES;
  it('numerals take by rank and by sums', () => {
    const table = [c(4), c(3), c(7, 'S'), c(12)];
    const seven = c(7, 'C');
    const opts = captureOptions(seven, table, R);
    const sizes = opts.map((o) => o.length).sort();
    expect(sizes).toEqual([1, 2, 3]); // 7 | 4+3 | 7+4+3
    expect(bestCapture(seven, table, R)!.length).toBe(3);
  });
  it('rank-only mode ignores sums', () => {
    const table = [c(4), c(3), c(7, 'S')];
    const opts = captureOptions(c(7, 'C'), table, { ...R, sums: false });
    expect(opts.length).toBe(1);
    expect(opts[0][0].rank).toBe(7);
  });
  it('queens and kings only take their own rank, all of them', () => {
    const q1 = c(12, 'S');
    const q2 = c(12, 'D');
    const table = [q1, q2, c(5), c(13)];
    const q = c(12, 'C');
    expect(captureOptions(q, table, R)).toEqual([[q1, q2]]);
    expect(isValidCapture(q, table, [q1], R)).toBe(false);
    expect(captureOptions(c(13, 'H'), [c(12)], R)).toEqual([]);
  });
  it('jack takes everything, including faces', () => {
    const table = [c(12), c(13), c(5), c(JACK, 'S')];
    expect(captureOptions(c(JACK), table, R)[0].length).toBe(4);
    expect(captureOptions(c(JACK), [], R)).toEqual([]);
  });
  it('faces never join sums', () => {
    expect(isValidCapture(c(10), [c(12), c(13)], [c(12)], R)).toBe(false);
  });
});

function scripted(table: Card[], hands: Card[][], rules = DEFAULT_RULES): HandState {
  return {
    players: 2,
    rules,
    hands,
    table,
    deck: [],
    piles: [
      { cards: [], pastraPoints: 0, pastras: 0 },
      { cards: [], pastraPoints: 0, pastras: 0 },
    ],
    dealer: 1,
    turn: 0,
    lastCapturer: null,
    dealNo: 6,
    over: false,
    sweep: null,
  };
}

describe('pastra', () => {
  it('clearing with a numeral scores 10', () => {
    const five = c(5, 'S');
    const s = scripted([five], [[c(5, 'C'), c(9)], [c(2), c(8)]]);
    const r = playCard(s, 0, s.hands[0][0].id, [five.id]);
    expect(r.pastra).toBe(10);
    expect(s.piles[0].pastraPoints).toBe(10);
  });
  it('a jack sweep is not a pastra', () => {
    const s = scripted([c(5), c(9)], [[c(JACK), c(9)], [c(2), c(8)]]);
    const r = playCard(s, 0, s.hands[0][0].id, s.table.map((t) => t.id));
    expect(r.pastra).toBe(0);
  });
  it('jack on lone jack is 0 by default, 20 with the variant', () => {
    for (const [flag, want] of [[false, 0], [true, 20]] as const) {
      const lone = c(JACK, 'S');
      const s = scripted([lone], [[c(JACK, 'C'), c(9)], [c(2), c(8)]], { ...DEFAULT_RULES, jackPastra20: flag });
      expect(playCard(s, 0, s.hands[0][0].id, [lone.id]).pastra).toBe(want);
    }
  });
  it('a card that can capture must capture (house rule on by default)', () => {
    const k = c(13, 'S');
    const s = scripted([k, c(4)], [[c(13, 'C'), c(9)], [c(2), c(8)]]);
    expect(() => playCard(s, 0, s.hands[0][0].id, null)).toThrow();
    const sums = scripted([c(4), c(3)], [[c(7, 'C')], [c(2)]]);
    expect(() => playCard(sums, 0, sums.hands[0][0].id, null)).toThrow();
    const loose = scripted([c(4), c(3)], [[c(7, 'C')], [c(2)]], { ...DEFAULT_RULES, forcedCapture: false });
    expect(() => playCard(loose, 0, loose.hands[0][0].id, null)).not.toThrow();
  });
  it('legal moves respect forced capture', () => {
    const s = scripted([c(4), c(3)], [[c(7, 'C'), c(9)], [c(2)]]);
    const moves = legalMoves(s, 0);
    const seven = s.hands[0][0].id;
    expect(moves.some((m) => m.cardId === seven && m.capture === null)).toBe(false);
    expect(moves.some((m) => m.cardId !== seven && m.capture === null)).toBe(true);
  });
  it('a jack must sweep a non-empty table', () => {
    const s = scripted([c(5)], [[c(JACK), c(9)], [c(2), c(8)]]);
    expect(() => playCard(s, 0, s.hands[0][0].id, null)).toThrow();
  });
  it('leftovers go to the last capturer without a pastra', () => {
    const three = c(3);
    const s = scripted([three, c(9)], [[c(3, 'S')], [c(6)]]);
    playCard(s, 0, s.hands[0][0].id, [three.id]); // p0 captures, 9 remains
    playCard(s, 1, s.hands[1][0].id, null); // p1 lays a 6, hand ends
    expect(s.over).toBe(true);
    expect(s.sweep!.side).toBe(0);
    expect(s.piles[0].cards.length).toBe(4);
    expect(s.piles[0].pastras).toBe(0);
  });
});

describe('full hands', () => {
  for (const players of [2, 4] as const) {
    it(`${players}-player hand deals every card and scores 16 + pastras`, () => {
      for (let seed = 1; seed <= 60; seed++) {
        const rng = seededRng(seed);
        const s = newHand(players, seed % players, DEFAULT_RULES, rng);
        expect(s.table.some((t) => t.rank === JACK)).toBe(false);
        let moves = 0;
        while (!s.over) {
          const bot = s.turn % 2 === 0 ? chooseMove : chooseRandomMove;
          const m = bot(s, s.turn, rng);
          playCard(s, s.turn, m.cardId, m.capture);
          moves++;
        }
        expect(moves).toBe(48);
        expect(s.dealNo).toBe(players === 2 ? 6 : 3);
        const total = s.piles[0].cards.length + s.piles[1].cards.length;
        expect(total).toBe(52);
        const [a, b] = scoreHand(s);
        const fixed = a.total + b.total - a.pastraPoints - b.pastraPoints;
        const tie = a.cards === 26;
        expect(fixed).toBe(tie ? 13 : 16);
      }
    });
  }

  it('medium bot beats the random bot over many hands', () => {
    let medium = 0;
    let random = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const rng = seededRng(seed * 7919);
      const s = newHand(2, seed % 2, DEFAULT_RULES, rng);
      while (!s.over) {
        const m = s.turn === 0 ? chooseMove(s, 0, rng) : chooseRandomMove(s, 1, rng);
        playCard(s, s.turn, m.cardId, m.capture);
      }
      const [a, b] = scoreHand(s);
      medium += a.total;
      random += b.total;
    }
    expect(medium).toBeGreaterThan(random * 1.15);
  });
});

describe('winner', () => {
  it('needs the target and a strict lead', () => {
    expect(gameWinner([90, 99], 100)).toBe(null);
    expect(gameWinner([104, 99], 100)).toBe(0);
    expect(gameWinner([104, 110], 100)).toBe(1);
    expect(gameWinner([104, 104], 100)).toBe(null);
  });
});
