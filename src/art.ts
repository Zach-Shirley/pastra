// Card art as inline SVG. Black suits are black-figure pottery (black on
// terracotta), red suits are red-figure (terracotta on black).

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
const CLAY_LIGHT = '#e08a5c';
const IVORY = '#f6ecd6';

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

/** Greek key band as an SVG path across width w at y, height h. */
function meander(x0: number, y: number, w: number, h: number, color: string): string {
  const unit = h;
  let d = '';
  for (let x = x0; x + unit <= x0 + w + 0.01; x += unit) {
    const u = unit / 5;
    d += `M${x} ${y + h} V${y} H${x + 4 * u} V${y + 3 * u} H${x + 2 * u} V${y + 2 * u} H${x + 3 * u} V${y + u} H${x + u} V${y + 4 * u} H${x + 5 * u} `;
  }
  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${h / 10}" stroke-linecap="square"/>`;
}

// Figures for face cards, drawn on a 100 × 100 box facing right. `fig` is the
// figure color and `line` the incised detail color.
function jackFigure(fig: string, line: string): string {
  return `
  <path d="M14 100 C18 86 30 80 46 80 C62 80 76 86 84 100 Z" fill="${fig}"/>
  <path d="M26 30 C26 12 52 4 82 12 C70 13 58 15 52 21 C42 21 32 25 26 30 Z" fill="${fig}"/>
  <path d="M30 82 L30 58 C26 40 34 22 52 20 C68 19 77 30 77 44 L77 56 L71 58 L71 70 C71 76 66 80 61 82 L58 68 L55 82 Z" fill="${fig}"/>
  <path d="M60 41 L76 41 L76 47 L63 48 Z" fill="${line}"/>
  <path d="M60 52 C58 60 58 68 60 74" stroke="${line}" stroke-width="1.6" fill="none"/>
  <path d="M34 44 C38 36 46 30 56 28" stroke="${line}" stroke-width="1.4" fill="none"/>
  <path d="M28 27 C40 20 60 14 80 13" stroke="${line}" stroke-width="1" fill="none" stroke-dasharray="2 2"/>
  <circle cx="36" cy="92" r="13" fill="none" stroke="${line}" stroke-width="1.6"/>
  <circle cx="36" cy="92" r="3" fill="${line}"/>
  <path d="M88 4 L88 100" stroke="${fig}" stroke-width="2.4"/>
  <path d="M84 12 L88 2 L92 12 Z" fill="${fig}"/>`;
}

function queenFigure(fig: string, line: string): string {
  return `
  <path d="M10 100 C14 84 28 76 46 76 C62 76 74 84 82 100 Z" fill="${fig}"/>
  <path d="M40 80 L42 66 C34 62 30 54 31 44 C32 30 44 21 57 22 C67 23 72 31 72 39 L76 48 L72 50 L73 55 L70 56 L71 61 C69 64 64 64 60 64 L58 72 L60 80 Z" fill="${fig}"/>
  <circle cx="31" cy="34" r="11" fill="${fig}"/>
  <path d="M34 26 C42 17 56 15 66 21" stroke="${line}" stroke-width="2" fill="none"/>
  <path d="M40 21 L42 15 L45 20 M50 18 L52 11 L55 18 M60 18 L63 12 L64 19" stroke="${line}" stroke-width="1.4" fill="none"/>
  <path d="M61 39 C63 37 66 37 68 39 C66 40 63 40 61 39 Z" fill="${line}"/>
  <path d="M36 40 C38 48 40 54 44 58" stroke="${line}" stroke-width="1.2" fill="none"/>
  <path d="M20 86 C30 82 40 84 48 90 M28 94 C38 90 50 92 58 98" stroke="${line}" stroke-width="1.2" fill="none"/>
  <circle cx="58" cy="70" r="2" fill="${line}"/><circle cx="64" cy="71" r="2" fill="${line}"/><circle cx="52" cy="71" r="2" fill="${line}"/>`;
}

function kingFigure(fig: string, line: string): string {
  return `
  <path d="M10 100 C14 84 28 76 46 76 C62 76 74 84 84 100 Z" fill="${fig}"/>
  <path d="M38 80 L40 66 C32 62 28 54 29 44 C30 30 42 22 55 22 C65 23 71 31 71 39 L75 48 L71 50 L72 55 L69 56 L70 60 C68 62 66 62 64 62 Z" fill="${fig}"/>
  <path d="M46 58 C54 62 64 62 70 60 C72 70 66 82 56 88 C48 84 44 72 46 58 Z" fill="${fig}"/>
  <path d="M30 26 L34 12 L42 22 L48 8 L54 21 L61 9 L64 24 Z" fill="${fig}"/>
  <path d="M33 24 L63 22" stroke="${line}" stroke-width="1.6"/>
  <path d="M60 38 C62 36 65 36 67 38 C65 39 62 39 60 38 Z" fill="${line}"/>
  <path d="M52 66 C54 72 54 78 56 84 M58 64 C60 70 60 76 60 82 M64 63 C64 68 64 72 63 76" stroke="${line}" stroke-width="1" fill="none"/>
  <path d="M34 34 C32 42 34 50 38 56" stroke="${line}" stroke-width="1.2" fill="none"/>
  <path d="M86 30 L86 100" stroke="${fig}" stroke-width="2.6"/>
  <path d="M80 32 C80 22 92 22 92 32 C92 26 80 26 80 32 Z" fill="${fig}"/>
  <path d="M18 88 C30 84 40 86 50 92" stroke="${line}" stroke-width="1.2" fill="none"/>`;
}

export function cardSvg(c: Card, showPoints = true): string {
  const red = isRed(c.suit);
  const color = red ? '#b2321e' : INK;
  const label = rankLabel(c.rank);
  const corner = (flip: boolean) => {
    const g = `<text x="11" y="21" font-size="19" font-weight="700" text-anchor="middle" fill="${color}" font-family="'Cinzel', 'Times New Roman', serif">${label}</text>${pip(c.suit, 11, 31, 11, false, color)}`;
    return flip ? `<g transform="rotate(180 50 72.5)">${g}</g>` : g;
  };

  let body = '';
  if (c.rank === 1) {
    body = `<circle cx="50" cy="72.5" r="27" fill="none" stroke="${color}" stroke-width="1" opacity=".35"/>${pip(c.suit, 50, 72.5, 40, false, color)}`;
  } else if (c.rank <= 10) {
    body = PIPS[c.rank].map(([x, y]) => pip(c.suit, x, y, 19, y > 75, color)).join('');
  } else {
    // Face card: black-figure (black suits) or red-figure (red suits) panel.
    const ground = red ? INK : CLAY;
    const fig = red ? CLAY_LIGHT : INK;
    const line = red ? INK : CLAY;
    const figure = c.rank === JACK ? jackFigure(fig, line) : c.rank === QUEEN ? queenFigure(fig, line) : kingFigure(fig, line);
    const band = red ? CLAY_LIGHT : INK;
    body = `
      <rect x="20" y="16" width="60" height="113" rx="5" fill="${ground}"/>
      ${meander(22, 19, 56, 7, band)}
      ${meander(22, 119, 56, 7, band)}
      <g transform="translate(21 30) scale(.58 .86)">${figure}</g>
      ${pip(c.suit, 50, 112, 9, false, red ? CLAY_LIGHT : IVORY)}`;
  }

  const pts = cardPoints(c);
  const badge =
    showPoints && pts
      ? `<g class="pts"><circle cx="88" cy="13" r="8.5" fill="#d9b44a" stroke="#8a6a1c" stroke-width="1"/><text x="88" y="17.2" font-size="11" text-anchor="middle" font-weight="700" fill="#3a2a08" font-family="'Cinzel', serif">${pts}</text></g>`
      : '';

  return `<svg viewBox="0 0 100 145" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${cardName(c)}">
    <rect x="1" y="1" width="98" height="143" rx="7" fill="${IVORY}" stroke="#b49a6c" stroke-width="1.2"/>
    <rect x="4" y="4" width="92" height="137" rx="5" fill="none" stroke="#d8c49a" stroke-width=".8"/>
    ${body}${corner(false)}${corner(true)}${badge}
  </svg>`;
}

export function backSvg(): string {
  const amphora = `M50 30 C44 30 42 34 44 38 C36 42 30 54 30 70 C30 90 40 104 46 110 L44 116 L56 116 L54 110 C60 104 70 90 70 70 C70 54 64 42 56 38 C58 34 56 30 50 30 Z`;
  return `<svg viewBox="0 0 100 145" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <rect x="1" y="1" width="98" height="143" rx="7" fill="${INK}" stroke="#5a3b26" stroke-width="1.2"/>
    <rect x="6" y="6" width="88" height="133" rx="4" fill="none" stroke="${CLAY}" stroke-width="1.4"/>
    ${meander(10, 10, 80, 8, CLAY)}
    ${meander(10, 127, 80, 8, CLAY)}
    <path d="${amphora}" fill="${CLAY}"/>
    <path d="M44 40 C36 38 32 44 36 52 M56 40 C64 38 68 44 64 52" stroke="${CLAY}" stroke-width="3" fill="none"/>
    <path d="M32 64 H68 M31 80 H69" stroke="${INK}" stroke-width="1.6"/>
    ${meander(33, 67, 34, 9, INK)}
    <path d="M40 90 C44 96 56 96 60 90" stroke="${INK}" stroke-width="1.4" fill="none"/>
  </svg>`;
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
