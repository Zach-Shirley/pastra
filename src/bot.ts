// Pastra bots. Every bot uses only what a real player could know: its own
// hand, the table, the cards already played and how many cards each player holds.
//
//   easy    takes the biggest capture it sees; often plays at random
//   medium  one move ahead, with card counting (pastra and Jack risk)
//   hard    deals the hidden cards at random many times and plays each
//           candidate move out to the end of the deal with medium-level play
//   expert  the same sampling, but each sample is searched with minimax to the
//           end of the deal (exactly, when the tree is small enough)

import {
  type Card,
  type HandState,
  type Move,
  type Rng,
  JACK,
  canPartition,
  captureOptions,
  cardPoints,
  legalMoves,
  pastraBonus,
  shuffle,
  sideOf,
  unseenFor,
} from './engine';

export type Difficulty = 'easy' | 'medium' | 'hard' | 'expert';
export const DIFFICULTIES: Difficulty[] = ['easy', 'medium', 'hard', 'expert'];

// ---------------------------------------------------------------- world
// A small immutable copy of one deal for look-ahead. It never crosses a redeal,
// so it only needs the undealt cards as counts per rank.

interface World {
  players: number;
  forced: boolean;
  dealer: number;
  hands: Card[][];
  table: Card[];
  deckCounts: number[]; // undealt cards by rank (index 1..13)
  deckSize: number;
  turn: number;
  lastCapturer: number | null;
  pts: [number, number]; // card points + pastra bonuses taken so far this hand
  cards: [number, number]; // cards captured so far this hand
}

interface WMove {
  card: Card;
  capture: Card[] | null;
}

function rankCounts(cards: Card[]): number[] {
  const n = new Array<number>(14).fill(0);
  for (const c of cards) n[c.rank]++;
  return n;
}

function toWorld(s: HandState): World {
  const pts = s.piles.map((p) => p.pastraPoints + p.cards.reduce((a, c) => a + cardPoints(c), 0)) as [number, number];
  return {
    players: s.players,
    forced: s.rules.forcedCapture,
    dealer: s.dealer,
    hands: s.hands,
    table: s.table,
    deckCounts: rankCounts(s.deck),
    deckSize: s.deck.length,
    turn: s.turn,
    lastCapturer: s.lastCapturer,
    pts,
    cards: [s.piles[0].cards.length, s.piles[1].cards.length],
  };
}

const toMove = (m: WMove): Move => ({ cardId: m.card.id, capture: m.capture ? m.capture.map((c) => c.id) : null });
const dealDone = (w: World): boolean => w.hands.every((h) => h.length === 0);

function movesOf(w: World): WMove[] {
  const out: WMove[] = [];
  for (const card of w.hands[w.turn]) {
    const opts = captureOptions(card, w.table);
    for (const capture of opts) out.push({ card, capture });
    if (card.rank === JACK ? w.table.length === 0 : !(w.forced && opts.length)) out.push({ card, capture: null });
  }
  return out;
}

function apply(w: World, m: WMove): World {
  const p = w.turn;
  const side = sideOf(p);
  const hands = w.hands.slice();
  hands[p] = hands[p].filter((c) => c !== m.card);
  const next: World = { ...w, hands, turn: (p + 1) % w.players };
  if (!m.capture) {
    next.table = [...w.table, m.card];
    return next;
  }
  const taken = m.capture;
  next.table = w.table.filter((c) => !taken.includes(c));
  let gain = cardPoints(m.card);
  for (const c of taken) gain += cardPoints(c);
  if (next.table.length === 0) gain += pastraBonus(m.card, w.table);
  next.pts = [w.pts[0], w.pts[1]];
  next.pts[side] += gain;
  next.cards = [w.cards[0], w.cards[1]];
  next.cards[side] += taken.length + 1;
  next.lastCapturer = p;
  return next;
}

// ---------------------------------------------------------------- medium

/** Rough value of a card: its points plus a share of the "most cards" bonus. */
const worth = (c: Card): number => cardPoints(c) + 0.12;
const worthOf = (cards: Card[]): number => cards.reduce((a, c) => a + worth(c), 0);

/** P(a hand of `h` cards drawn from `u` unseen cards holds at least one of `k` specific cards). */
function pAtLeastOne(k: number, u: number, h: number): number {
  if (k <= 0 || h <= 0 || u <= 0) return 0;
  if (h >= u) return 1;
  let pNone = 1;
  for (let i = 0; i < h; i++) pNone *= Math.max(0, u - k - i) / (u - i);
  return 1 - pNone;
}

/** Ranks, other than Jack, whose single card would take this whole table (a pastra). */
function clearingRanks(table: Card[]): number[] {
  const first = table[0].rank;
  if (table.some((c) => c.rank > 10)) {
    // A table with a face card is only cleared by a Queen on Queens or a King on Kings.
    return first !== JACK && table.every((c) => c.rank === first) ? [first] : [];
  }
  const ranks = table.map((c) => c.rank);
  const out: number[] = [];
  for (let r = Math.max(...ranks); r <= 10; r++) if (canPartition(ranks, r)) out.push(r);
  return out;
}

/** Expected loss from leaving this table to an opponent who holds `oppHand` of the `total` unseen cards. */
function exposure(table: Card[], counts: number[], total: number, oppHand: number): number {
  if (table.length === 0 || oppHand === 0) return 0;
  const value = worthOf(table);
  const clearers = clearingRanks(table).reduce((a, r) => a + counts[r], 0);
  const pClear = pAtLeastOne(clearers, total, oppHand);
  let risk = pClear * (10 + value);

  const loneJack = table.length === 1 && table[0].rank === JACK;
  const pJack = pAtLeastOne(counts[JACK], total, oppHand);
  risk += pJack * (value + 0.12 + (loneJack ? 20 : 0)) * (1 - pClear * 0.5);

  // Partial captures: each card that could simply be matched by rank.
  for (const c of table) if (c.rank !== JACK) risk += pAtLeastOne(counts[c.rank], total, oppHand) * worth(c) * 0.35;
  return risk;
}

/** The mover's view of the unseen cards: everything in the deck and the other hands, by rank. */
function unseenCounts(w: World): { counts: number[]; total: number } {
  const counts = w.deckCounts.slice();
  let total = w.deckSize;
  w.hands.forEach((h, p) => {
    if (p === w.turn) return;
    for (const c of h) counts[c.rank]++;
    total += h.length;
  });
  return { counts, total };
}

function mediumPick(w: World, rng?: Rng): WMove {
  const moves = movesOf(w);
  if (moves.length === 1) return moves[0];
  const p = w.turn;
  const { counts, total } = unseenCounts(w);
  const lastDeal = w.deckSize === 0;
  const finalPlay = lastDeal && w.hands.every((h, i) => h.length === (i === p ? 1 : 0));
  // The next player is always an opponent. If they are out of cards, they are about to draw four.
  const oppHand = w.hands[(p + 1) % w.players].length || (lastDeal ? 0 : 4);

  let best = moves[0];
  let bestScore = -Infinity;
  for (const m of moves) {
    let score = 0;
    let after: Card[];
    if (m.capture) {
      const taken = m.capture;
      after = w.table.filter((c) => !taken.includes(c));
      const tableWorth = worthOf(taken);
      score = worth(m.card) + tableWorth + (after.length === 0 ? pastraBonus(m.card, w.table) : 0);
      // Jacks are precious: don't spend one on a cheap table unless the hand is ending.
      if (m.card.rank === JACK) score -= Math.max(0, (lastDeal && w.hands[p].length <= 2 ? 0.3 : 2.2) - tableWorth * 0.6);
    } else {
      after = [...w.table, m.card];
      score = -cardPoints(m.card) * 0.6 - (m.card.rank === JACK ? 1.5 : 0);
    }
    if (finalPlay) {
      // Whatever is left goes to the last capturer.
      const taker = m.capture ? p : (w.lastCapturer ?? w.dealer);
      score += (sideOf(taker) === sideOf(p) ? 1 : -1) * worthOf(after);
    } else {
      score -= exposure(after, counts, total, oppHand);
    }
    if (rng) score += (rng() - 0.5) * 0.4; // a little variety
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }
  return best;
}

// ---------------------------------------------------------------- search (hard / expert)

/** Score difference for `side` once every card of the deal has been played. Exact at the end of the hand. */
function settle(w: World, side: number): number {
  const pts = [w.pts[0], w.pts[1]];
  const cards = [w.cards[0], w.cards[1]];
  if (w.deckSize === 0) {
    const taker = sideOf(w.lastCapturer ?? w.dealer);
    pts[taker] += w.table.reduce((a, c) => a + cardPoints(c), 0);
    cards[taker] += w.table.length;
    const most = cards[side] > 26 ? 3 : cards[1 - side] > 26 ? -3 : 0;
    return pts[side] - pts[1 - side] + most;
  }
  // Mid-hand estimate: points so far, the chance of ending with most cards,
  // and what the table left behind is worth to whoever plays first next deal.
  const left = 52 - cards[0] - cards[1];
  const most = 3 * Math.tanh((cards[side] - cards[1 - side]) / (1.8 * Math.sqrt(left) + 1));
  const table = exposure(w.table, w.deckCounts, w.deckSize, 4);
  return pts[side] - pts[1 - side] + most + (sideOf(w.turn) === side ? table : -table);
}

/** Minimax for `depth` plies, then medium-level play to the end of the deal. */
function value(w: World, side: number, depth: number, alpha: number, beta: number): number {
  if (dealDone(w)) return settle(w, side);
  if (depth <= 0) {
    while (!dealDone(w)) w = apply(w, mediumPick(w));
    return settle(w, side);
  }
  const moves = movesOf(w).sort((a, b) => (b.capture?.length ?? -1) - (a.capture?.length ?? -1));
  if (sideOf(w.turn) === side) {
    let best = -Infinity;
    for (const m of moves) {
      best = Math.max(best, value(apply(w, m), side, depth - 1, alpha, beta));
      alpha = Math.max(alpha, best);
      if (alpha >= beta) break;
    }
    return best;
  }
  let best = Infinity;
  for (const m of moves) {
    best = Math.min(best, value(apply(w, m), side, depth - 1, alpha, beta));
    beta = Math.min(beta, best);
    if (alpha >= beta) break;
  }
  return best;
}

export interface SearchOptions {
  /** Random deals of the hidden cards to try. */
  samples: number;
  /** Stop sampling after this long (at least 8 samples are always taken). */
  timeMs?: number;
  /** Search to the end of the deal when the tree has at most this many lines of play. */
  exactLines: number;
  /** Otherwise search this many lines deep before switching to medium-level play. */
  shallowLines: number;
}

export const SEARCH: Record<'hard' | 'expert', SearchOptions> = {
  hard: { samples: 30, timeMs: 400, exactLines: 0, shallowLines: 0 },
  expert: { samples: 250, timeMs: 700, exactLines: 400, shallowLines: 12 },
};

/** How many plies of minimax fit the budget from this position. */
function planDepth(w: World, o: SearchOptions): number {
  const sizes = w.hands.map((h) => h.length);
  let lines = 1;
  let shallow = 0;
  let depth = 0;
  for (let t = w.turn; sizes[t] > 0; t = (t + 1) % w.players) {
    lines *= sizes[t]--;
    depth++;
    if (lines <= o.shallowLines) shallow = depth;
    if (lines > o.exactLines) return shallow;
  }
  return depth;
}

function search(s: HandState, player: number, rng: Rng, o: SearchOptions): Move {
  const root = toWorld(s);
  const moves = movesOf(root);
  if (moves.length === 1) return toMove(moves[0]);
  const hidden = unseenFor(s, player);
  const side = sideOf(player);
  const totals = new Array<number>(moves.length).fill(0);
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const start = now();

  for (let n = 0; n < o.samples && (o.timeMs === undefined || n < 8 || now() - start < o.timeMs); n++) {
    // Deal the hidden cards at random: the other hands first, the rest stay in the deck.
    const pool = shuffle(hidden, rng);
    let i = 0;
    const hands = root.hands.map((h, p) => (p === player ? h : pool.slice(i, (i += h.length))));
    const world: World = { ...root, hands, deckCounts: rankCounts(pool.slice(i)) };
    moves.forEach((m, k) => {
      const child = apply(world, m);
      totals[k] += value(child, side, planDepth(child, o), -Infinity, Infinity);
    });
  }
  return toMove(moves[totals.indexOf(Math.max(...totals))]);
}

// ---------------------------------------------------------------- entry points

function easyMove(s: HandState, player: number, rng: Rng): Move {
  const moves = legalMoves(s, player);
  const captures = moves.filter((m) => m.capture).sort((a, b) => b.capture!.length - a.capture!.length);
  if (captures.length && rng() >= 0.3) return captures[0];
  return moves[Math.floor(rng() * moves.length)];
}

export function chooseMove(s: HandState, player: number, rng: Rng, difficulty: Difficulty = 'medium', options?: Partial<SearchOptions>): Move {
  if (difficulty === 'easy') return easyMove(s, player, rng);
  if (difficulty === 'medium') return toMove(mediumPick(toWorld(s), rng));
  return search(s, player, rng, { ...SEARCH[difficulty], ...options });
}

/** Baseline for tests: the biggest capture, else a random legal move. */
export function chooseRandomMove(s: HandState, player: number, rng: Rng): Move {
  const moves = legalMoves(s, player);
  const captures = moves.filter((m) => m.capture).sort((a, b) => b.capture!.length - a.capture!.length);
  return captures[0] ?? moves[Math.floor(rng() * moves.length)];
}
