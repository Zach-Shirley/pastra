# Pastra

**Play it: https://pastra-game.vercel.app**

**Status: playable v2.** Full rules, 1 vs 1 and 2 vs 2 (you plus a bot partner), four bot levels from Easy to Expert, a deal animation, live point tracking, and a colourful vase-painting deck. Online multiplayer is planned next.

Pastra (Πάστρα) is the Greek and Cypriot fishing card game for 2 or 4 players with one ordinary 52-card deck. You play one card a turn and capture table cards that match it or add up to it. A Jack sweeps the whole table. Clearing the table with anything else is a **pastra**, worth 10 points.

<img src="docs/desktop.png" alt="Pastra on desktop: a blue oval table with a marble rim and Greek key bands; the 10 of diamonds is selected and the 2 of clubs, 7 of diamonds and Ace of hearts glow gold as its capture" width="720">

<img src="docs/deck.png" alt="The whole Pastra deck: spades in terracotta with a Greek key, clubs in olive with waves, hearts in wine with dots, diamonds in Aegean blue and gold with zigzags; each Ace has a rosette and each face card carries its own prop" width="720">

## How to play

1. Everyone gets 4 cards and 4 go face up on the table. When hands run out, everyone gets 4 more (none to the table) until the deck is gone.
2. On your turn, tap a card in your hand. The biggest capture is pre-selected and glows gold. Tap table cards to choose a different capture, then press **Take**, or press **Lay down** to leave the card on the table. Tapping the same hand card again plays it.
   - **A–10** take cards of the same rank, or numeral cards that add up to the card's value (A = 1). For example, a 7 takes 4 + 3, and you can take several groups at once.
   - **Queen / King** take only Queens / Kings.
   - **Jack** sweeps everything. On an empty table it just sits there.
3. **Must capture** (house rule, on by default): if the card you play can capture something, it has to. Cards that can capture show a small gold mark above them.
4. **Pastra:** clear the table with any card except a Jack for **+10**. A Jack taking a lone Jack is a **double pastra, +20**.
5. At the end of a hand, leftover table cards go to whoever captured last.

Keys: `1`–`4` pick a card, `Enter` plays it, `L` lays it down, `Esc` cancels.

Your game is saved in the browser after every move. If you reload or close the tab, it picks up where you stopped.

### Scoring (per hand)

| | Points |
|---|---|
| Most cards (27 or more) | 3 |
| 10♦ | 3 |
| 2♣ | 2 |
| Each Ace | 1 |
| Each Jack | 1 |
| Each pastra | 10 (20 for Jack on lone Jack) |

First side to 100 wins (51 in a quick game). Capturing by adding up and the Jack-on-Jack double pastra are fixed rules. "Must capture" is a house rule you can switch off. During a hand, each side's points so far and the point cards still out are shown by default; you can hide them. The full researched ruleset, including the variants and where the sources disagree, is in [RULES.md](RULES.md).

## The bots

Four levels ([src/bot.ts](src/bot.ts)). Every bot sees only what a real player could: its own hand, the table, cards already played and how many cards each player holds.

| Level | How it plays |
|---|---|
| **Easy** | Takes the biggest capture it sees, otherwise lays a random card. Plays a random legal move 30% of the time. |
| **Medium** | Looks one move ahead and counts cards. It scores each play by points captured, minus its "exposure": the chance the next opponent holds a card that clears what's left for a pastra, or a Jack that sweeps it. It saves Jacks for valuable tables and avoids laying down the 10♦ or 2♣. |
| **Hard** | Deals the cards it can't see at random 30 times. In each deal it tries every move and plays the rest of the deal out with medium-level play for everyone. It picks the move with the best average result. |
| **Expert** | Deals the hidden cards at random up to 250 times. In each deal it searches every line of play to the end of the deal (minimax), assuming both sides play their best. With four players the tree is too big at the start of a deal, so it searches a few moves deep and finishes with medium-level play. |

Hard and Expert run in a Web Worker so the page stays smooth. In 2 vs 2, your partner Eleni and both opponents use the level you pick.

**Measured strength.** [bench/strength.test.ts](bench/strength.test.ts) plays each deal twice with the seats swapped, so card luck mostly cancels. Results in points per hand (± one standard error), over 300 two-player deals unless noted:

| Match | Edge per hand |
|---|---|
| Hard over Medium | +2.96 ± 0.43 |
| Expert over Hard | +1.48 ± 0.42 |
| Hard with 150 samples over Hard with 30 | +0.09 ± 0.38 (no gain) |
| Hard over Medium, 2 vs 2 (200 deals) | +1.66 ± 0.57 |
| Expert over Hard, 2 vs 2 (200 deals) | +2.02 ± 0.51 |

Extra samples don't help Hard, so the gain at Expert comes from the search. Nobody has measured the bots against human players yet.

## Art

Everything is drawn in code as SVG; there are no image assets ([src/art.ts](src/art.ts)).

- **Each suit has its own palette and border pattern**, loosely after Greek vase painting:
  - ♠ terracotta with a Greek key;
  - ♣ olive with running waves;
  - ♥ wine-black with red figures and dots;
  - ♦ Aegean blue and gold with zigzags.
  Number cards carry the suit's pattern as a thin band, and each Ace sits in its own rosette.
- **Face cards have their own props:**
  - Jacks: a spear, a bow or a sword, and a different shield device per suit.
  - Queens: a mirror, an olive sprig, a lotus or a small amphora.
  - Kings: a lotus sceptre, Zeus's thunderbolt, a lyre or Poseidon's trident.
  Open **See the deck** in the menu, or add `?deck` to the URL, to see all 52.
- **Four card backs:** Amphora, Aegean waves, Olive wreath and Rosette.
- **Four table colours:** Aegean, Olive grove, Wine dark and Marble. The table has a marble rim and Greek key bands, and faint Ionic columns frame wide screens.
- **Animation:** cards are dealt from the deck at the start of every hand and on each redeal. A played card flies from the hand to the table, and captured cards fly to the capturer's pile. A pastra sets off a burst of olive leaves.
- **Fonts** are Cinzel and EB Garamond, from Google Fonts. Sounds are synthesized with Web Audio.

## Run locally

```powershell
npm install
npm run dev     # http://127.0.0.1:5371
npm test        # rules engine + bot tests (about 30 s)
npm run build
```

## Code map

| File | What it holds |
|---|---|
| [src/engine.ts](src/engine.ts) | The rules: dealing, legal captures, playing a card, scoring. No screen code, so a multiplayer server can reuse it. |
| [src/bot.ts](src/bot.ts) | The four bot levels. |
| [src/main.ts](src/main.ts) | The game screen, input, turn flow and menus. |
| [src/anim.ts](src/anim.ts) | Card flights and the leaf burst. |
| [src/art.ts](src/art.ts) | All card, card-back and decoration drawings. |
| [src/settings.ts](src/settings.ts) | Saved options and win records. |

## Verification

- **Automated tests** (`npm test`, Vitest, [tests/engine.test.ts](tests/engine.test.ts), [tests/bots.test.ts](tests/bots.test.ts)):
  - capture legality: rank, sums, multi-group sums, Q/K rank-only, the Jack sweep, and faces never joining sums;
  - pastra rules: numeral clears score 10, ordinary Jack sweeps score nothing, and a Jack on a lone Jack scores 20;
  - must-capture: laying down a card that can capture is refused, including sum captures, and the list of legal moves respects it;
  - the leftover sweep;
  - 60 seeded full hands each for 2 and 4 players: every card is dealt, 48 plays, 52 cards captured, and 16 fixed points (13 on a 26–26 tie);
  - the bot ladder on paired deals: Medium beats a random bot and Easy, Hard beats Medium, Expert beats Medium, and every level plays legal 4-player hands.
- **Manual browser checks:**
  - full games driven through the real UI, including a 2 vs 2 game on Expert with the worker running, with no console errors;
  - the deal animation and must-capture buttons;
  - a 2 vs 2 game to the win screen at 375×812, a 1 vs 1 game on Hard at 1280×800, and a mid-hand reload that restored the same hand, table and scores (2026-12-10);
  - the score summary matching the rules;
  - desktop at 1280×800 and a narrow window at about 660 px.
- **Not yet tested:** real phones and touch input (phone checks so far are an emulated 375×812 window), sound on iOS Safari, and play-testing by real players. Bot strength hasn't been measured against people.

## Known limitations

- Single device only. There's no online or hot-seat multiplayer yet.
- Bot strength has been measured only bot against bot, not against people.
- The phone layout has been checked in an emulated phone window only, not on a real device.
- If the background worker that runs Hard and Expert crashes, those bots play at Medium level until the page is reloaded.

## Story and credits

Zach asked for a browser version of Pastra, the Greek card game he knew, with a Greek art style. The rules were researched first from several sources and reconciled in [RULES.md](RULES.md). Zach confirmed that this was the game he meant, and then the game was built.

Built with heavy AI assistance: Claude Code (Opus) researched the rules and wrote the code, art and tests. Zach chose the game and the scope. He started with full rules and one medium bot. After play-testing he found the missing must-capture rule, made the sum and Jack-on-Jack rules standard, and asked for live points, a deal animation, harder bots and more varied art. He directs the play-testing.

All rights reserved; source is public to read.
