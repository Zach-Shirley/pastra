// Medium bot: one-ply heuristic with card counting. It only uses what a
// real player could know: its own hand, the table, and cards already played.

import {
  type Card,
  type HandState,
  type Rng,
  JACK,
  QUEEN,
  KING,
  captureOptions,
  cardPoints,
  isValidCapture,
  unseenFor,
} from './engine';

export interface BotMove {
  cardId: number;
  capture: number[] | null;
}

/** Points-ish value of a card for the bot (card points + a share of "most cards"). */
function worth(c: Card): number {
  return cardPoints(c) + 0.12;
}

/** P(a hand of `h` random cards from `u` unseen holds at least one of `k` specific cards). */
function pAtLeastOne(k: number, u: number, h: number): number {
  if (k <= 0 || h <= 0 || u <= 0) return 0;
  if (h >= u) return 1;
  let pNone = 1;
  for (let i = 0; i < h; i++) pNone *= (u - k - i) / (u - i);
  return 1 - Math.max(0, pNone);
}

/** Ranks (other than Jack) whose single card would clear this whole table. */
function clearingRanks(table: Card[], s: HandState): number[] {
  const out: number[] = [];
  for (let r = 1; r <= KING; r++) {
    if (r === JACK) continue;
    const probe: Card = { id: -1, rank: r, suit: 'S' };
    if (isValidCapture(probe, table, table, s.rules)) out.push(r);
  }
  return out;
}

/** Expected loss from handing the next (opposing) player this table. */
function exposure(table: Card[], s: HandState, unseen: Card[], oppHand: number): number {
  if (table.length === 0) return 0;
  const u = unseen.length;
  const countRank = (r: number) => unseen.filter((c) => c.rank === r).length;
  const tableValue = table.reduce((a, c) => a + worth(c), 0);

  let risk = 0;
  // Pastra risk: one card that clears everything.
  const ranks = clearingRanks(table, s);
  const k = ranks.reduce((a, r) => a + countRank(r), 0);
  const pClear = pAtLeastOne(k, u, oppHand);
  risk += pClear * (10 + tableValue);

  // Jack sweep risk.
  const jacksLeft = countRank(JACK);
  const pJack = pAtLeastOne(jacksLeft, u, oppHand);
  const loneJack = table.length === 1 && table[0].rank === JACK;
  risk += pJack * (tableValue + 0.12 + (loneJack && s.rules.jackPastra20 ? 20 : 0)) * (1 - pClear * 0.5);

  // Partial captures: each table card that could be matched by rank.
  for (const c of table) {
    if (c.rank === QUEEN || c.rank === KING || c.rank <= 10) {
      const p = pAtLeastOne(countRank(c.rank), u, oppHand);
      risk += p * worth(c) * 0.35;
    }
  }
  return risk;
}

export function chooseMove(s: HandState, player: number, rng: Rng): BotMove {
  const hand = s.hands[player];
  const unseen = unseenFor(s, player);
  const next = (player + 1) % s.players;
  const oppHand = s.hands[next].length; // known: everyone can see hand sizes
  const lastCardsOfHand = s.deck.length === 0;
  const cardsLeftForMe = hand.length;

  let best: BotMove | null = null;
  let bestScore = -Infinity;

  for (const card of hand) {
    const options = captureOptions(card, s.table, s.rules);
    const candidates: (Card[] | null)[] = options.length ? options : [];
    // Laying down is always possible unless it's a Jack on a non-empty table.
    if (!(card.rank === JACK && s.table.length)) candidates.push(null);

    for (const cap of candidates) {
      let score = 0;
      let after: Card[];
      if (cap) {
        const ids = new Set(cap.map((c) => c.id));
        after = s.table.filter((c) => !ids.has(c.id));
        score += worth(card) + cap.reduce((a, c) => a + worth(c), 0);
        if (after.length === 0) {
          const loneJack = card.rank === JACK && s.table.length === 1 && s.table[0].rank === JACK;
          if (card.rank !== JACK) score += 10;
          else if (loneJack && s.rules.jackPastra20) score += 20;
        }
        if (card.rank === JACK) {
          // Jacks are precious: don't spend one on a cheap table unless the hand is ending.
          const tableWorth = cap.reduce((a, c) => a + worth(c), 0);
          const holdValue = lastCardsOfHand && cardsLeftForMe <= 2 ? 0.3 : 2.2;
          score -= Math.max(0, holdValue - tableWorth * 0.6);
        }
      } else {
        after = [...s.table, card];
        // Giving a valuable card to the table is a cost in itself.
        score -= cardPoints(card) * 0.6;
        // Keep Jacks for later.
        if (card.rank === JACK) score -= 1.5;
      }

      // Last capturer takes leftovers: on the final card of the hand, exposure is moot for the
      // table itself but whoever captured last gets what remains.
      const finalPlay = lastCardsOfHand && s.hands.every((h, i) => (i === player ? h.length === 1 : h.length === 0));
      if (finalPlay) {
        if (cap) score += after.reduce((a, c) => a + worth(c), 0);
      } else {
        score -= exposure(after, s, unseen, oppHand);
      }

      score += (rng() - 0.5) * 0.4; // a little personality
      if (score > bestScore) {
        bestScore = score;
        best = { cardId: card.id, capture: cap ? cap.map((c) => c.id) : null };
      }
    }
  }
  return best!;
}

/** Baseline bot used in tests: biggest capture, else a random card. */
export function chooseRandomMove(s: HandState, player: number, rng: Rng): BotMove {
  const hand = s.hands[player];
  for (const card of hand) {
    const opts = captureOptions(card, s.table, s.rules);
    if (opts.length) {
      opts.sort((a, b) => b.length - a.length);
      return { cardId: card.id, capture: opts[0].map((c) => c.id) };
    }
  }
  const layable = hand.filter((c) => !(c.rank === JACK && s.table.length));
  const pick = layable.length ? layable[Math.floor(rng() * layable.length)] : hand[0];
  const cap = pick.rank === JACK && s.table.length ? s.table.map((c) => c.id) : null;
  return { cardId: pick.id, capture: cap };
}
