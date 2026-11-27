// Pastra rules engine. Pure state + functions, no DOM. See RULES.md.

export type Suit = 'C' | 'D' | 'H' | 'S';
export interface Card {
  id: number;
  rank: number; // 1 = Ace … 10, 11 = Jack, 12 = Queen, 13 = King
  suit: Suit;
}

export const JACK = 11;
export const QUEEN = 12;
export const KING = 13;
export const SUITS: Suit[] = ['C', 'D', 'H', 'S'];

export interface Rules {
  /** Numeral cards may capture groups that add up to their value. (Always on in the app.) */
  sums: boolean;
  /** A Jack taking a lone Jack scores a double pastra (+20). (Always on in the app.) */
  jackPastra20: boolean;
  /** House rule: a card that can capture must capture. */
  forcedCapture: boolean;
  /** Points needed to win the game. */
  target: number;
}

export const DEFAULT_RULES: Rules = { sums: true, jackPastra20: true, forcedCapture: true, target: 100 };

export interface SidePile {
  cards: Card[];
  /** Pastra bonus points earned this hand (10 each, 20 for a Jack double pastra). */
  pastraPoints: number;
  pastras: number;
}

export interface HandState {
  players: 2 | 4;
  rules: Rules;
  hands: Card[][];
  table: Card[];
  deck: Card[];
  piles: [SidePile, SidePile];
  dealer: number;
  turn: number;
  lastCapturer: number | null;
  /** Number of rounds of 4 cards dealt so far (1-based once started). */
  dealNo: number;
  over: boolean;
  /** Leftover cards swept to the last capturer at the end, for display. */
  sweep: { side: number; cards: Card[] } | null;
}

export interface MoveResult {
  player: number;
  card: Card;
  captured: Card[];
  /** 0 = none, otherwise the bonus points scored by this pastra. */
  pastra: number;
  /** True when a new round of cards was dealt after this move. */
  redealt: boolean;
}

export type Rng = () => number;

export const sideOf = (player: number): number => player % 2;

export function isNumeral(c: Card): boolean {
  return c.rank <= 10;
}

export function makeDeck(): Card[] {
  const deck: Card[] = [];
  let id = 0;
  for (const suit of SUITS) for (let rank = 1; rank <= 13; rank++) deck.push({ id: id++, rank, suit });
  return deck;
}

export function shuffle<T>(arr: T[], rng: Rng): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Card points as they count at the end of a hand (not including "most cards"). */
export function cardPoints(c: Card): number {
  if (c.suit === 'D' && c.rank === 10) return 3;
  if (c.suit === 'C' && c.rank === 2) return 2;
  if (c.rank === 1 || c.rank === JACK) return 1;
  return 0;
}

export function newHand(players: 2 | 4, dealer: number, rules: Rules, rng: Rng): HandState {
  let deck = shuffle(makeDeck(), rng);
  const table: Card[] = [];
  // Table cards first: any Jack goes to the bottom of the deck and is replaced.
  while (table.length < 4) {
    const c = deck.shift()!;
    if (c.rank === JACK) deck.push(c);
    else table.push(c);
  }
  const state: HandState = {
    players,
    rules,
    hands: Array.from({ length: players }, () => []),
    table,
    deck,
    piles: [emptyPile(), emptyPile()],
    dealer,
    turn: (dealer + 1) % players,
    lastCapturer: null,
    dealNo: 0,
    over: false,
    sweep: null,
  };
  dealRound(state);
  return state;
}

function emptyPile(): SidePile {
  return { cards: [], pastraPoints: 0, pastras: 0 };
}

function dealRound(s: HandState): void {
  for (let k = 0; k < 4; k++) {
    for (let i = 1; i <= s.players; i++) {
      const p = (s.dealer + i) % s.players;
      const c = s.deck.shift();
      if (c) s.hands[p].push(c);
    }
  }
  s.dealNo++;
}

/** Can `vals` be split entirely into groups that each sum to `target`? */
export function canPartition(vals: number[], target: number): boolean {
  if (vals.length === 0) return false;
  const total = vals.reduce((a, b) => a + b, 0);
  if (total % target !== 0 || vals.some((v) => v > target)) return false;
  const sorted = vals.slice().sort((a, b) => b - a);
  const used: boolean[] = new Array(sorted.length).fill(false);

  // Start a new group with the largest unused value, then fill it.
  const solve = (): boolean => {
    const first = used.indexOf(false);
    if (first === -1) return true;
    used[first] = true;
    const ok = fill(first + 1, target - sorted[first]);
    used[first] = false;
    return ok;
  };
  const fill = (start: number, remaining: number): boolean => {
    if (remaining === 0) return solve();
    let prev = -1;
    for (let i = start; i < sorted.length; i++) {
      const v = sorted[i];
      if (used[i] || v > remaining || v === prev) continue;
      prev = v;
      used[i] = true;
      const ok = fill(i + 1, remaining - v);
      used[i] = false;
      if (ok) return true;
    }
    return false;
  };
  return solve();
}

/** Is taking exactly `selected` from the table a legal capture for `card`? */
export function isValidCapture(card: Card, table: Card[], selected: Card[], rules: Rules): boolean {
  if (selected.length === 0) return false;
  const ids = new Set(table.map((c) => c.id));
  if (!selected.every((c) => ids.has(c.id))) return false;
  if (new Set(selected.map((c) => c.id)).size !== selected.length) return false;

  if (card.rank === JACK) return selected.length === table.length;
  if (card.rank === QUEEN || card.rank === KING) {
    const same = table.filter((c) => c.rank === card.rank);
    return selected.length === same.length && selected.every((c) => c.rank === card.rank);
  }
  if (!selected.every(isNumeral)) return false;
  if (!rules.sums) return selected.every((c) => c.rank === card.rank);
  return canPartition(selected.map((c) => c.rank), card.rank);
}

/** Every legal capture for `card` on `table` (each a list of table cards). */
export function captureOptions(card: Card, table: Card[], rules: Rules): Card[][] {
  if (table.length === 0) return [];
  if (card.rank === JACK) return [table.slice()];
  if (card.rank === QUEEN || card.rank === KING) {
    const same = table.filter((c) => c.rank === card.rank);
    return same.length ? [same] : [];
  }
  const pool = table.filter((c) => isNumeral(c) && c.rank <= card.rank && (rules.sums || c.rank === card.rank));
  const out: Card[][] = [];
  const n = pool.length;
  for (let mask = 1; mask < 1 << n; mask++) {
    let sum = 0;
    for (let i = 0; i < n; i++) if (mask & (1 << i)) sum += pool[i].rank;
    if (sum % card.rank !== 0) continue;
    const sel: Card[] = [];
    for (let i = 0; i < n; i++) if (mask & (1 << i)) sel.push(pool[i]);
    if (canPartition(sel.map((c) => c.rank), card.rank)) out.push(sel);
  }
  return out;
}

/** The capture that takes the most cards (ties: most points). Null when none. */
export function bestCapture(card: Card, table: Card[], rules: Rules): Card[] | null {
  let best: Card[] | null = null;
  let bestKey = -1;
  for (const opt of captureOptions(card, table, rules)) {
    const key = opt.length * 100 + opt.reduce((a, c) => a + cardPoints(c), 0);
    if (key > bestKey) {
      best = opt;
      bestKey = key;
    }
  }
  return best;
}

/**
 * Play `cardId` from `player`'s hand. `captureIds` = table cards to take, or
 * null/empty to lay the card down. Mutates and returns the result.
 */
export function playCard(s: HandState, player: number, cardId: number, captureIds: number[] | null): MoveResult {
  if (s.over) throw new Error('hand is over');
  if (player !== s.turn) throw new Error(`not player ${player}'s turn`);
  const hand = s.hands[player];
  const idx = hand.findIndex((c) => c.id === cardId);
  if (idx === -1) throw new Error('card not in hand');
  const card = hand[idx];

  const selected = (captureIds ?? []).map((id) => {
    const c = s.table.find((t) => t.id === id);
    if (!c) throw new Error('capture card not on table');
    return c;
  });

  if (selected.length && !isValidCapture(card, s.table, selected, s.rules)) throw new Error('illegal capture');
  // A Jack on a non-empty table always sweeps it; Q/K always take their rank.
  if (!selected.length && card.rank === JACK && s.table.length) throw new Error('a Jack must take the table');
  if (!selected.length && s.rules.forcedCapture && captureOptions(card, s.table, s.rules).length) {
    throw new Error('this card must capture');
  }

  hand.splice(idx, 1);
  let pastra = 0;
  if (selected.length) {
    const takeIds = new Set(selected.map((c) => c.id));
    const loneJack = card.rank === JACK && s.table.length === 1 && s.table[0].rank === JACK;
    s.table = s.table.filter((c) => !takeIds.has(c.id));
    const pile = s.piles[sideOf(player)];
    pile.cards.push(card, ...selected);
    s.lastCapturer = player;
    if (s.table.length === 0) {
      if (card.rank !== JACK) pastra = 10;
      else if (loneJack && s.rules.jackPastra20) pastra = 20;
      if (pastra) {
        pile.pastraPoints += pastra;
        pile.pastras++;
      }
    }
  } else {
    s.table.push(card);
  }

  let redealt = false;
  s.turn = (s.turn + 1) % s.players;
  if (s.hands.every((h) => h.length === 0)) {
    if (s.deck.length) {
      dealRound(s);
      redealt = true;
    } else {
      finishHand(s);
    }
  }
  return { player, card, captured: selected, pastra, redealt };
}

function finishHand(s: HandState): void {
  s.over = true;
  if (s.table.length) {
    // Leftovers go to the last capturer; with no capture at all, to the dealer's side.
    const side = sideOf(s.lastCapturer ?? s.dealer);
    s.sweep = { side, cards: s.table.slice() };
    s.piles[side].cards.push(...s.table);
    s.table = [];
  }
}

export interface SideScore {
  cards: number;
  mostCards: number;
  tenDiamonds: number;
  twoClubs: number;
  aces: number;
  jacks: number;
  pastraPoints: number;
  pastras: number;
  total: number;
}

export function scoreHand(s: HandState): [SideScore, SideScore] {
  const counts = s.piles.map((p) => p.cards.length);
  return s.piles.map((p, i) => {
    const has = (rank: number, suit: Suit) => p.cards.some((c) => c.rank === rank && c.suit === suit);
    const sc: SideScore = {
      cards: counts[i],
      mostCards: counts[i] > counts[1 - i] ? 3 : 0,
      tenDiamonds: has(10, 'D') ? 3 : 0,
      twoClubs: has(2, 'C') ? 2 : 0,
      aces: p.cards.filter((c) => c.rank === 1).length,
      jacks: p.cards.filter((c) => c.rank === JACK).length,
      pastraPoints: p.pastraPoints,
      pastras: p.pastras,
      total: 0,
    };
    sc.total = sc.mostCards + sc.tenDiamonds + sc.twoClubs + sc.aces + sc.jacks + sc.pastraPoints;
    return sc;
  }) as [SideScore, SideScore];
}

/** Returns the winning side, or null if nobody has won (or the leaders are tied). */
export function gameWinner(totals: [number, number], target: number): number | null {
  const [a, b] = totals;
  if (a < target && b < target) return null;
  if (a === b) return null;
  return a > b ? 0 : 1;
}

export interface Move {
  cardId: number;
  capture: number[] | null;
}

/** Can this card be laid down without capturing? */
export function canLay(card: Card, table: Card[], rules: Rules): boolean {
  if (card.rank === JACK) return table.length === 0;
  if (rules.forcedCapture) return captureOptions(card, table, rules).length === 0;
  return true;
}

/** Every legal move for a player (each capture option, plus laying down where allowed). */
export function legalMoves(s: HandState, player: number): Move[] {
  const out: Move[] = [];
  for (const card of s.hands[player]) {
    const opts = captureOptions(card, s.table, s.rules);
    for (const o of opts) out.push({ cardId: card.id, capture: o.map((c) => c.id) });
    if (card.rank === JACK ? s.table.length === 0 : !(s.rules.forcedCapture && opts.length)) {
      out.push({ cardId: card.id, capture: null });
    }
  }
  return out;
}

/** Deep-enough copy for simulation (cards themselves are immutable). */
export function cloneHand(s: HandState): HandState {
  return {
    ...s,
    hands: s.hands.map((h) => h.slice()),
    table: s.table.slice(),
    deck: s.deck.slice(),
    piles: s.piles.map((p) => ({ ...p, cards: p.cards.slice() })) as [SidePile, SidePile],
    sweep: null,
  };
}

/** Points a side has secured so far this hand (most-cards bonus only once it's locked at 27+). */
export function livePoints(s: HandState, side: number): { points: number; cards: number; ten: boolean; two: boolean; aces: number; jacks: number; pastras: number } {
  const p = s.piles[side];
  const ten = p.cards.some((c) => c.rank === 10 && c.suit === 'D');
  const two = p.cards.some((c) => c.rank === 2 && c.suit === 'C');
  const aces = p.cards.filter((c) => c.rank === 1).length;
  const jacks = p.cards.filter((c) => c.rank === JACK).length;
  const most = p.cards.length > 26 ? 3 : 0;
  return {
    points: (ten ? 3 : 0) + (two ? 2 : 0) + aces + jacks + p.pastraPoints + most,
    cards: p.cards.length,
    ten,
    two,
    aces,
    jacks,
    pastras: p.pastras,
  };
}

/** Cards a given player cannot see: not in their hand, not on the table, not captured. */
export function unseenFor(s: HandState, player: number): Card[] {
  const seen = new Set<number>();
  for (const c of s.hands[player]) seen.add(c.id);
  for (const c of s.table) seen.add(c.id);
  for (const p of s.piles) for (const c of p.cards) seen.add(c.id);
  return makeDeck().filter((c) => !seen.has(c.id));
}

/** Seeded PRNG (mulberry32) for tests and reproducible games. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
