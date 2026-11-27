// Card art as inline SVG, loosely after Greek vase painting. Each suit has its
// own palette and border pattern, and every face card has its own props:
//   ♠ Spades    terracotta ground, black figures, Greek key
//   ♣ Clubs     olive ground, black figures, running waves
//   ♥ Hearts    wine-black ground, red figures, dots
//   ♦ Diamonds  Aegean blue ground, gold figures, zigzag

import { type Card, type Suit, JACK, QUEEN, KING, cardPoints } from './engine';

const SUIT_PATH: Record<Suit, string> = {
  H: 'M50 88 C22 66 6 48 14 30 C21 15 40 14 50 30 C60 14 79 15 86 30 C94 48 78 66 50 88 Z',
  D: 'M50 6 L84 50 L50 94 L16 50 Z',
  S: 'M50 6 C34 28 8 42 12 62 C15 78 36 80 46 66 C45 78 40 87 32 94 L68 94 C60 87 55 78 54 66 C64 80 85 78 88 62 C92 42 66 28 50 6 Z',
  C: 'M50 8 a19 19 0 1 1 -0.1 0 Z M27 42 a19 19 0 1 1 -0.1 0 Z M73 42 a19 19 0 1 1 -0.1 0 Z M46 52 C46 74 40 86 32 94 L68 94 C60 86 54 74 54 52 Z',
};

export const SUIT_NAME: Record<Suit, string> = { C: 'clubs', D: 'diamonds', H: 'hearts', S: 'spades' };
export const SUIT_CHAR: Record<Suit, string> = { C: '♣', D: '♦', H: '♥', S: '♠' };
export const isRed = (s: Suit) => s === 'H' || s === 'D';

export function rankLabel(rank: number): string {
  return rank === 1 ? 'A' : rank === JACK ? 'J' : rank === QUEEN ? 'Q' : rank === KING ? 'K' : String(rank);
}

export function cardName(c: Card): string {
  const r = c.rank === 1 ? 'Ace' : c.rank === JACK ? 'Jack' : c.rank === QUEEN ? 'Queen' : c.rank === KING ? 'King' : String(c.rank);
  return `${r} of ${SUIT_NAME[c.suit]}`;
}

export function shortName(c: Card): string {
  return `${rankLabel(c.rank)}${SUIT_CHAR[c.suit]}`;
}

const INK = '#1b1410';
const CLAY = '#c8633a';
const CLAY_LIGHT = '#e9946a';
const IVORY = '#f7eedb';
const OLIVE = '#7f8c45';
const OLIVE_LIGHT = '#c7d08a';
const WINE = '#2c0e14';
const AEGEAN = '#1f5594';
const GOLD = '#e6c15a';

type Pattern = 'meander' | 'wave' | 'dots' | 'zigzag' | 'eggs';

interface SuitTheme {
  pip: string; // pip/index color
  ground: string; // face-card panel
  fig: string; // figure color
  line: string; // incised detail color
  band: string; // border band color on face cards
  pattern: Pattern;
  accent: string; // number-card band + ace rosette
}

const THEME: Record<Suit, SuitTheme> = {
  S: { pip: INK, ground: CLAY, fig: INK, line: CLAY, band: INK, pattern: 'meander', accent: CLAY },
  C: { pip: INK, ground: OLIVE, fig: INK, line: OLIVE_LIGHT, band: INK, pattern: 'wave', accent: OLIVE },
  H: { pip: '#b2321e', ground: WINE, fig: CLAY_LIGHT, line: WINE, band: CLAY_LIGHT, pattern: 'dots', accent: '#8e2a30' },
  D: { pip: '#b2321e', ground: AEGEAN, fig: GOLD, line: AEGEAN, band: GOLD, pattern: 'zigzag', accent: AEGEAN },
};

function pip(suit: Suit, x: number, y: number, size: number, flip = false, color = 'currentColor'): string {
  const s = size / 100;
  const rot = flip ? ` rotate(180 50 50)` : '';
  return `<path d="${SUIT_PATH[suit]}" fill="${color}" transform="translate(${x - size / 2} ${y - size / 2}) scale(${s})${rot}"/>`;
}

// Pip positions on a 100 × 145 card (x, y).
const PIPS: Record<number, [number, number][]> = {
  2: [[50, 34], [50, 111]],
  3: [[50, 34], [50, 72.5], [50, 111]],
  4: [[32, 34], [68, 34], [32, 111], [68, 111]],
  5: [[32, 34], [68, 34], [50, 72.5], [32, 111], [68, 111]],
  6: [[32, 34], [68, 34], [32, 72.5], [68, 72.5], [32, 111], [68, 111]],
  7: [[32, 34], [68, 34], [50, 53], [32, 72.5], [68, 72.5], [32, 111], [68, 111]],
  8: [[32, 34], [68, 34], [50, 53], [32, 72.5], [68, 72.5], [50, 92], [32, 111], [68, 111]],
  9: [[32, 32], [68, 32], [32, 58], [68, 58], [50, 72.5], [32, 87], [68, 87], [32, 113], [68, 113]],
  10: [[32, 32], [68, 32], [50, 45], [32, 58], [68, 58], [32, 87], [68, 87], [50, 100], [32, 113], [68, 113]],
};

/** A horizontal ornamental band of `pattern` from x0, width w, at y with height h. */
export function band(pattern: Pattern, x0: number, y: number, w: number, h: number, color: string): string {
  const sw = Math.max(0.6, h / 9);
  let d = '';
  switch (pattern) {
    case 'meander': {
      const u = h / 5;
      for (let x = x0; x + h <= x0 + w + 0.01; x += h) {
        d += `M${x} ${y + h} V${y} H${x + 4 * u} V${y + 3 * u} H${x + 2 * u} V${y + 2 * u} H${x + 3 * u} V${y + u} H${x + u} V${y + 4 * u} H${x + 5 * u} `;
      }
      return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="square"/>`;
    }
    case 'wave': {
      // Running-dog scroll: a wave whose crests curl over.
      const u = h * 1.4;
      d = `M${x0} ${y + h}`;
      for (let x = x0; x + u <= x0 + w + 0.01; x += u) {
        d += ` C${x + u * 0.35} ${y + h}, ${x + u * 0.25} ${y}, ${x + u * 0.6} ${y} S${x + u * 0.8} ${y + h * 0.55}, ${x + u * 0.55} ${y + h * 0.5} M${x + u * 0.55} ${y + h * 0.5} C${x + u * 0.75} ${y + h * 0.9}, ${x + u * 0.9} ${y + h}, ${x + u} ${y + h}`;
      }
      return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${sw * 1.1}" stroke-linecap="round"/>`;
    }
    case 'dots': {
      let out = `<path d="M${x0} ${y + 0.5} H${x0 + w} M${x0} ${y + h - 0.5} H${x0 + w}" stroke="${color}" stroke-width="${sw * 0.8}"/>`;
      const n = Math.max(2, Math.floor(w / (h * 0.9)));
      for (let i = 0; i < n; i++) out += `<circle cx="${x0 + (i + 0.5) * (w / n)}" cy="${y + h / 2}" r="${h * 0.2}" fill="${color}"/>`;
      return out;
    }
    case 'zigzag': {
      const u = h * 0.9;
      d = `M${x0} ${y + h}`;
      let up = true;
      for (let x = x0 + u / 2; x <= x0 + w + 0.01; x += u / 2) {
        d += ` L${x} ${up ? y : y + h}`;
        up = !up;
      }
      return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${sw * 1.1}" stroke-linejoin="miter"/>`;
    }
    case 'eggs': {
      let out = `<path d="M${x0} ${y} H${x0 + w}" stroke="${color}" stroke-width="${sw}"/>`;
      const n = Math.max(2, Math.floor(w / (h * 0.9)));
      for (let i = 0; i < n; i++) {
        const cx = x0 + (i + 0.5) * (w / n);
        out += `<ellipse cx="${cx}" cy="${y + h * 0.55}" rx="${h * 0.28}" ry="${h * 0.36}" fill="none" stroke="${color}" stroke-width="${sw}"/>`;
        if (i < n - 1) out += `<path d="M${cx + w / n / 2} ${y + h * 0.2} V${y + h}" stroke="${color}" stroke-width="${sw}"/>`;
      }
      return out;
    }
  }
}

// ---------------------------------------------------------------- figures
// Drawn on a 100 × 100 box facing right. `fig` is the figure color and `line`
// the incised detail color.

function shieldDevice(suit: Suit, line: string): string {
  switch (suit) {
    case 'S': // spiral
      return `<path d="M36 92 m0 -1 a2 2 0 1 1 2 2 a4 4 0 1 1 -5 -4 a7 7 0 1 1 -2 9" fill="none" stroke="${line}" stroke-width="1.4"/>`;
    case 'C': // crescent
      return `<path d="M33 84 a8 8 0 1 0 8 13 a6.5 6.5 0 1 1 -8 -13 Z" fill="${line}"/>`;
    case 'H': // eight-point star
      return `<path d="M36 82 L38 89 L45 87 L40 92 L45 97 L38 95 L36 102 L34 95 L27 97 L32 92 L27 87 L34 89 Z" fill="${line}"/>`;
    case 'D': // lightning bolt
      return `<path d="M39 82 L31 93 L36 93 L32 102 L42 89 L37 89 Z" fill="${line}"/>`;
  }
}

function jackFigure(suit: Suit, fig: string, line: string): string {
  const weapon =
    suit === 'H'
      ? `<path d="M90 30 L84 82" stroke="${fig}" stroke-width="3"/><path d="M80 78 L92 80" stroke="${fig}" stroke-width="3"/>` // sword
      : suit === 'C'
        ? `<path d="M90 8 C98 40 98 70 90 100" fill="none" stroke="${fig}" stroke-width="2.2"/><path d="M90 8 L90 100" stroke="${fig}" stroke-width=".8"/>` // bow
        : `<path d="M88 4 L88 100" stroke="${fig}" stroke-width="2.4"/><path d="M84 12 L88 2 L92 12 Z" fill="${fig}"/>`; // spear
  const crest =
    suit === 'D'
      ? `<path d="M30 30 C30 14 50 2 70 6 C74 12 66 16 58 20 C46 20 36 24 30 30 Z" fill="${fig}"/><path d="M34 26 C44 14 58 8 68 8" stroke="${line}" stroke-width="1" fill="none" stroke-dasharray="1.5 2"/>`
      : `<path d="M26 30 C26 12 52 4 82 12 C70 13 58 15 52 21 C42 21 32 25 26 30 Z" fill="${fig}"/><path d="M28 27 C40 20 60 14 80 13" stroke="${line}" stroke-width="1" fill="none" stroke-dasharray="2 2"/>`;
  return `
  <path d="M14 100 C18 86 30 80 46 80 C62 80 76 86 84 100 Z" fill="${fig}"/>
  ${crest}
  <path d="M30 82 L30 58 C26 40 34 22 52 20 C68 19 77 30 77 44 L77 56 L71 58 L71 70 C71 76 66 80 61 82 L58 68 L55 82 Z" fill="${fig}"/>
  <path d="M60 41 L76 41 L76 47 L63 48 Z" fill="${line}"/>
  <path d="M60 52 C58 60 58 68 60 74" stroke="${line}" stroke-width="1.6" fill="none"/>
  <path d="M34 44 C38 36 46 30 56 28" stroke="${line}" stroke-width="1.4" fill="none"/>
  <circle cx="36" cy="92" r="13" fill="${fig}" stroke="${line}" stroke-width="1.6"/>
  ${shieldDevice(suit, line)}
  ${weapon}`;
}

function queenFigure(suit: Suit, fig: string, line: string): string {
  const held: Record<Suit, string> = {
    // hand mirror
    S: `<circle cx="84" cy="56" r="7" fill="none" stroke="${fig}" stroke-width="2.4"/><path d="M84 63 L82 80" stroke="${fig}" stroke-width="2.4"/>`,
    // olive sprig
    C: `<path d="M78 84 C82 70 86 58 92 46" stroke="${fig}" stroke-width="1.6" fill="none"/>${[[84, 70, -30], [88, 60, 20], [86, 52, -40], [91, 50, 30], [80, 76, 30]]
      .map(([x, y, r]) => `<ellipse cx="${x}" cy="${y}" rx="5" ry="2" transform="rotate(${r} ${x} ${y})" fill="${fig}"/>`)
      .join('')}`,
    // lotus flower
    H: `<path d="M84 86 L84 62" stroke="${fig}" stroke-width="1.8"/><path d="M84 62 C78 58 78 50 80 46 C82 52 84 54 84 54 C84 54 86 52 88 46 C90 50 90 58 84 62 Z" fill="${fig}"/><path d="M84 54 C83 48 84 44 84 42 C85 44 86 48 84 54" fill="${fig}"/>`,
    // small amphora
    D: `<path d="M84 52 C80 52 80 56 82 58 C78 61 77 68 79 74 C80 78 82 80 83 82 L86 82 C87 80 89 78 90 74 C92 68 91 61 87 58 C89 56 89 52 85 52 Z" fill="${fig}"/><path d="M80 66 H90" stroke="${line}" stroke-width="1"/>`,
  };
  return `
  <path d="M10 100 C14 84 28 76 46 76 C62 76 74 84 82 100 Z" fill="${fig}"/>
  <path d="M40 80 L42 66 C34 62 30 54 31 44 C32 30 44 21 57 22 C67 23 72 31 72 39 L76 48 L72 50 L73 55 L70 56 L71 61 C69 64 64 64 60 64 L58 72 L60 80 Z" fill="${fig}"/>
  <circle cx="31" cy="34" r="11" fill="${fig}"/>
  <path d="M34 26 C42 17 56 15 66 21" stroke="${line}" stroke-width="2" fill="none"/>
  <path d="M40 21 L42 15 L45 20 M50 18 L52 11 L55 18 M60 18 L63 12 L64 19" stroke="${line}" stroke-width="1.4" fill="none"/>
  <path d="M61 39 C63 37 66 37 68 39 C66 40 63 40 61 39 Z" fill="${line}"/>
  <path d="M36 40 C38 48 40 54 44 58" stroke="${line}" stroke-width="1.2" fill="none"/>
  <path d="M20 86 C30 82 40 84 48 90 M28 94 C38 90 50 92 58 98" stroke="${line}" stroke-width="1.2" fill="none"/>
  <circle cx="58" cy="70" r="2" fill="${line}"/><circle cx="64" cy="71" r="2" fill="${line}"/><circle cx="52" cy="71" r="2" fill="${line}"/>
  ${held[suit]}`;
}

function kingFigure(suit: Suit, fig: string, line: string): string {
  const finial: Record<Suit, string> = {
    S: `<path d="M80 32 C80 22 92 22 92 32 C92 26 80 26 80 32 Z" fill="${fig}"/>`, // lotus
    C: `<path d="M86 30 L80 18 L85 19 L82 8 L91 22 L86 21 L89 30 Z" fill="${fig}"/>`, // thunderbolt (Zeus)
    H: `<path d="M78 18 C78 30 94 30 94 18 M80 18 L80 30 M92 18 L92 30 M78 18 H94 M83 20 V30 M86 20 V30 M89 20 V30" stroke="${fig}" stroke-width="1.6" fill="none"/>`, // lyre
    D: `<path d="M80 14 V26 C80 30 92 30 92 26 V14 M86 10 V30 M78 16 L80 12 L82 16 M84 12 L86 8 L88 12 M90 16 L92 12 L94 16" stroke="${fig}" stroke-width="2" fill="none"/>`, // trident (Poseidon)
  };
  return `
  <path d="M10 100 C14 84 28 76 46 76 C62 76 74 84 84 100 Z" fill="${fig}"/>
  <path d="M38 80 L40 66 C32 62 28 54 29 44 C30 30 42 22 55 22 C65 23 71 31 71 39 L75 48 L71 50 L72 55 L69 56 L70 60 C68 62 66 62 64 62 Z" fill="${fig}"/>
  <path d="M46 58 C54 62 64 62 70 60 C72 70 66 82 56 88 C48 84 44 72 46 58 Z" fill="${fig}"/>
  ${
    suit === 'C' || suit === 'S'
      ? `<path d="M30 26 L34 12 L42 22 L48 8 L54 21 L61 9 L64 24 Z" fill="${fig}"/>`
      : `${[[32, 24, -50], [38, 18, -30], [46, 15, -10], [54, 15, 10], [62, 19, 35]]
          .map(([x, y, r]) => `<ellipse cx="${x}" cy="${y}" rx="6" ry="2.6" transform="rotate(${r} ${x} ${y})" fill="${fig}"/>`)
          .join('')}` // laurel wreath
  }
  <path d="M33 24 L63 22" stroke="${line}" stroke-width="1.6"/>
  <path d="M60 38 C62 36 65 36 67 38 C65 39 62 39 60 38 Z" fill="${line}"/>
  <path d="M52 66 C54 72 54 78 56 84 M58 64 C60 70 60 76 60 82 M64 63 C64 68 64 72 63 76" stroke="${line}" stroke-width="1" fill="none"/>
  <path d="M34 34 C32 42 34 50 38 56" stroke="${line}" stroke-width="1.2" fill="none"/>
  <path d="M86 30 L86 100" stroke="${fig}" stroke-width="2.6"/>
  ${finial[suit]}
  <path d="M18 88 C30 84 40 86 50 92" stroke="${line}" stroke-width="1.2" fill="none"/>`;
}

// ---------------------------------------------------------------- aces

function aceBody(suit: Suit): string {
  const t = THEME[suit];
  let petals = '';
  const n = 16;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const x = 50 + Math.cos(a) * 31;
    const y = 72.5 + Math.sin(a) * 31;
    petals += `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="4.2" ry="2" transform="rotate(${((a * 180) / Math.PI).toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)})" fill="${t.accent}" opacity=".75"/>`;
  }
  return `
    <circle cx="50" cy="72.5" r="26" fill="${t.accent}" opacity=".08"/>
    <circle cx="50" cy="72.5" r="26" fill="none" stroke="${t.accent}" stroke-width="1.2" opacity=".6"/>
    ${petals}
    ${pip(suit, 50, 72.5, 34, false, t.pip)}`;
}

// ---------------------------------------------------------------- cards

export function cardSvg(c: Card, showPoints = true): string {
  const t = THEME[c.suit];
  const label = rankLabel(c.rank);
  const corner = (flip: boolean) => {
    const g = `<text x="11" y="21" font-size="19" font-weight="700" text-anchor="middle" fill="${t.pip}" font-family="'Cinzel', 'Times New Roman', serif">${label}</text>${pip(c.suit, 11, 31, 11, false, t.pip)}`;
    return flip ? `<g transform="rotate(180 50 72.5)">${g}</g>` : g;
  };

  let body = '';
  if (c.rank === 1) {
    body = aceBody(c.suit);
  } else if (c.rank <= 10) {
    body =
      `<g opacity=".55">${band(t.pattern, 26, 6, 48, 6, t.accent)}${band(t.pattern, 26, 133, 48, 6, t.accent)}</g>` +
      PIPS[c.rank].map(([x, y]) => pip(c.suit, x, y, 19, y > 75, t.pip)).join('');
  } else {
    const figure = c.rank === JACK ? jackFigure(c.suit, t.fig, t.line) : c.rank === QUEEN ? queenFigure(c.suit, t.fig, t.line) : kingFigure(c.suit, t.fig, t.line);
    body = `
      <rect x="20" y="15" width="60" height="115" rx="5" fill="${t.ground}"/>
      <rect x="22" y="17" width="56" height="111" rx="4" fill="none" stroke="${t.band}" stroke-width=".7" opacity=".7"/>
      ${band(t.pattern, 24, 20, 52, 7, t.band)}
      ${band(t.pattern, 24, 118, 52, 7, t.band)}
      <g transform="translate(21 30) scale(.58 .86)">${figure}</g>`;
  }

  const pts = cardPoints(c);
  const badge =
    showPoints && pts
      ? `<g class="pts"><circle cx="88" cy="13" r="8.5" fill="#d9b44a" stroke="#8a6a1c" stroke-width="1"/><text x="88" y="17.2" font-size="11" text-anchor="middle" font-weight="700" fill="#3a2a08" font-family="'Cinzel', serif">${pts}</text></g>`
      : '';

  return `<svg viewBox="0 0 100 145" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${cardName(c)}">
    <rect x="1" y="1" width="98" height="143" rx="7" fill="${IVORY}" stroke="#b49a6c" stroke-width="1.2"/>
    <rect x="4" y="4" width="92" height="137" rx="5" fill="none" stroke="${t.accent}" stroke-width=".7" opacity=".35"/>
    ${body}${corner(false)}${corner(true)}${badge}
  </svg>`;
}

// ---------------------------------------------------------------- backs

export type BackStyle = 'amphora' | 'waves' | 'olive' | 'rosette';
export const BACKS: { id: BackStyle; name: string }[] = [
  { id: 'amphora', name: 'Amphora' },
  { id: 'waves', name: 'Aegean' },
  { id: 'olive', name: 'Olive' },
  { id: 'rosette', name: 'Rosette' },
];

export function backSvg(style: BackStyle = 'amphora'): string {
  const frame = (bg: string, rim: string) =>
    `<rect x="1" y="1" width="98" height="143" rx="7" fill="${bg}" stroke="#4a3322" stroke-width="1.2"/><rect x="6" y="6" width="88" height="133" rx="4" fill="none" stroke="${rim}" stroke-width="1.4"/>`;
  let inner = '';
  switch (style) {
    case 'amphora': {
      const amphora = `M50 30 C44 30 42 34 44 38 C36 42 30 54 30 70 C30 90 40 104 46 110 L44 116 L56 116 L54 110 C60 104 70 90 70 70 C70 54 64 42 56 38 C58 34 56 30 50 30 Z`;
      inner = `${frame(INK, CLAY)}
        ${band('meander', 10, 10, 80, 8, CLAY)}${band('meander', 10, 127, 80, 8, CLAY)}
        <path d="${amphora}" fill="${CLAY}"/>
        <path d="M44 40 C36 38 32 44 36 52 M56 40 C64 38 68 44 64 52" stroke="${CLAY}" stroke-width="3" fill="none"/>
        <path d="M32 64 H68 M31 80 H69" stroke="${INK}" stroke-width="1.6"/>
        ${band('meander', 33, 67, 34, 9, INK)}
        <path d="M40 90 C44 96 56 96 60 90" stroke="${INK}" stroke-width="1.4" fill="none"/>`;
      break;
    }
    case 'waves': {
      let rows = '';
      for (let y = 18; y < 128; y += 11) rows += band('wave', 10, y, 80, 7, y % 22 === 18 ? '#e9f1f8' : '#7fb0dd');
      inner = `${frame(AEGEAN, '#e9f1f8')}${rows}
        <circle cx="50" cy="72.5" r="17" fill="${AEGEAN}" stroke="${GOLD}" stroke-width="2"/>
        <circle cx="50" cy="72.5" r="9" fill="${GOLD}"/>
        ${Array.from({ length: 12 }, (_, i) => {
          const a = (i / 12) * Math.PI * 2;
          return `<path d="M${50 + Math.cos(a) * 11} ${72.5 + Math.sin(a) * 11} L${50 + Math.cos(a) * 15} ${72.5 + Math.sin(a) * 15}" stroke="${GOLD}" stroke-width="2" stroke-linecap="round"/>`;
        }).join('')}`;
      break;
    }
    case 'olive': {
      const leaves = (side: 1 | -1) =>
        Array.from({ length: 9 }, (_, i) => {
          const a = Math.PI * (0.62 + i * 0.1) * side + (side < 0 ? Math.PI : 0);
          const x = 50 + Math.cos(a) * 26 * side;
          const y = 74 - Math.sin(a) * 30;
          return `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="6" ry="2.4" transform="rotate(${(side * (i * 14 - 40)).toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)})" fill="${GOLD}"/>`;
        }).join('');
      inner = `${frame('#3f4a24', GOLD)}
        ${band('dots', 10, 10, 80, 7, GOLD)}${band('dots', 10, 128, 80, 7, GOLD)}
        <path d="M30 100 C18 80 22 56 40 44 M70 100 C82 80 78 56 60 44" stroke="${GOLD}" stroke-width="1.6" fill="none"/>
        ${leaves(1)}${leaves(-1)}
        <text x="50" y="80" text-anchor="middle" font-family="'Cinzel', serif" font-weight="800" font-size="20" fill="${GOLD}">Π</text>`;
      break;
    }
    case 'rosette': {
      let checks = '';
      for (let y = 10; y < 135; y += 8) for (let x = 10; x < 90; x += 8) if (((x + y) / 8) % 2 === 0) checks += `<rect x="${x}" y="${y}" width="8" height="8" fill="#5e1620"/>`;
      let petals = '';
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * 360;
        petals += `<ellipse cx="50" cy="58" rx="4.5" ry="14" transform="rotate(${a} 50 72.5)" fill="${GOLD}" opacity=".9"/>`;
      }
      inner = `${frame('#7a1f2b', GOLD)}${checks}
        <circle cx="50" cy="72.5" r="30" fill="#7a1f2b" stroke="${GOLD}" stroke-width="1.6"/>
        ${petals}<circle cx="50" cy="72.5" r="6" fill="#7a1f2b" stroke="${GOLD}" stroke-width="1.6"/>`;
      break;
    }
  }
  return `<svg viewBox="0 0 100 145" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${inner}</svg>`;
}

/** Olive sprig, used as decoration. */
export function oliveSvg(): string {
  const leaves = [
    [20, 40, -30], [30, 30, 30], [40, 42, -30], [50, 32, 30], [60, 44, -30], [70, 34, 30], [80, 46, -25],
  ]
    .map(([x, y, r]) => `<ellipse cx="${x}" cy="${y}" rx="8" ry="3.2" transform="rotate(${r} ${x} ${y})" fill="#6f7f45"/>`)
    .join('');
  return `<svg viewBox="0 0 100 60" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M10 44 C30 38 60 38 92 44" stroke="#5a4a2a" stroke-width="1.6" fill="none"/>${leaves}
    <ellipse cx="44" cy="50" rx="4" ry="3" fill="#3c3a2a"/><ellipse cx="68" cy="52" rx="4" ry="3" fill="#3c3a2a"/>
  </svg>`;
}

/** Ionic column, used as faint background decoration. */
export function columnSvg(): string {
  const flutes = Array.from({ length: 7 }, (_, i) => `<path d="M${22 + i * 8} 60 V560" stroke="#d9b44a" stroke-width="1.2" opacity=".55"/>`).join('');
  return `<svg viewBox="0 0 100 620" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMax meet">
    <g fill="none" stroke="#d9b44a" stroke-width="2">
      <path d="M4 40 H96 M8 52 H92"/>
      <path d="M14 46 c-14 0 -14 -22 0 -22 c10 0 10 14 0 14 c-5 0 -5 -6 0 -6"/>
      <path d="M86 46 c14 0 14 -22 0 -22 c-10 0 -10 14 0 14 c5 0 5 -6 0 -6"/>
      <path d="M14 24 H86"/>
      <path d="M2 14 H98 V22 H2 Z"/>
      <path d="M18 56 H82 V564 H18 Z"/>
      <path d="M10 564 H90 V576 H10 Z M4 576 H96 V590 H4 Z M0 590 H100 V604 H0 Z"/>
    </g>
    ${flutes}
  </svg>`;
}

/** A sheet of every card, for checking the art. */
export function allCardsSheet(): string {
  const suits: Suit[] = ['S', 'C', 'H', 'D'];
  let id = 0;
  return suits
    .map((suit) => `<div class="sheet-row">${Array.from({ length: 13 }, (_, i) => cardSvg({ id: id++, rank: i + 1, suit }, false)).join('')}</div>`)
    .join('');
}
