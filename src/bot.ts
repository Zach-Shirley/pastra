// Pastra bots. Every bot only uses what a real player could know: its own
// hand, the table, cards already played, and how many cards each player holds.
//
//   easy    greedy captures, careless lays, sometimes a random move
//   medium  one-ply heuristic with card counting (pastra / Jack exposure)
//   hard    Monte Carlo: deal the hidden cards at random many times, play each
//           candidate move out to the end of the deal with medium-level players,
//           and pick the move with the best average result
//   expert  the same search with ten times the samples and more candidate moves

import {
  type Card,
  type HandState,
  type Move,
  type Rng,
  JACK,
  QUEEN,
  KING,
  cardPoints,
  cloneHand,
  isValidCapture,
  legalMoves,
  playCard,
  scoreHand,
  shuffle,
  sideOf,
  unseenFor,
} from './engine';

export type Difficulty = 'easy' | 'medium' | 'hard' | 'expert';
export const DIFFICULTIES: Difficulty[] = ['easy', 'medium', 'hard', 'expert'];
export type BotMove = Move;

const byId = (s: HandState, player: number, id: number) => s.hands[player].find((c) => c.id === id)!;
const tableCards = (s: HandState, ids: number[]) => s.table.filter((c) => ids.includes(c.id));

/** Points-ish value of a card (card points + a share of the "most cards" bonus). */
function worth(c: Card): number {
  return cardPoints(c) + 0.12;
}

/** P(a hand of `h` cards drawn from `u` unseen holds at least one of `k` specific cards). */
function pAtLeastOne(k: number, u: number, h: number): number {
  if (k <= 0 || h <= 0 || u <= 0) return 0;
  if (h >= u) return 1;
  let pNone = 1;
  for (let i = 0; i < h; i++) pNone *= Math.max(0, u - k - i) / (u - i);
  return 1 - pNone;
}

/** Ranks (other than Jack) whose single card would clear this whole table. */
function clearingRanks(table: Card[], s: HandState): number[] {
  const out: number[] = [];
  for (let r = 1; r <= KING; r++) {
    if (r === JACK) continue;
    if (isValidCapture({ id: -1, rank: r, suit: 'S' }, table, table, s.rules)) out.push(r);
  }
  return out;
}

/** Immediate value of a move for the mover (captured worth + pastra). */
function immediate(s: HandState, player: number, m: Move): { gain: number; after: Card[]; card: Card } {
  const card = byId(s, player, m.cardId);
  if (!m.capture) return { gain: 0, after: [...s.table, card], card };
  const cap = tableCards(s, m.capture);
  const ids = new Set(m.capture);
  const after = s.table.filter((c) => !ids.has(c.id));
  let gain = worth(card) + cap.reduce((a, c) => a + worth(c), 0);
  if (after.length === 0) {
    const loneJack = card.rank === JACK && s.table.length === 1 && s.table[0].rank === JACK;
    if (card.rank !== JACK) gain += 10;
    else if (loneJack && s.rules.jackPastra20) gain += 20;
  }
  return { gain, after, card };
}

// ---------------------------------------------------------------- easy

function easyMove(s: HandState, player: number, rng: Rng): Move {
  const moves = legalMoves(s, player);
  if (rng() < 0.3) return moves[Math.floor(rng() * moves.length)];
  const caps = moves.filter((m) => m.capture);
  if (caps.length) {
    caps.sort((a, b) => b.capture!.length - a.capture!.length);
    return caps[0];
  }
  return moves[Math.floor(rng() * moves.length)];
}

// ---------------------------------------------------------------- medium

/** Expected loss from handing the next (opposing) player this table. */
function exposure(table: Card[], s: HandState, unseen: Card[], oppHand: number): number {
  if (table.length === 0) return 0;
  const u = unseen.length;
  const countRank = (r: number) => unseen.filter((c) => c.rank === r).length;
  const tableValue = table.reduce((a, c) => a + worth(c), 0);

  let risk = 0;
  const ranks = clearingRanks(table, s);
  const k = ranks.reduce((a, r) => a + countRank(r), 0);
  const pClear = pAtLeastOne(k, u, oppHand);
  risk += pClear * (10 + tableValue);

  const pJack = pAtLeastOne(countRank(JACK), u, oppHand);
  const loneJack = table.length === 1 && table[0].rank === JACK;
  risk += pJack * (tableValue + 0.12 + (loneJack && s.rules.jackPastra20 ? 20 : 0)) * (1 - pClear * 0.5);

  for (const c of table) {
    if (c.rank === QUEEN || c.rank === KING || c.rank <= 10) {
      risk += pAtLeastOne(countRank(c.rank), u, oppHand) * worth(c) * 0.35;
    }
  }
  return risk;
}

function scoreMedium(s: HandState, player: number, m: Move, unseen: Card[]): number {
  const next = (player + 1) % s.players;
  const oppHand = s.hands[next].length;
  const endOfHand = s.deck.length === 0;
  const { gain, after, card } = immediate(s, player, m);
  let score = gain;
  if (m.capture) {
    if (card.rank === JACK) {
      const tableWorth = gain - worth(card);
      const holdValue = endOfHand && s.hands[player].length <= 2 ? 0.3 : 2.2;
      score -= Math.max(0, holdValue - tableWorth * 0.6);
    }
  } else {
    score -= cardPoints(card) * 0.6;
    if (card.rank === JACK) score -= 1.5;
  }
  const finalPlay = endOfHand && s.hands.every((h, i) => (i === player ? h.length === 1 : h.length === 0));
  if (finalPlay) {
    if (m.capture) score += after.reduce((a, c) => a + worth(c), 0);
  } else {
    score -= exposure(after, s, unseen, oppHand);
  }
  return score;
}

function mediumMove(s: HandState, player: number, rng: Rng): Move {
  const unseen = unseenFor(s, player);
  let best: Move | null = null;
  let bestScore = -Infinity;
  for (const m of legalMoves(s, player)) {
    const score = scoreMedium(s, player, m, unseen) + (rng() - 0.5) * 0.4;
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }
  return best!;
}

// ---------------------------------------------------------------- Monte Carlo (hard / expert)

/** Fast rollout policy: best immediate capture, else the safest lay. */
function rolloutMove(s: HandState, player: number, smart: boolean): Move {
  const moves = legalMoves(s, player);
  if (moves.length === 1) return moves[0];
  const endOfHand = s.deck.length === 0;
  let best = moves[0];
  let bestScore = -Infinity;
  for (const m of moves) {
    const { gain, after, card } = immediate(s, player, m);
    let score = gain;
    if (m.capture) {
      if (card.rank === JACK && !endOfHand) score -= Math.max(0, 1.6 - (gain - worth(card)) * 0.6);
    } else {
      score -= cardPoints(card) * 0.8;
      if (card.rank === JACK) score -= 1.5;
    }
    if (after.length && smart) {
      // Cheap exposure: a lone non-Jack card or a small all-numeral table invites a pastra.
      if (after.length === 1 && after[0].rank !== JACK) score -= 3.5;
      else if (after.every((c) => c.rank <= 10) && after.reduce((a, c) => a + c.rank, 0) <= 10) score -= 2;
      score -= after.reduce((a, c) => a + cardPoints(c), 0) * 0.25;
    } else if (after.length === 1 && after[0].rank !== JACK) {
      score -= 2;
    }
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }
  return best;
}

/** Deal the cards this player can't see into the other hands and the deck at random. */
function determinize(s: HandState, player: number, rng: Rng): HandState {
  const w = cloneHand(s);
  const pool = shuffle(unseenFor(s, player), rng);
  let i = 0;
  for (let p = 0; p < s.players; p++) {
    if (p === player) continue;
    const n = s.hands[p].length;
    w.hands[p] = pool.slice(i, i + n);
    i += n;
  }
  w.deck = pool.slice(i);
  return w;
}

const noNoise: Rng = () => 0.5;

/** Play on from `w`. With horizon 'deal', stop when the current deal's cards are used up. */
function playOut(w: HandState, o: SearchOptions): void {
  const stopAt = w.dealNo + (o.horizon === 'hand' ? 99 : o.horizon === 'deal2' ? 2 : 1);
  let guard = 0;
  while (!w.over && guard++ < 80) {
    if (w.dealNo >= stopAt) return;
    const m = o.rollout === 'medium' ? mediumMove(w, w.turn, noNoise) : rolloutMove(w, w.turn, o.rollout === 'smart');
    playCard(w, w.turn, m.cardId, m.capture);
  }
}

/** Score difference for `side`: exact at hand end, else points secured so far plus card share. */
function evaluate(w: HandState, side: number): number {
  if (w.over) {
    const sc = scoreHand(w);
    return sc[side].total - sc[1 - side].total;
  }
  const val = (i: number) => {
    const p = w.piles[i];
    return p.cards.reduce((a, c) => a + worth(c), 0) + p.pastraPoints;
  };
  return val(side) - val(1 - side);
}

export interface SearchOptions {
  samples: number;
  timeMs?: number;
  rollout: 'greedy' | 'smart' | 'medium';
  horizon: 'deal' | 'deal2' | 'hand';
  /** Keep only the best N candidate moves (by the medium heuristic) before searching. */
  candidates: number;
}

function monteCarlo(s: HandState, player: number, rng: Rng, o: SearchOptions): Move {
  const moves = legalMoves(s, player);
  if (moves.length === 1) return moves[0];
  const unseen = unseenFor(s, player);
  let cands = moves;
  if (moves.length > o.candidates) {
    cands = moves
      .map((m) => ({ m, v: scoreMedium(s, player, m, unseen) }))
      .sort((a, b) => b.v - a.v)
      .slice(0, o.candidates)
      .map((x) => x.m);
  }
  const side = sideOf(player);
  const totals = new Array(cands.length).fill(0);
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const start = now();
  let n = 0;
  while (n < o.samples && (o.timeMs === undefined || n < 8 || now() - start < o.timeMs)) {
    const world = determinize(s, player, rng);
    for (let i = 0; i < cands.length; i++) {
      const w = cloneHand(world);
      playCard(w, player, cands[i].cardId, cands[i].capture);
      playOut(w, o);
      totals[i] += evaluate(w, side);
    }
    n++;
  }
  let best = 0;
  for (let i = 1; i < cands.length; i++) if (totals[i] > totals[best]) best = i;
  return cands[best];
}

export const SEARCH: Record<'hard' | 'expert', SearchOptions> = {
  hard: { samples: 30, timeMs: 400, rollout: 'medium', horizon: 'deal', candidates: 6 },
  expert: { samples: 300, timeMs: 1200, rollout: 'medium', horizon: 'deal', candidates: 12 },
};

export function chooseMove(s: HandState, player: number, rng: Rng, difficulty: Difficulty = 'medium', search?: Partial<SearchOptions>): Move {
  switch (difficulty) {
    case 'easy':
      return easyMove(s, player, rng);
    case 'medium':
      return mediumMove(s, player, rng);
    case 'hard':
    case 'expert':
      return monteCarlo(s, player, rng, { ...SEARCH[difficulty], ...search });
  }
}

/** Baseline bot used in tests: biggest capture, else a random legal move. */
export function chooseRandomMove(s: HandState, player: number, rng: Rng): Move {
  const moves = legalMoves(s, player);
  const caps = moves.filter((m) => m.capture).sort((a, b) => b.capture!.length - a.capture!.length);
  if (caps.length) return caps[0];
  return moves[Math.floor(rng() * moves.length)];
}
