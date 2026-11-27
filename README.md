# Pastra

**Play it: https://pastra-game.vercel.app**

**Status: playable v1.** Full rules, 1 vs 1 and 2 vs 2 (you plus a bot partner), one medium bot, Greek pottery art. Multiplayer and more bot levels are planned next.

Pastra (Πάστρα) is the Greek and Cypriot fishing card game for 2 or 4 players with one ordinary 52-card deck. You play one card a turn and capture table cards that match it or add up to it. A Jack sweeps the whole table. Clearing the table with anything else is a **pastra**, worth 10 points.

<img src="docs/desktop.png" alt="Pastra on desktop: a blue oval table with a marble rim and Greek key bands; the 10 of diamonds is selected and the 2 of clubs, 7 of diamonds and Ace of hearts glow gold as its capture" width="720">

<img src="docs/menu.png" alt="The Pastra menu: a black-figure Jack, the 10 of diamonds and a red-figure King above the title ΠΑΣΤΡΑ, with player, target and house-rule options" width="560">

## How to play

1. Everyone gets 4 cards and 4 go face up on the table. When hands run out, everyone gets 4 more (none to the table) until the deck is gone.
2. On your turn, tap a card in your hand. The biggest capture is pre-selected and glows gold. Tap table cards to choose a different capture, then press **Take**, or press **Lay down** to leave the card on the table. Tapping the same hand card again plays it.
   - **A–10** take cards of the same rank, or numeral cards that add up to the card's value (A = 1). For example, a 7 takes 4 + 3, and you can take several groups at once.
   - **Queen / King** take only Queens / Kings.
   - **Jack** sweeps everything. On an empty table it just sits there.
3. **Pastra:** clear the table with any card except a Jack for **+10**.
4. At the end of a hand, leftover table cards go to whoever captured last.

Keys: `1`–`4` pick a card, `Enter` plays it, `L` lays it down, `Esc` cancels.

### Scoring (per hand)

| | Points |
|---|---|
| Most cards (27 or more) | 3 |
| 10♦ | 3 |
| 2♣ | 2 |
| Each Ace | 1 |
| Each Jack | 1 |
| Each pastra | 10 |

First side to 100 wins (51 in a quick game). The menu has house-rule toggles: capture by sums on or off, and "Jack on a lone Jack = double pastra (+20)". The full researched ruleset, including the variants and where the sources disagree, is in [RULES.md](RULES.md).

## The bot

There is one bot, at medium difficulty ([src/bot.ts](src/bot.ts)). It looks one move ahead and counts cards. For every legal play it scores:

- the points it captures, plus any pastra;
- minus its "exposure": the chance that the next (opposing) player holds a card that clears what's left for a pastra, or a Jack that sweeps it. The bot works this out only from cards it could legitimately have seen.

It saves Jacks for valuable tables and avoids laying down 10♦ or 2♣. In 2 vs 2, your partner Eleni and both opponents use the same bot.

## Art

Everything is drawn in code as SVG; there are no image assets ([src/art.ts](src/art.ts)).

- **Face cards** are painted like Greek vases. Black suits use black-figure style (black figures on terracotta), and red suits use red-figure style (terracotta figures on black). The Jack is a hoplite in a Corinthian helmet, the Queen wears a diadem, and the King is bearded and crowned.
- **Card backs** show an amphora with a Greek key band.
- **The table** is Aegean blue with a marble rim and meander bands. Faint Ionic columns frame wide screens.
- **Fonts** are Cinzel and EB Garamond, from Google Fonts. Sounds are synthesized with Web Audio.

## Run locally

```powershell
npm install
npm run dev     # http://127.0.0.1:5371
npm test        # rules engine + bot tests
npm run build
```

## Verification

- **Automated tests** (`npm test`, Vitest, [tests/engine.test.ts](tests/engine.test.ts)):
  - capture legality: rank, sums, multi-group sums, Q/K rank-only, the Jack sweep, and faces never joining sums;
  - pastra rules: numeral clears, Jack sweeps never scoring, and Jack-on-Jack at 0 or 20 depending on the toggle;
  - the leftover sweep;
  - 60 seeded full hands each for 2 and 4 players: every card is dealt, 48 plays, 52 cards captured, and 16 fixed points (13 on a 26–26 tie);
  - the medium bot outscoring a random bot over 300 hands.
- **Manual browser checks:**
  - a full 1 vs 1 hand and a 2 vs 2 game to 51 driven through the real UI, with no console errors;
  - the score summary matching the rules;
  - desktop at 1280×800 and a narrow window at about 660 px.
- **Not yet tested:** real phones and touch input, sound on iOS Safari, and play-testing by real players. Bot strength hasn't been measured against people.

## Known limitations

- Single device only. There's no online or hot-seat multiplayer yet.
- One bot level.
- Captured piles are face down, as in the real game. You can turn on card counts in the menu.
- Mobile layout works but hasn't been polished.

## Story and credits

Zach asked for a browser version of Pastra, the Greek card game he knew, with a Greek art style. The rules were researched first from several sources and reconciled in [RULES.md](RULES.md). Zach confirmed that this was the game he meant, and then the game was built.

Built with heavy AI assistance: Claude Code (Opus) researched the rules and wrote the code, art and tests. Zach chose the game and the scope (full rules, one medium bot first, multiplayer later) and directs the play-testing.

All rights reserved; source is public to read.
