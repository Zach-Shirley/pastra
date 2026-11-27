import './style.css';
import {
  type Card,
  type HandState,
  type Move,
  type Rules,
  type SideScore,
  DEFAULT_RULES,
  JACK,
  QUEEN,
  KING,
  bestCapture,
  canLay,
  captureOptions,
  gameWinner,
  isValidCapture,
  livePoints,
  newHand,
  playCard,
  scoreHand,
  sideOf,
} from './engine';
import { chooseMove, DIFFICULTIES, type Difficulty } from './bot';
import { BACKS, backSvg, cardSvg, columnSvg, oliveSvg, shortName, cardName, allCardsSheet, type BackStyle } from './art';
import { isMuted, setMuted, sfx } from './audio';

// ---------- settings & persistence ----------

type TableTheme = 'aegean' | 'olive' | 'wine' | 'marble';
const TABLES: { id: TableTheme; name: string }[] = [
  { id: 'aegean', name: 'Aegean' },
  { id: 'olive', name: 'Olive grove' },
  { id: 'wine', name: 'Wine dark' },
  { id: 'marble', name: 'Marble' },
];

interface Settings {
  players: 2 | 4;
  target: number;
  forcedCapture: boolean;
  difficulty: Difficulty;
  showLive: boolean;
  showPoints: boolean;
  sortHand: boolean;
  fast: boolean;
  muted: boolean;
  back: BackStyle;
  table: TableTheme;
}

const DEFAULT_SETTINGS: Settings = {
  players: 2,
  target: 100,
  forcedCapture: true,
  difficulty: 'medium',
  showLive: true,
  showPoints: true,
  sortHand: true,
  fast: false,
  muted: false,
  back: 'amphora',
  table: 'aegean',
};

type Stats = Record<Difficulty, { played: number; won: number }>;
const EMPTY_STATS: Stats = {
  easy: { played: 0, won: 0 },
  medium: { played: 0, won: 0 },
  hard: { played: 0, won: 0 },
  expert: { played: 0, won: 0 },
};

function load<T extends object>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return structuredClone(fallback);
    const v = JSON.parse(raw);
    if (!v || typeof v !== 'object') return structuredClone(fallback);
    // Keep only known keys so old saves can't smuggle in retired options.
    const out = structuredClone(fallback) as Record<string, unknown>;
    for (const k of Object.keys(fallback)) if (k in v && typeof v[k] === typeof (fallback as Record<string, unknown>)[k]) out[k] = v[k];
    return out as T;
  } catch {
    return structuredClone(fallback);
  }
}
function save(key: string, v: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* storage unavailable */
  }
}

let settings: Settings = load('pastra.settings.v2', DEFAULT_SETTINGS);
if (!DIFFICULTIES.includes(settings.difficulty)) settings.difficulty = 'medium';
const stats: Stats = load('pastra.stats.v2', EMPTY_STATS);
setMuted(settings.muted);

const rulesFrom = (s: Settings): Rules => ({ ...DEFAULT_RULES, sums: true, jackPastra20: true, forcedCapture: s.forcedCapture, target: s.target });

// ---------- bot runner (worker for the slow levels) ----------

let worker: Worker | null = null;
let reqId = 0;
const pending = new Map<number, (m: Move) => void>();
try {
  worker = new Worker(new URL('./botWorker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<{ id: number; move: Move }>) => {
    pending.get(e.data.id)?.(e.data.move);
    pending.delete(e.data.id);
  };
  worker.onerror = () => {
    worker = null;
  };
} catch {
  worker = null;
}

function askBot(state: HandState, player: number, difficulty: Difficulty): Promise<Move> {
  if (!worker || difficulty === 'easy' || difficulty === 'medium') return Promise.resolve(chooseMove(state, player, Math.random, difficulty));
  const w = worker;
  return new Promise((resolve) => {
    const id = ++reqId;
    const fallback = setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id);
        resolve(chooseMove(state, player, Math.random, 'medium'));
      }
    }, 6000);
    pending.set(id, (m) => {
      clearTimeout(fallback);
      resolve(m);
    });
    w.postMessage({ id, state, player, difficulty });
  });
}

// ---------- game state ----------

type Seat = 'bottom' | 'left' | 'top' | 'right';

interface Game {
  players: 2 | 4;
  rules: Rules;
  difficulty: Difficulty;
  totals: [number, number];
  dealer: number;
  handNo: number;
  hand: HandState;
  history: [SideScore, SideScore][];
}

const NAMES_2 = ['You', 'Nikos'];
const NAMES_4 = ['You', 'Nikos', 'Eleni', 'Yiannis'];

let game: Game | null = null;
let gen = 0; // bumps on every new game so stale async steps stop
let busy = false;
let selectedCard: number | null = null;
let selection = new Set<number>();
let lastLog = '';
let lastLaid: number | null = null;
let banner: { text: string; sub?: string; big?: boolean } | null = null;
let anim: { player: number; card: Card; captured: Set<number>; phase: 'arrive' | 'fly' } | null = null;
const undealt = new Set<string>();
let deckShown: number | null = null;

const names = () => (game?.players === 4 ? NAMES_4 : NAMES_2);
const sideName = (side: number) => (game?.players === 4 ? (side === 0 ? 'Us' : 'Them') : names()[side]);

function seatOf(player: number): Seat {
  if (!game) return 'bottom';
  if (game.players === 2) return player === 0 ? 'bottom' : 'top';
  return (['bottom', 'left', 'top', 'right'] as Seat[])[player];
}

const speed = () => (settings.fast ? 0.45 : 1);
const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms * speed()));

// ---------- DOM skeleton ----------

const app = document.getElementById('app')!;
app.innerHTML = `
  <div class="column col-left" aria-hidden="true">${columnSvg()}</div>
  <div class="column col-right" aria-hidden="true">${columnSvg()}</div>
  <header class="top">
    <div class="brand"><span class="greek">ΠΑΣΤΡΑ</span><span class="latin">Pastra</span></div>
    <div class="scores" id="scores"></div>
    <nav class="nav">
      <button class="icon-btn" id="btn-rules" type="button" title="How to play" aria-label="How to play">?</button>
      <button class="icon-btn" id="btn-mute" type="button" title="Sound" aria-label="Toggle sound"></button>
      <button class="icon-btn" id="btn-menu" type="button" title="Menu" aria-label="Menu">☰</button>
    </nav>
  </header>
  <main class="board" id="board"></main>
  <footer class="controls" id="controls"></footer>
  <div class="fx" id="fx" aria-hidden="true"></div>
  <div class="overlay" id="overlay" hidden></div>
`;

const $ = (id: string) => document.getElementById(id)!;
const boardEl = $('board');
const controlsEl = $('controls');
const scoresEl = $('scores');
const overlayEl = $('overlay');
const fxEl = $('fx');

function applyTheme(): void {
  document.body.dataset.table = settings.table;
}
applyTheme();

$('btn-rules').addEventListener('click', () => showRules());
$('btn-menu').addEventListener('click', () => showMenu());
$('btn-mute').addEventListener('click', () => {
  settings.muted = !settings.muted;
  setMuted(settings.muted);
  save('pastra.settings.v2', settings);
  renderMute();
});
function renderMute() {
  $('btn-mute').textContent = isMuted() ? '🔇' : '🔊';
  $('btn-mute').setAttribute('aria-pressed', String(isMuted()));
}
renderMute();

// ---------- rendering ----------

function cardButton(c: Card, cls = '', attrs = ''): string {
  const key = `c${c.id}`;
  return `<button type="button" class="card ${cls} ${undealt.has(key) ? 'undealt' : ''}" data-id="${c.id}" data-key="${key}" ${attrs} aria-label="${cardName(c)}">${cardSvg(c, settings.showPoints)}</button>`;
}
function backCard(cls = '', key = ''): string {
  return `<div class="card back ${cls} ${key && undealt.has(key) ? 'undealt' : ''}" ${key ? `data-key="${key}"` : ''}>${backSvg(settings.back)}</div>`;
}

function chips(side: number): string {
  const lp = livePoints(game!.hand, side);
  const parts: string[] = [];
  if (lp.ten) parts.push('<span class="chip red">10♦</span>');
  if (lp.two) parts.push('<span class="chip">2♣</span>');
  if (lp.aces) parts.push(`<span class="chip">A×${lp.aces}</span>`);
  if (lp.jacks) parts.push(`<span class="chip">J×${lp.jacks}</span>`);
  if (lp.pastras) parts.push(`<span class="chip gold">Pastra×${lp.pastras}</span>`);
  return parts.join('');
}

function pile(side: number): string {
  const h = game!.hand;
  const p = h.piles[side];
  const n = p.cards.length;
  const stack = n
    ? `<div class="pile-stack">${backCard('pile-card')}${n > 6 ? backCard('pile-card second') : ''}${n > 16 ? backCard('pile-card third') : ''}</div>`
    : '<div class="pile-empty"></div>';
  if (settings.showLive || h.over) {
    const lp = livePoints(h, side);
    return `<div class="pile pile-${side}">${stack}<div class="pile-info">
      <b>${sideName(side)}</b><span class="live"><em>${lp.points}</em> pts · ${n} cards</span>
      <div class="chips">${chips(side)}</div></div></div>`;
  }
  const laurels = Array.from({ length: p.pastras }, () => '<i class="laurel" title="Pastra"></i>').join('');
  return `<div class="pile pile-${side}">${stack}<div class="pile-info"><b>${sideName(side)}</b><small>${n ? 'pile' : 'no cards yet'}</small><div class="laurels">${laurels}</div></div></div>`;
}

/** Point cards not captured yet (they're in hands, the deck or on the table). */
function stillOut(): string {
  const h = game!.hand;
  const taken = [...h.piles[0].cards, ...h.piles[1].cards];
  const has = (r: number, s?: string) => taken.filter((c) => c.rank === r && (!s || c.suit === s)).length;
  const ten = has(10, 'D') ? '' : '<span class="chip red">10♦</span>';
  const two = has(2, 'C') ? '' : '<span class="chip">2♣</span>';
  const aces = 4 - has(1);
  const jacks = 4 - has(JACK);
  const items = `${ten}${two}${aces ? `<span class="chip">A×${aces}</span>` : ''}${jacks ? `<span class="chip">J×${jacks}</span>` : ''}`;
  return items ? `<div class="still-out"><small>still out</small>${items}</div>` : '<div class="still-out"><small>all point cards taken</small></div>';
}

function render(): void {
  if (!game) return;
  const h = game.hand;
  renderScores();

  const seatHtml = Array.from({ length: game.players }, (_, p) => p)
    .filter((p) => p !== 0)
    .map((p) => {
      const seat = seatOf(p);
      let count = h.hands[p].length;
      if (anim && anim.player === p) count = Math.max(0, count - 1);
      const backs = Array.from({ length: count }, (_, i) => backCard('mini', `p${p}-${i}`)).join('');
      const partner = game!.players === 4 && p === 2;
      const turn = h.turn === p && !h.over && !undealt.size ? 'turn' : '';
      return `<div class="seat seat-${seat} ${turn}">
        <div class="nameplate ${partner ? 'partner' : 'opp'}"><b>${names()[p]}</b><small>${partner ? 'partner' : 'opponent'} · ${game!.difficulty}</small></div>
        <div class="fan fan-${seat}">${backs}</div>
        ${game!.players === 2 ? pile(1) : ''}
      </div>`;
    })
    .join('');

  const tableCards = h.table
    .map((c) => {
      const sel = selection.has(c.id) && selectedCard !== null ? 'selected' : '';
      const taken = anim?.captured.has(c.id) ? `taken ${anim.phase === 'fly' ? `fly-${seatOf(anim.player)}` : ''}` : '';
      const laid = lastLaid === c.id && !anim ? 'last-laid' : '';
      return cardButton(c, `on-table ${sel} ${taken} ${laid}`);
    })
    .join('');
  const incoming = anim
    ? cardButton(anim.card, `on-table incoming from-${seatOf(anim.player)} ${anim.phase === 'fly' && anim.captured.size ? `taken fly-${seatOf(anim.player)}` : ''}`)
    : '';

  const deckCount = deckShown ?? h.deck.length;
  const deck = deckCount
    ? `<div class="deck">${backCard('deck-card')}<small id="deck-count">${deckCount}</small></div>`
    : `<div class="deck empty"><small>last deal</small></div>`;

  let mine = h.hands[0].filter((c) => !(anim && anim.player === 0 && anim.card.id === c.id));
  if (settings.sortHand) mine = mine.slice().sort((a, b) => a.rank - b.rank || a.suit.localeCompare(b.suit));
  const myTurn = h.turn === 0 && !busy && !h.over && !undealt.size;
  const myHand = mine
    .map((c, i) => {
      const sel = selectedCard === c.id ? 'selected' : '';
      const canTake = myTurn && captureOptions(c, h.table, h.rules).length ? 'can-take' : '';
      return cardButton(c, `in-hand ${sel} ${myTurn ? 'playable' : ''} ${canTake}`, `data-slot="${i + 1}"`);
    })
    .join('');

  boardEl.className = `board players-${game.players}`;
  boardEl.innerHTML = `
    ${seatHtml}
    <section class="table-wrap">
      <div class="table ${anim ? 'animating' : ''}">
        <div class="table-cards" id="table-cards">${tableCards}${incoming}${
          !h.table.length && !anim && !undealt.size ? '<div class="empty-table">the table is clear</div>' : ''
        }</div>
        ${deck}
        ${settings.showLive ? stillOut() : ''}
        ${banner ? `<div class="banner ${banner.big ? 'big' : ''}"><b>${banner.text}</b>${banner.sub ? `<small>${banner.sub}</small>` : ''}</div>` : ''}
      </div>
    </section>
    <div class="seat seat-bottom ${myTurn ? 'turn' : ''}">
      <div class="pile-slot">${game.players === 4 ? pile(1) : ''}</div>
      <div class="hand" id="hand">${myHand}</div>
      <div class="pile-slot">${pile(0)}</div>
    </div>
  `;
  renderControls();
}

function renderScores(): void {
  if (!game) return;
  const t = game.totals;
  scoresEl.innerHTML = `
    <div class="score ${t[0] > t[1] ? 'lead' : ''}"><small>${sideName(0)}</small><b>${t[0]}</b></div>
    <div class="score-mid"><small>to ${game.rules.target}</small><span>hand ${game.handNo}</span></div>
    <div class="score ${t[1] > t[0] ? 'lead' : ''}"><small>${sideName(1)}</small><b>${t[1]}</b></div>`;
}

function selectedCardObj(): Card | null {
  if (!game || selectedCard === null) return null;
  return game.hand.hands[0].find((c) => c.id === selectedCard) ?? null;
}

function describeSel(card: Card): { text: string; valid: boolean } {
  const h = game!.hand;
  const sel = h.table.filter((c) => selection.has(c.id));
  const mustTake = !canLay(card, h.table, h.rules);
  if (!sel.length) {
    const best = bestCapture(card, h.table, h.rules);
    if (!best) return { text: `${shortName(card)} can't capture anything. Lay it down.`, valid: false };
    return {
      text: mustTake ? `${shortName(card)} must capture: tap the table cards to take.` : `${shortName(card)} can capture: tap table cards, or lay it down.`,
      valid: false,
    };
  }
  const valid = isValidCapture(card, h.table, sel, h.rules);
  if (!valid) {
    if (card.rank >= JACK) return { text: `That isn't a legal capture for ${shortName(card)}.`, valid };
    return { text: `Those cards don't split into groups that add up to ${card.rank}.`, valid };
  }
  const clears = sel.length === h.table.length;
  const loneJack = card.rank === JACK && h.table.length === 1 && h.table[0].rank === JACK;
  const pastra = clears && (card.rank !== JACK || loneJack);
  return {
    text: `${shortName(card)} takes ${sel.map(shortName).join(' ')}${pastra ? ` · <b class="gold">PASTRA +${loneJack ? 20 : 10}</b>` : clears ? ' · sweeps the table' : ''}`,
    valid,
  };
}

function renderControls(): void {
  if (!game) return;
  const h = game.hand;
  let hint = '';
  let canTake = false;
  let canLayDown = false;
  let layTitle = '';
  const myTurn = h.turn === 0 && !busy && !h.over && !undealt.size;
  const card = myTurn ? selectedCardObj() : null;
  if (undealt.size) {
    hint = '<span class="muted">Dealing…</span>';
  } else if (h.over) {
    hint = 'Hand over.';
  } else if (!myTurn) {
    hint = lastLog || '';
    if (h.turn !== 0 && !anim) hint += `${hint ? '<br>' : ''}<span class="muted thinking">${names()[h.turn]} is thinking</span>`;
  } else if (!card) {
    hint = lastLog
      ? `${lastLog}<br><span class="muted">Your turn: pick a card (keys 1–${h.hands[0].length}).</span>`
      : 'Your turn: pick a card from your hand.';
  } else {
    const d = describeSel(card);
    hint = d.text;
    canTake = d.valid;
    canLayDown = canLay(card, h.table, h.rules);
    if (!canLayDown) layTitle = card.rank === JACK ? 'A Jack always sweeps the table' : 'This card can capture, so it must';
  }
  controlsEl.innerHTML = `<div class="hint">${hint}</div><div class="buttons">
    <button class="btn primary" id="btn-take" type="button" ${canTake ? '' : 'disabled'}>Take <kbd>↵</kbd></button>
    <button class="btn" id="btn-lay" type="button" ${canLayDown ? '' : 'disabled'} ${layTitle ? `title="${layTitle}"` : ''}>Lay down</button>
  </div>`;
  $('btn-take').addEventListener('click', () => humanPlay(true));
  $('btn-lay').addEventListener('click', () => humanPlay(false));
}

// ---------- input ----------

boardEl.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('button.card') as HTMLButtonElement | null;
  if (!btn || !game || busy || undealt.size) return;
  const id = Number(btn.dataset.id);
  const h = game.hand;
  if (h.turn !== 0 || h.over) return;
  if (btn.classList.contains('in-hand')) selectHandCard(id);
  else if (btn.classList.contains('on-table')) toggleTable(id);
});

function playDefault(): void {
  const h = game!.hand;
  const card = selectedCardObj();
  if (!card) return;
  const sel = h.table.filter((c) => selection.has(c.id));
  if (sel.length && isValidCapture(card, h.table, sel, h.rules)) humanPlay(true);
  else if (canLay(card, h.table, h.rules)) humanPlay(false);
  else {
    // Must capture but the selection is off: use the best capture.
    const best = bestCapture(card, h.table, h.rules);
    if (best) {
      selection = new Set(best.map((c) => c.id));
      humanPlay(true);
    }
  }
}

function selectHandCard(id: number): void {
  const h = game!.hand;
  if (selectedCard === id) {
    playDefault();
    return;
  }
  selectedCard = id;
  const card = selectedCardObj()!;
  const best = bestCapture(card, h.table, h.rules);
  selection = new Set(best ? best.map((c) => c.id) : []);
  sfx.place();
  render();
}

function toggleTable(id: number): void {
  const card = selectedCardObj();
  if (!card) return;
  const h = game!.hand;
  if (card.rank === JACK || card.rank === QUEEN || card.rank === KING) {
    const best = bestCapture(card, h.table, h.rules);
    selection = selection.size ? new Set() : new Set(best ? best.map((c) => c.id) : []);
  } else if (selection.has(id)) selection.delete(id);
  else selection.add(id);
  render();
}

window.addEventListener('keydown', (e) => {
  if (!overlayEl.hidden) {
    if (e.key === 'Enter') {
      const next = document.getElementById('ov-next');
      if (next) {
        e.preventDefault();
        next.click();
      }
    }
    if (e.key === 'Escape') (overlayEl.querySelector('#menu-resume') as HTMLButtonElement | null)?.click();
    return;
  }
  if (!game || busy || undealt.size) return;
  const h = game.hand;
  if (h.turn !== 0 || h.over) return;
  const n = Number(e.key);
  const slots = [...document.querySelectorAll<HTMLButtonElement>('.hand .card')];
  if (n >= 1 && n <= slots.length) {
    selectHandCard(Number(slots[n - 1].dataset.id));
  } else if (e.key === 'Enter' && selectedCard !== null) {
    playDefault();
  } else if (e.key === 'Escape') {
    selectedCard = null;
    selection.clear();
    render();
  } else if (e.key.toLowerCase() === 'l' && selectedCard !== null) {
    if (canLay(selectedCardObj()!, h.table, h.rules)) humanPlay(false);
  }
});

function humanPlay(take: boolean): void {
  const card = selectedCardObj();
  if (!card || busy) return;
  const capture = take ? game!.hand.table.filter((c) => selection.has(c.id)).map((c) => c.id) : null;
  selectedCard = null;
  selection.clear();
  void doMove(0, card.id, capture);
}

// ---------- effects ----------

function burst(): void {
  const table = document.querySelector('.table') ?? document.querySelector('.panel');
  if (!table) return;
  const r = table.getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const cy = r.top + Math.min(r.height / 2, 260);
  for (let i = 0; i < 22; i++) {
    const leaf = document.createElement('i');
    leaf.className = `leaf ${i % 3 === 0 ? 'gold' : ''}`;
    const a = (i / 22) * Math.PI * 2 + Math.random() * 0.3;
    const d = 140 + Math.random() * 160;
    leaf.style.left = `${cx}px`;
    leaf.style.top = `${cy}px`;
    leaf.style.setProperty('--dx', `${Math.cos(a) * d}px`);
    leaf.style.setProperty('--dy', `${Math.sin(a) * d * 0.7}px`);
    leaf.style.setProperty('--rot', `${Math.random() * 720 - 360}deg`);
    fxEl.appendChild(leaf);
    setTimeout(() => leaf.remove(), 1400);
  }
}

interface DealStep {
  key: string;
  seat: Seat | 'table';
}

/** Fly card backs from the deck to each target in order, revealing them as they land. */
async function animateDeal(steps: DealStep[], startDeck: number, token: number): Promise<void> {
  const deckEl = document.querySelector('.deck .card') ?? document.querySelector('.deck');
  if (!deckEl || !steps.length) return;
  const from = deckEl.getBoundingClientRect();
  const stagger = 95 * speed();
  const flight = 340 * speed();
  let remaining = startDeck;
  await new Promise<void>((resolve) => {
    let landed = 0;
    steps.forEach((step, i) => {
      setTimeout(() => {
        if (token !== gen) return resolve();
        const target = document.querySelector<HTMLElement>(`[data-key="${step.key}"]`);
        remaining--;
        const dc = document.getElementById('deck-count');
        if (dc) dc.textContent = String(Math.max(0, remaining));
        if (i % 2 === 0) sfx.place();
        const finish = () => {
          undealt.delete(step.key);
          if (target) {
            target.classList.remove('undealt');
            if (step.seat === 'bottom' || step.seat === 'table') target.classList.add('flip-in');
          }
          if (++landed === steps.length) resolve();
        };
        if (!target) return finish();
        const to = target.getBoundingClientRect();
        const fly = document.createElement('div');
        fly.className = 'card back flyer';
        fly.innerHTML = backSvg(settings.back);
        fly.style.left = `${from.left}px`;
        fly.style.top = `${from.top}px`;
        fly.style.width = `${from.width}px`;
        fly.style.height = `${from.height}px`;
        fly.style.transitionDuration = `${flight}ms`;
        fxEl.appendChild(fly);
        const side = step.seat === 'left' || step.seat === 'right';
        const scale = (side ? to.height : to.width) / from.width;
        const dx = to.left + to.width / 2 - (from.left + from.width / 2);
        const dy = to.top + to.height / 2 - (from.top + from.height / 2);
        requestAnimationFrame(() => {
          fly.style.transform = `translate(${dx}px, ${dy}px) scale(${scale}) rotate(${side ? 90 : 0}deg)`;
        });
        setTimeout(() => {
          fly.remove();
          finish();
        }, flight);
      }, i * stagger);
    });
  });
  deckShown = null;
}

function dealSteps(h: HandState, withTable: boolean): DealStep[] {
  const steps: DealStep[] = [];
  if (withTable) for (const c of h.table) steps.push({ key: `c${c.id}`, seat: 'table' });
  for (let k = 0; k < 4; k++) {
    for (let i = 1; i <= h.players; i++) {
      const p = (h.dealer + i) % h.players;
      const c = h.hands[p][k];
      if (!c) continue;
      steps.push({ key: p === 0 ? `c${c.id}` : `p${p}-${k}`, seat: seatOf(p) });
    }
  }
  return steps;
}

async function runDeal(withTable: boolean, token: number): Promise<void> {
  const h = game!.hand;
  const steps = dealSteps(h, withTable);
  for (const s of steps) undealt.add(s.key);
  deckShown = h.deck.length + steps.length;
  render();
  await animateDeal(steps, deckShown, token);
  undealt.clear();
  deckShown = null;
  if (token === gen) render();
}

// ---------- flow ----------

async function doMove(player: number, cardId: number, capture: number[] | null): Promise<void> {
  if (!game) return;
  const token = gen;
  busy = true;
  const h = game.hand;
  const card = h.hands[player].find((c) => c.id === cardId)!;
  anim = { player, card, captured: new Set(capture ?? []), phase: 'arrive' };
  sfx.place();
  render();
  await delay(capture?.length ? 700 : 520);
  if (token !== gen) return;
  if (capture?.length) {
    anim.phase = 'fly';
    sfx.capture();
    render();
    await delay(420);
    if (token !== gen) return;
  }
  anim = null;
  const res = playCard(h, player, cardId, capture);
  lastLaid = res.captured.length ? null : res.card.id;
  const who = names()[player];
  lastLog = res.captured.length
    ? `${who} played ${shortName(res.card)} and took ${res.captured.map(shortName).join(' ')}.`
    : `${who} laid down ${shortName(res.card)}.`;
  if (res.pastra) {
    banner = { text: res.pastra === 20 ? 'Double Pastra!' : 'Pastra!', sub: `${sideName(sideOf(player))} +${res.pastra}`, big: true };
    lastLog += ` <b class="gold">Pastra +${res.pastra}</b>`;
    sfx.pastra();
    render();
    burst();
    await delay(1400);
    if (token !== gen) return;
    banner = null;
  }
  if (res.redealt) {
    sfx.deal();
    await runDeal(false, token);
    if (token !== gen) return;
  }
  busy = false;
  render();
  void tick();
}

async function tick(): Promise<void> {
  if (!game || busy) return;
  const token = gen;
  const h = game.hand;
  if (h.over) {
    await endHand();
    return;
  }
  if (h.turn !== 0) {
    busy = true;
    render();
    const player = h.turn;
    const [move] = await Promise.all([askBot(h, player, game.difficulty), delay(600 + Math.random() * 400)]);
    if (token !== gen) return;
    busy = false;
    await doMove(player, move.cardId, move.capture);
  }
}

function startGame(): void {
  gen++;
  busy = false;
  anim = null;
  banner = null;
  undealt.clear();
  game = {
    players: settings.players,
    rules: rulesFrom(settings),
    difficulty: settings.difficulty,
    totals: [0, 0],
    dealer: settings.players - 1, // so you lead the first hand
    handNo: 0,
    hand: null as unknown as HandState,
    history: [],
  };
  void startHand();
}

async function startHand(): Promise<void> {
  if (!game) return;
  const token = gen;
  game.handNo++;
  game.hand = newHand(game.players, game.dealer, game.rules, Math.random);
  selectedCard = null;
  selection.clear();
  lastLaid = null;
  lastLog = game.dealer === 0 ? 'You dealt.' : `${names()[game.dealer]} dealt.`;
  overlayEl.hidden = true;
  busy = true;
  sfx.deal();
  await runDeal(true, token);
  if (token !== gen) return;
  busy = false;
  render();
  void tick();
}

async function endHand(): Promise<void> {
  if (!game) return;
  const token = gen;
  const h = game.hand;
  if (h.sweep && h.sweep.cards.length) {
    banner = { text: 'Last cards', sub: `${sideName(h.sweep.side)} take${game.players === 4 || h.sweep.side === 0 ? '' : 's'} the ${h.sweep.cards.length} left on the table` };
    render();
    await delay(1300);
    if (token !== gen) return;
    banner = null;
  }
  const scores = scoreHand(h);
  game.history.push(scores);
  game.totals = [game.totals[0] + scores[0].total, game.totals[1] + scores[1].total];
  render();
  showHandSummary(scores, gameWinner(game.totals, game.rules.target));
}

// ---------- overlays ----------

function openOverlay(html: string, cls = ''): void {
  overlayEl.innerHTML = `<div class="panel ${cls}">${html}</div>`;
  overlayEl.hidden = false;
}

function row(label: string, a: number | string, b: number | string, note = ''): string {
  return `<tr><th>${label}${note ? `<small>${note}</small>` : ''}</th><td>${a}</td><td>${b}</td></tr>`;
}

function historyStrip(g: Game): string {
  if (g.history.length < 2) return '';
  let run: [number, number] = [0, 0];
  const cells = g.history
    .map((s, i) => {
      run = [run[0] + s[0].total, run[1] + s[1].total];
      return `<div class="hist"><small>Hand ${i + 1}</small><span>${s[0].total}–${s[1].total}</span><b>${run[0]}–${run[1]}</b></div>`;
    })
    .join('');
  return `<div class="history">${cells}</div>`;
}

function showHandSummary(s: [SideScore, SideScore], winner: number | null): void {
  const g = game!;
  const [a, b] = s;
  const pts = (n: number) => (n ? `<b>${n}</b>` : '<span class="muted">0</span>');
  const table = `
    <table class="score-table">
      <thead><tr><th></th><th>${sideName(0)}</th><th>${sideName(1)}</th></tr></thead>
      <tbody>
        ${row('Most cards', `${pts(a.mostCards)} <small>${a.cards}</small>`, `${pts(b.mostCards)} <small>${b.cards}</small>`, '3 pts, 27+ cards')}
        ${row('10♦', pts(a.tenDiamonds), pts(b.tenDiamonds), 'the good ten')}
        ${row('2♣', pts(a.twoClubs), pts(b.twoClubs), 'the good two')}
        ${row('Aces', pts(a.aces), pts(b.aces), '1 each')}
        ${row('Jacks', pts(a.jacks), pts(b.jacks), '1 each')}
        ${row('Pastras', `${pts(a.pastraPoints)} <small>×${a.pastras}</small>`, `${pts(b.pastraPoints)} <small>×${b.pastras}</small>`, '10 each, 20 for Jack on Jack')}
      </tbody>
      <tfoot>
        <tr class="hand-total"><th>This hand</th><td>${a.total}</td><td>${b.total}</td></tr>
        <tr class="game-total"><th>Game</th><td>${g.totals[0]}</td><td>${g.totals[1]}</td></tr>
      </tfoot>
    </table>${historyStrip(g)}`;
  if (winner !== null) {
    const youWon = winner === 0;
    const st = stats[g.difficulty];
    st.played++;
    if (youWon) st.won++;
    save('pastra.stats.v2', stats);
    if (youWon) sfx.win();
    else sfx.lose();
    openOverlay(
      `<div class="olive">${oliveSvg()}</div>
       <h2>${youWon ? (g.players === 4 ? 'Your team wins!' : 'You win!') : `${sideName(1)} win${g.players === 4 ? '' : 's'}.`}</h2>
       <p class="lede">${g.totals[0]} – ${g.totals[1]} after ${g.handNo} hand${g.handNo > 1 ? 's' : ''} on ${g.difficulty}. Your record on ${g.difficulty}: ${st.won} won of ${st.played}.</p>
       ${table}
       <div class="panel-actions"><button class="btn primary" id="ov-again" type="button">Play again</button><button class="btn" id="ov-menu" type="button">Menu</button></div>`,
      'summary',
    );
    if (youWon) burst();
    $('ov-again').addEventListener('click', startGame);
    $('ov-menu').addEventListener('click', () => showMenu());
  } else {
    const tied = g.totals[0] === g.totals[1] && g.totals[0] >= g.rules.target;
    openOverlay(
      `<h2>Hand ${g.handNo}</h2>
       <p class="lede">${tied ? 'Tied past the target: one more hand decides it.' : `First to ${g.rules.target} wins.`}</p>
       ${table}
       <div class="panel-actions"><button class="btn primary" id="ov-next" type="button">Next hand <kbd>↵</kbd></button></div>`,
      'summary',
    );
    $('ov-next').addEventListener('click', () => {
      g.dealer = (g.dealer + 1) % g.players;
      void startHand();
    });
    $('ov-next').focus();
  }
}

const DIFF_INFO: Record<Difficulty, string> = {
  easy: 'grabs what it sees, makes mistakes',
  medium: 'counts cards, avoids giving pastras',
  hard: 'simulates the hidden cards',
  expert: 'searches deepest, thinks longest',
};

function showMenu(): void {
  const s = settings;
  const inGame = game && !game.hand.over;
  const rec = (d: Difficulty) => (stats[d].played ? ` · you ${stats[d].won}/${stats[d].played}` : '');
  openOverlay(
    `<div class="title-art">
       <div class="title-cards">${cardSvg({ id: -1, rank: JACK, suit: 'D' }, false)}${cardSvg({ id: -2, rank: QUEEN, suit: 'C' }, false)}${cardSvg({ id: -3, rank: KING, suit: 'H' }, false)}</div>
       <h1><span class="greek">ΠΑΣΤΡΑ</span><span>Pastra</span></h1>
       <p class="lede">The Greek fishing card game. Match or add up cards to capture them, sweep with a Jack, and clear the table for a <b>pastra</b>.</p>
     </div>
     <div class="menu-grid">
       <fieldset><legend>Players</legend>
         <label class="choice"><input type="radio" name="players" value="2" ${s.players === 2 ? 'checked' : ''}><span><b>1 vs 1</b><small>you against Nikos</small></span></label>
         <label class="choice"><input type="radio" name="players" value="4" ${s.players === 4 ? 'checked' : ''}><span><b>2 vs 2</b><small>you and Eleni against two bots</small></span></label>
       </fieldset>
       <fieldset><legend>Play to</legend>
         <label class="choice"><input type="radio" name="target" value="100" ${s.target === 100 ? 'checked' : ''}><span><b>100</b><small>full game</small></span></label>
         <label class="choice"><input type="radio" name="target" value="51" ${s.target === 51 ? 'checked' : ''}><span><b>51</b><small>quick game</small></span></label>
       </fieldset>
       <fieldset class="wide"><legend>Bots</legend>
         <div class="diff-row">${DIFFICULTIES.map(
           (d) =>
             `<label class="diff"><input type="radio" name="difficulty" value="${d}" ${s.difficulty === d ? 'checked' : ''}><span><b>${d}</b><small>${DIFF_INFO[d]}${rec(d)}</small></span></label>`,
         ).join('')}</div>
       </fieldset>
       <fieldset class="wide"><legend>House rules &amp; display</legend>
         <label class="toggle"><input type="checkbox" id="opt-forced" ${s.forcedCapture ? 'checked' : ''}><span>Must capture <small>a card that can take, must take</small></span></label>
         <label class="toggle"><input type="checkbox" id="opt-live" ${s.showLive ? 'checked' : ''}><span>Show points taken during the hand <small>and which point cards are still out</small></span></label>
         <label class="toggle"><input type="checkbox" id="opt-points" ${s.showPoints ? 'checked' : ''}><span>Point badges on scoring cards</span></label>
         <label class="toggle"><input type="checkbox" id="opt-sort" ${s.sortHand ? 'checked' : ''}><span>Sort my hand</span></label>
         <label class="toggle"><input type="checkbox" id="opt-fast" ${s.fast ? 'checked' : ''}><span>Fast animations</span></label>
       </fieldset>
       <fieldset><legend>Card back</legend>
         <div class="swatches">${BACKS.map(
           (b) =>
             `<label class="swatch" title="${b.name}"><input type="radio" name="back" value="${b.id}" ${s.back === b.id ? 'checked' : ''}><span class="back-thumb">${backSvg(b.id)}</span><small>${b.name}</small></label>`,
         ).join('')}</div>
       </fieldset>
       <fieldset><legend>Table</legend>
         <div class="swatches">${TABLES.map(
           (t) =>
             `<label class="swatch" title="${t.name}"><input type="radio" name="table" value="${t.id}" ${s.table === t.id ? 'checked' : ''}><span class="felt-thumb felt-${t.id}"></span><small>${t.name}</small></label>`,
         ).join('')}</div>
       </fieldset>
     </div>
     <div class="panel-actions">
       <button class="btn primary" id="menu-start" type="button">${inGame ? 'New game' : 'Play'}</button>
       ${inGame ? '<button class="btn" id="menu-resume" type="button">Resume</button>' : ''}
       <button class="btn ghost" id="menu-rules" type="button">How to play</button>
       <button class="btn ghost" id="menu-deck" type="button">See the deck</button>
     </div>`,
    'menu',
  );
  overlayEl.querySelectorAll<HTMLInputElement>('input[name=table]').forEach((el) =>
    el.addEventListener('change', () => {
      document.body.dataset.table = el.value;
    }),
  );
  $('menu-start').addEventListener('click', () => {
    readMenu();
    startGame();
  });
  $('menu-resume')?.addEventListener('click', () => {
    readMenu(true);
    overlayEl.hidden = true;
    render();
  });
  $('menu-rules').addEventListener('click', () => {
    readMenu(true);
    showRules(() => showMenu());
  });
  $('menu-deck').addEventListener('click', () => {
    readMenu(true);
    showDeck();
  });
}

function readMenu(cosmeticOnly = false): void {
  const q = (sel: string) => overlayEl.querySelector(sel) as HTMLInputElement | null;
  const radio = (name: string) => q(`input[name=${name}]:checked`)?.value;
  const next: Settings = {
    ...settings,
    showLive: !!q('#opt-live')?.checked,
    showPoints: !!q('#opt-points')?.checked,
    sortHand: !!q('#opt-sort')?.checked,
    fast: !!q('#opt-fast')?.checked,
    back: (radio('back') as BackStyle) ?? settings.back,
    table: (radio('table') as TableTheme) ?? settings.table,
  };
  if (!cosmeticOnly) {
    next.players = Number(radio('players') ?? 2) as 2 | 4;
    next.target = Number(radio('target') ?? 100);
    next.difficulty = (radio('difficulty') as Difficulty) ?? 'medium';
    next.forcedCapture = !!q('#opt-forced')?.checked;
  }
  settings = next;
  save('pastra.settings.v2', settings);
  applyTheme();
}

function showDeck(): void {
  openOverlay(
    `<h2>The deck</h2>
     <p class="lede">Each suit has its own vase-painting style: ♠ terracotta and Greek key, ♣ olive and waves, ♥ wine and dots, ♦ Aegean blue and gold.</p>
     <div class="sheet">${allCardsSheet()}</div>
     <div class="panel-actions"><button class="btn primary" id="deck-close" type="button">Back</button></div>`,
    'deck-panel',
  );
  $('deck-close').addEventListener('click', () => showMenu());
}

function showRules(onClose?: () => void): void {
  openOverlay(
    `<h2>How to play</h2>
     <div class="rules">
       <p><b>Goal:</b> capture cards from the table and score points. First side to ${settings.target} wins.</p>
       <p><b>Deal:</b> everyone gets 4 cards and 4 go face up on the table. When hands run out, 4 more each, none to the table, until the deck is gone.</p>
       <p><b>Your turn:</b> play one card.</p>
       <ul>
         <li><b>A–10</b> take cards of the same rank, or numeral cards that <b>add up</b> to it (A = 1): a 7 takes 4 + 3. You can take several groups at once.</li>
         <li><b>Queen / King</b> take only Queens / Kings.</li>
         <li><b>Jack</b> sweeps the whole table. On an empty table it just sits there.</li>
         <li>Otherwise, <b>lay the card down</b> on the table.${settings.forcedCapture ? ' <i>Must capture</i> is on: a card that can take something has to.' : ''}</li>
       </ul>
       <p><b>Pastra:</b> clear the table with any card except a Jack: <b>+10</b>. A Jack taking a lone Jack is a <b>double pastra: +20</b>. Any other Jack sweep is not a pastra.</p>
       <p><b>End of hand:</b> cards still on the table go to whoever captured last.</p>
       <table class="score-table mini">
         <tbody>
           ${row('Most cards (27+)', 3, '')}
           ${row('10♦', 3, '')}
           ${row('2♣', 2, '')}
           ${row('Each Ace', 1, '')}
           ${row('Each Jack', 1, '')}
           ${row('Each pastra', '10 / 20', '')}
         </tbody>
       </table>
       <p class="muted"><b>Controls:</b> tap a card in your hand. The best capture is pre-selected; tap table cards to change it. Tap the card again (or press Enter) to play. Keys 1–4 pick cards, L lays down, Esc cancels.</p>
     </div>
     <div class="panel-actions"><button class="btn primary" id="rules-close" type="button">Got it</button></div>`,
    'rules-panel',
  );
  $('rules-close').addEventListener('click', () => {
    if (onClose) onClose();
    else if (game) overlayEl.hidden = true;
    else showMenu();
  });
}

// ---------- boot ----------

if (new URLSearchParams(location.search).has("deck")) showDeck();
else showMenu();
