// Bot strength benchmark. Not part of the normal test run:
//   BENCH='[{"a":"expert","b":"hard","deals":100}]' npx vitest run bench
// Each deal is played twice with the seats swapped, so card luck mostly cancels.
import { it } from 'vitest';
import { DEFAULT_RULES, newHand, playCard, scoreHand, seededRng } from '../src/engine';
import { chooseMove } from '../src/bot';

declare const process: { env: Record<string, string | undefined> };
const spec = process.env.BENCH;

it.runIf(spec)('bench', () => {
  for (const cfg of JSON.parse(spec!)) {
    const players = cfg.players ?? 2;
    const diffs: number[] = [];
    const t0 = Date.now();
    let moves = 0;
    for (let d = 0; d < cfg.deals; d++) {
      let pair = 0;
      for (const aSide of [0, 1]) {
        const s = newHand(players, d % players, DEFAULT_RULES, seededRng(1000 + d));
        const rng = seededRng(77 + d * 2 + aSide);
        while (!s.over) {
          const mine = s.turn % 2 === aSide;
          const m = chooseMove(s, s.turn, rng, mine ? cfg.a : cfg.b, { timeMs: undefined, ...(mine ? cfg.optsA : cfg.optsB) });
          playCard(s, s.turn, m.cardId, m.capture);
          moves++;
        }
        const sc = scoreHand(s);
        pair += sc[aSide].total - sc[1 - aSide].total;
      }
      diffs.push(pair / 2);
    }
    const mean = diffs.reduce((x, y) => x + y, 0) / diffs.length;
    const sd = Math.sqrt(diffs.reduce((x, y) => x + (y - mean) ** 2, 0) / (diffs.length - 1));
    console.log(`BENCH ${JSON.stringify(cfg)} => A minus B per hand: ${mean.toFixed(2)} ± ${(sd / Math.sqrt(diffs.length)).toFixed(2)} (${((Date.now() - t0) / moves).toFixed(1)} ms/move)`);
  }
}, 3600000);
