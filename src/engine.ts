// Pastra rules engine. Pure state and functions, no DOM. See RULES.md.

export type Suit = 'C' | 'D' | 'H' | 'S';
export interface Card {
  id: number;
  rank: number; // 1 = Ace … 10, 11 = Jack, 12 = Queen, 13 = King
  suit: Suit;
}

export const JACK = 11;
export const QUEEN = 12;
export const KING = 13;
const SUITS: Suit[] = ['C', 'D', 'H', 'S'];

export interface Rules {
  /** House rule: a card that can capture must capture. */
  forcedCapture: boolean;
  /** Points needed to win the game. */
  target: number;
}

export const DEFAULT_RULES: Rules = { forcedCapture: true, target: 100 };

export interface SidePile {
  cards: Card[];
  /** Pastra bonus points earned this hand (10 each, 20 for a Jack on a lone Jack). */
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
  /** Rounds of 4 cards dealt so far. */
  dealNo: number;
  over: boolean;
  /** Leftover cards given to the last capturer at the end, for display. */
  sweep: { side: number; cards: Card[] } | null;
}

export interface Move {
  cardId: number;
  /** Table cards to take, or null to lay the card down. */
  capture: number[] | null;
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

/** Bonus for playing `card` and taking everything on `table`: 10, or 20 for a Jack on a lone Jack. */
export function pastraBonus(card: Card, table: Card[]): number {
  if (card.rank !== JACK) return 10;
  return table.length === 1 && table[0].rank === JACK ? 20 : 0;
}

// ---------------------------------------------------------------- dealing

export function newHand(players: 2 | 4, dealer: number, rules: Rules, rng: Rng): HandState {
  const deck = shuffle(makeDeck(), rng);
  const table: Card[] = [];
  // Table cards first: a Jack goes to the bottom of the deck and is replaced.
  while (table.length < 4) {
    const c = deck.shift()!;
    if (c.rank === JACK) deck.push(c);
    else table.push(c);
  }
  const emptyPile = (): SidePile => ({ cards: [], pastraPoints: 0, pastras: 0 });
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

function dealRound(s: HandState): void {
  for (let k = 0; k < 4; k++) {
    for (let i = 1; i <= s.players; i++) {
      const c = s.deck.shift();
      if (c) s.hands[(s.dealer + i) % s.players].push(c);
    }
  }
  s.dealNo++;
}

// ---------------------------------------------------------------- captures

/** Can `vals` be split entirely into groups that each sum to `target`? */
export function canPartition(vals: number[], target: number): boolean {
  if (vals.length === 0) return false;
  const total = vals.reduce((a, b) => a + b, 0);
  if (total % target !== 0 || vals.some((v) => v > target)) return false;
  const sorted = vals.slice().sort((a, b) => b - a);
  const used: boolean[] = new Array(sorted.length).fill(false);

  // Start each group with the largest unused value, then fill it.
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

/** Every legal capture for `card` on `table` (each a list of table cards). */
export function captureOptions(card: Card, table: Card[]): Card[][] {
  if (table.length === 0) return [];
  if (card.rank === JACK) return [table.slice()];
  if (card.rank > 10) {
    // Queens and Kings take every card of their own rank and nothing else.
    const same = table.filter((c) => c.rank === card.rank);
    return same.length ? [same] : [];
  }
  // Numerals take any set of numerals that splits into groups summing to the card.
  const pool = table.filter((c) => c.rank <= card.rank);
  const out: Card[][] = [];
  for (let mask = 1; mask < 1 << pool.length; mask++) {
    const sel = pool.filter((_, i) => mask & (1 << i));
    if (canPartition(sel.map((c) => c.rank), card.rank)) out.push(sel);
  }
  return out;
}

/** Is taking exactly `selected` from the table a legal capture for `card`? */
export function isValidCapture(card: Card, table: Card[], selected: Card[]): boolean {
  const want = new Set(selected.map((c) => c.id));
  if (want.size !== selected.length) return false;
  return captureOptions(card, table).some((o) => o.length === want.size && o.every((c) => want.has(c.id)));
}

/** The capture that takes the most cards (ties: most points). Null when none. */
export function bestCapture(card: Card, table: Card[]): Card[] | null {
  let best: Card[] | null = null;
  let bestKey = -1;
  for (const opt of captureOptions(card, table)) {
    const key = opt.length * 100 + opt.reduce((a, c) => a + cardPoints(c), 0);
    if (key > bestKey) {
      best = opt;
      bestKey = key;
    }
  }
  return best;
}

/** Can this card be laid down without capturing? A Jack never can if the table has cards. */
export function canLay(card: Card, table: Card[], rules: Rules): boolean {
  if (card.rank === JACK) return table.length === 0;
  return !rules.forcedCapture || captureOptions(card, table).length === 0;
}

/** Every legal move for a player: each capture option, plus laying down where allowed. */
export function legalMoves(s: HandState, player: number): Move[] {
  const out: Move[] = [];
  for (const card of s.hands[player]) {
    for (const o of captureOptions(card, s.table)) out.push({ cardId: card.id, capture: o.map((c) => c.id) });
    if (canLay(card, s.table, s.rules)) out.push({ cardId: card.id, capture: null });
  }
  return out;
}

// ---------------------------------------------------------------- playing

/** Play a card. `captureIds` = table cards to take, or null/empty to lay it down. Mutates the state. */
export function playCard(s: HandState, player: number, cardId: number, captureIds: number[] | null): MoveResult {
  if (s.over) throw new Error('hand is over');
  if (player !== s.turn) throw new Error(`not player ${player}'s turn`);
  const hand = s.hands[player];
  const card = hand.find((c) => c.id === cardId);
  if (!card) throw new Error('card not in hand');
  const captured = s.table.filter((c) => captureIds?.includes(c.id));
  if (captured.length !== (captureIds?.length ?? 0)) throw new Error('capture card not on table');

  let pastra = 0;
  if (captured.length) {
    if (!isValidCapture(card, s.table, captured)) throw new Error('illegal capture');
    const before = s.table;
    s.table = before.filter((c) => !captured.includes(c));
    const pile = s.piles[sideOf(player)];
    pile.cards.push(card, ...captured);
    s.lastCapturer = player;
    if (s.table.length === 0) pastra = pastraBonus(card, before);
    if (pastra) {
      pile.pastraPoints += pastra;
      pile.pastras++;
    }
  } else {
    if (!canLay(card, s.table, s.rules)) throw new Error(card.rank === JACK ? 'a Jack must take the table' : 'this card must capture');
    s.table.push(card);
  }
  hand.splice(hand.indexOf(card), 1);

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
  return { player, card, captured, pastra, redealt };
}

function finishHand(s: HandState): void {
  s.over = true;
  if (s.table.length) {
    // Leftovers go to the last capturer; with no capture at all, to the dealer's side.
    const side = sideOf(s.lastCapturer ?? s.dealer);
    s.sweep = { side, cards: s.table };
    s.piles[side].cards.push(...s.table);
    s.table = [];
  }
}

// ---------------------------------------------------------------- scoring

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

/**
 * Each side's score for the hand so far. "Most cards" counts once a side holds
 * 27 or more, so this is the running score mid-hand and the final score at the end.
 */
export function scoreHand(s: HandState): [SideScore, SideScore] {
  return s.piles.map((p) => {
    const count = (f: (c: Card) => boolean) => p.cards.filter(f).length;
    const sc: SideScore = {
      cards: p.cards.length,
      mostCards: p.cards.length > 26 ? 3 : 0,
      tenDiamonds: count((c) => c.rank === 10 && c.suit === 'D') * 3,
      twoClubs: count((c) => c.rank === 2 && c.suit === 'C') * 2,
      aces: count((c) => c.rank === 1),
      jacks: count((c) => c.rank === JACK),
      pastraPoints: p.pastraPoints,
      pastras: p.pastras,
      total: 0,
    };
    sc.total = sc.mostCards + sc.tenDiamonds + sc.twoClubs + sc.aces + sc.jacks + sc.pastraPoints;
    return sc;
  }) as [SideScore, SideScore];
}

/** The winning side, or null if nobody has reached the target (or the leaders are tied). */
export function gameWinner(totals: [number, number], target: number): number | null {
  const [a, b] = totals;
  if ((a < target && b < target) || a === b) return null;
  return a > b ? 0 : 1;
}

// ---------------------------------------------------------------- helpers

/** Cards a player cannot see: not in their hand, not on the table, not captured. */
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
