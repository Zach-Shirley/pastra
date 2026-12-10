import './style.css';
import {
  type Card,
  type HandState,
  type Move,
  type Rules,
  type SideScore,
  JACK,
  KING,
  QUEEN,
  bestCapture,
  canLay,
  captureOptions,
  gameWinner,
  isValidCapture,
  newHand,
  pastraBonus,
  playCard,
  scoreHand,
  sideOf,
} from './engine';
import { chooseMove, DIFFICULTIES, type Difficulty } from './bot';
import { BACKS, backSvg, cardSvg, columnSvg, oliveSvg, shortName, cardName, allCardsSheet, type BackStyle } from './art';
import { isMuted, setMuted, sfx } from './audio';
import { burst, cardRect, fly, initFx } from './anim';
import { TABLES, loadSettings, loadStats, rulesFrom, saveSettings, saveStats, type TableTheme } from './settings';

let settings = loadSettings();
const stats = loadStats();
setMuted(settings.muted);

// ---------- bots (the searching levels run in a worker) ----------

let worker: Worker | null = null;
let requestId = 0;
const waiting = new Map<number, (m: Move) => void>();
try {
  worker = new Worker(new URL('./botWorker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<{ id: number; move: Move }>) => {
    waiting.get(e.data.id)?.(e.data.move);
    waiting.delete(e.data.id);
  };
  worker.onerror = () => {
    worker = null;
  };
} catch {
  worker = null;
}

function askBot(state: HandState, player: number, difficulty: Difficulty): Promise<Move> {
  const w = worker;
  if (!w || difficulty === 'easy' || difficulty === 'medium') return Promise.resolve(chooseMove(state, player, Math.random, difficulty));
  return new Promise((resolve) => {
    const id = ++requestId;
    // If the worker never answers, fall back to a medium move.
    const fallback = setTimeout(() => waiting.get(id)?.(chooseMove(state, player, Math.random, 'medium')), 6000);
    waiting.set(id, (m) => {
      clearTimeout(fallback);
      waiting.delete(id);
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
  /** True once the finished hand's points are in `totals`. */
  scored: boolean;
}

let game: Game | null = null;
let gen = 0; // bumps on every new game so stale async steps stop
let busy = false;
let selectedCard: number | null = null;
let selection = new Set<number>();
let lastLog = '';
let lastLaid: number | null = null;
let banner: { text: string; sub?: string; big?: boolean } | null = null;

// View-only state used while cards are in the air.
const hidden = new Set<string>(); // cards drawn invisible: a flyer is standing in for them
const glow = new Set<number>(); // cards highlighted as being captured
let inFlight: { player: number; card: Card } | null = null; // played card, shown on the table before the move is applied
let tableOverride: Card[] | null = null; // the leftover cards at the end of a hand
let deckShown: number | null = null; // deck count while dealing

const names = () => (game?.players === 4 ? ['You', 'Nikos', 'Eleni', 'Yiannis'] : ['You', 'Nikos']);
const sideName = (side: number) => (game?.players === 4 ? ['Us', 'Them'][side] : names()[side]);
const seatOf = (player: number): Seat => (game?.players === 4 ? (['bottom', 'left', 'top', 'right'] as const)[player] : player === 0 ? 'bottom' : 'top');
const touch = matchMedia('(pointer: coarse)').matches;

// ---------- saved game (so a reload or a closed tab doesn't lose it) ----------

const SAVE_KEY = 'pastra.game.v1';
function saveGame(): void {
  try {
    if (game) localStorage.setItem(SAVE_KEY, JSON.stringify(game));
  } catch {
    /* storage unavailable */
  }
}
function clearSavedGame(): void {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    /* storage unavailable */
  }
}
function loadSavedGame(): Game | null {
  try {
    const g = JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null') as Game | null;
    const h = g?.hand;
    const ok =
      !!g && !!h && (g.players === 2 || g.players === 4) && Array.isArray(g.totals) && Array.isArray(g.history) &&
      Array.isArray(h.hands) && h.hands.length === g.players && Array.isArray(h.table) && Array.isArray(h.deck) &&
      Array.isArray(h.piles) && h.piles.length === 2 && typeof h.turn === 'number' && DIFFICULTIES.includes(g.difficulty) &&
      h.hands.flat().length + h.table.length + h.deck.length + h.piles[0].cards.length + h.piles[1].cards.length === 52;
    if (ok) return g;
  } catch {
    /* corrupt save */
  }
  clearSavedGame();
  return null;
}

const speed = () => (settings.fast ? 0.45 : 1);
const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms * speed()));
const keyOf = (c: Card) => `c${c.id}`;

// ---------- page skeleton ----------

document.getElementById('app')!.innerHTML = `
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
const overlayEl = $('overlay');
initFx($('fx'));

function applySettings(): void {
  document.body.dataset.table = settings.table;
  setMuted(settings.muted);
  $('btn-mute').textContent = isMuted() ? '🔇' : '🔊';
  $('btn-mute').setAttribute('aria-pressed', String(isMuted()));
}
applySettings();

$('btn-rules').addEventListener('click', () => showRules());
$('btn-menu').addEventListener('click', () => showMenu());
$('btn-mute').addEventListener('click', () => {
  settings.muted = !settings.muted;
  saveSettings(settings);
  applySettings();
});

// ---------- rendering ----------

function faceCard(c: Card, cls = ''): string {
  const key = keyOf(c);
  return `<button type="button" class="card ${cls} ${hidden.has(key) ? 'unseen' : ''}" data-id="${c.id}" data-key="${key}" aria-label="${cardName(c)}">${cardSvg(c, settings.showPoints)}</button>`;
}
function backCard(cls = '', key = ''): string {
  return `<div class="card back ${cls} ${hidden.has(key) ? 'unseen' : ''}" ${key ? `data-key="${key}"` : ''}>${backSvg(settings.back)}</div>`;
}
const chip = (text: string, cls = '') => `<span class="chip ${cls}">${text}</span>`;

function pile(side: number): string {
  const h = game!.hand;
  const sc = scoreHand(h)[side];
  const stack = sc.cards
    ? `<div class="pile-spot pile-stack">${backCard('first')}${sc.cards > 6 ? backCard('second') : ''}${sc.cards > 16 ? backCard('third') : ''}</div>`
    : '<div class="pile-spot pile-empty"></div>';
  let info: string;
  if (settings.showLive || h.over) {
    const chips =
      (sc.tenDiamonds ? chip('10♦', 'red') : '') +
      (sc.twoClubs ? chip('2♣') : '') +
      (sc.aces ? chip(`A×${sc.aces}`) : '') +
      (sc.jacks ? chip(`J×${sc.jacks}`) : '') +
      (sc.pastras ? chip(`Pastra×${sc.pastras}`, 'gold') : '');
    info = `<span class="live"><em>${sc.total}</em> pts · ${sc.cards} cards</span><div class="chips">${chips}</div>`;
  } else {
    info = `<small>${sc.cards ? 'pile' : 'no cards yet'}</small><div class="chips">${sc.pastras ? chip(`Pastra×${sc.pastras}`, 'gold') : ''}</div>`;
  }
  return `<div class="pile" data-side="${side}">${stack}<div class="pile-info"><b>${sideName(side)}</b>${info}</div></div>`;
}

/** Point cards nobody has captured yet. */
function stillOut(): string {
  const [a, b] = scoreHand(game!.hand);
  const aces = 4 - a.aces - b.aces;
  const jacks = 4 - a.jacks - b.jacks;
  const items =
    (a.tenDiamonds || b.tenDiamonds ? '' : chip('10♦', 'red')) +
    (a.twoClubs || b.twoClubs ? '' : chip('2♣')) +
    (aces ? chip(`A×${aces}`) : '') +
    (jacks ? chip(`J×${jacks}`) : '');
  return `<div class="still-out"><small>${items ? 'still out' : 'all point cards taken'}</small>${items}</div>`;
}

const myTurn = () => !!game && game.hand.turn === 0 && !busy && !game.hand.over;

function render(): void {
  if (!game) return;
  const h = game.hand;
  const t = game.totals;
  $('scores').innerHTML = `
    <div class="score ${t[0] > t[1] ? 'lead' : ''}"><small>${sideName(0)}</small><b>${t[0]}</b></div>
    <div class="score-mid"><small>to ${game.rules.target}</small><span>hand ${game.handNo}</span></div>
    <div class="score ${t[1] > t[0] ? 'lead' : ''}"><small>${sideName(1)}</small><b>${t[1]}</b></div>`;

  const seats = h.hands
    .map((cards, p) => {
      if (p === 0) return '';
      const seat = seatOf(p);
      const count = cards.length - (inFlight?.player === p ? 1 : 0);
      const partner = game!.players === 4 && p === 2;
      return `<div class="seat seat-${seat} ${h.turn === p && busy && !h.over ? 'turn' : ''}">
        <div class="nameplate ${partner ? 'partner' : ''}"><b>${names()[p]}</b><small>${partner ? 'partner' : 'opponent'} · ${game!.difficulty}</small></div>
        <div class="fan fan-${seat}">${Array.from({ length: count }, (_, i) => backCard('mini', `p${p}-${i}`)).join('')}</div>
        ${game!.players === 2 ? pile(1) : ''}
      </div>`;
    })
    .join('');

  const onTable = [...(tableOverride ?? h.table), ...(inFlight ? [inFlight.card] : [])];
  const tableCards = onTable
    .map((c) => {
      const cls = glow.has(c.id) ? 'taken' : selectedCard !== null && selection.has(c.id) ? 'selected' : lastLaid === c.id ? 'last-laid' : '';
      return faceCard(c, `on-table ${cls}`);
    })
    .join('');

  let mine = h.hands[0].filter((c) => c !== inFlight?.card);
  if (settings.sortHand) mine = mine.slice().sort((a, b) => a.rank - b.rank || a.suit.localeCompare(b.suit));
  const turn = myTurn();
  const myHand = mine
    .map((c) => faceCard(c, `in-hand ${selectedCard === c.id ? 'selected' : ''} ${turn ? 'playable' : ''} ${turn && captureOptions(c, h.table).length ? 'can-take' : ''}`))
    .join('');

  const deckCount = deckShown ?? h.deck.length;
  boardEl.className = `board players-${game.players}`;
  boardEl.innerHTML = `
    ${seats}
    <section class="table-wrap">
      <div class="table">
        <div class="table-cards">${tableCards || '<div class="empty-table">the table is clear</div>'}</div>
        ${deckCount ? `<div class="deck">${backCard('deck-card')}<small id="deck-count">${deckCount}</small></div>` : '<div class="deck empty"><small>last deal</small></div>'}
        ${settings.showLive ? stillOut() : ''}
        ${banner ? `<div class="banner ${banner.big ? 'big' : ''}"><b>${banner.text}</b>${banner.sub ? `<small>${banner.sub}</small>` : ''}</div>` : ''}
      </div>
    </section>
    <div class="seat seat-bottom ${turn ? 'turn' : ''}">
      <div class="pile-slot">${game.players === 4 ? pile(1) : ''}</div>
      <div class="hand">${myHand}</div>
      <div class="pile-slot">${pile(0)}</div>
    </div>`;
  renderControls();
}

const selectedCardObj = (): Card | null => game?.hand.hands[0].find((c) => c.id === selectedCard) ?? null;
const selectedTable = (): Card[] => game!.hand.table.filter((c) => selection.has(c.id));

function describeSelection(card: Card): { text: string; valid: boolean } {
  const h = game!.hand;
  const sel = selectedTable();
  const name = shortName(card);
  if (!sel.length) {
    if (!captureOptions(card, h.table).length) return { text: `${name} can't capture anything. Lay it down.`, valid: false };
    const must = !canLay(card, h.table, h.rules);
    return { text: must ? `${name} must capture: tap the table cards to take.` : `${name} can capture: tap table cards, or lay it down.`, valid: false };
  }
  if (!isValidCapture(card, h.table, sel)) {
    return { text: card.rank > 10 ? `That isn't a legal capture for ${name}.` : `Those cards don't split into groups that add up to ${card.rank}.`, valid: false };
  }
  const clears = sel.length === h.table.length;
  const bonus = clears ? pastraBonus(card, h.table) : 0;
  const extra = bonus ? ` · <b class="gold">PASTRA +${bonus}</b>` : clears ? ' · sweeps the table' : '';
  return { text: `${name} takes ${sel.map(shortName).join(' ')}${extra}`, valid: true };
}

function renderControls(): void {
  if (!game) return;
  const h = game.hand;
  let hint: string;
  let canTake = false;
  let layable = false;
  let layTitle = '';
  const card = myTurn() ? selectedCardObj() : null;
  if (hidden.size && !inFlight) hint = '<span class="muted">Dealing…</span>';
  else if (h.over) hint = 'Hand over.';
  else if (!myTurn()) hint = `${lastLog}${h.turn !== 0 && !inFlight ? `${lastLog ? '<br>' : ''}<span class="muted thinking">${names()[h.turn]} is thinking</span>` : ''}`;
  else if (!card) hint = `${lastLog}${lastLog ? '<br>' : ''}<span class="muted">Your turn: ${touch ? 'tap a card' : `pick a card (keys 1–${h.hands[0].length})`}.</span>`;
  else {
    const d = describeSelection(card);
    hint = d.text;
    canTake = d.valid;
    layable = canLay(card, h.table, h.rules);
    if (!layable) layTitle = card.rank === JACK ? 'A Jack always sweeps the table' : 'This card can capture, so it must';
  }
  controlsEl.innerHTML = `<div class="hint">${hint}</div><div class="buttons">
    <button class="btn primary" id="btn-take" type="button" ${canTake ? '' : 'disabled'}>Take <kbd>↵</kbd></button>
    <button class="btn" id="btn-lay" type="button" ${layable ? '' : 'disabled'} title="${layTitle}">Lay down</button>
  </div>`;
  $('btn-take').addEventListener('click', () => humanPlay(true));
  $('btn-lay').addEventListener('click', () => humanPlay(false));
}

// ---------- input ----------

boardEl.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button.card');
  if (!btn || !myTurn()) return;
  const id = Number(btn.dataset.id);
  if (btn.classList.contains('in-hand')) selectHandCard(id);
  else if (btn.classList.contains('on-table')) toggleTableCard(id);
});

function clearSelection(): void {
  selectedCard = null;
  selection.clear();
}

function selectHandCard(id: number): void {
  if (selectedCard === id) return playSelected(); // second tap plays it
  selectedCard = id;
  selection = new Set(bestCapture(selectedCardObj()!, game!.hand.table)?.map((c) => c.id));
  sfx.place();
  render();
}

function toggleTableCard(id: number): void {
  const card = selectedCardObj();
  if (!card) return;
  if (card.rank > 10) {
    // Jacks, Queens and Kings have one possible capture: toggle all of it.
    selection = selection.size ? new Set() : new Set(bestCapture(card, game!.hand.table)?.map((c) => c.id));
  } else if (!selection.delete(id)) selection.add(id);
  render();
}

/** Play the selected card the obvious way: the chosen capture if legal, else lay it down, else the best capture. */
function playSelected(): void {
  const h = game!.hand;
  const card = selectedCardObj();
  if (!card) return;
  if (isValidCapture(card, h.table, selectedTable())) return humanPlay(true);
  if (canLay(card, h.table, h.rules)) return humanPlay(false);
  selection = new Set(bestCapture(card, h.table)?.map((c) => c.id));
  humanPlay(true);
}

function humanPlay(take: boolean): void {
  const card = selectedCardObj();
  if (!card || !myTurn()) return;
  const capture = take ? selectedTable().map((c) => c.id) : null;
  clearSelection();
  void doMove(0, card.id, capture);
}

window.addEventListener('keydown', (e) => {
  if (!overlayEl.hidden) {
    if (e.key === 'Enter' && $('ov-next')) $('ov-next').click();
    if (e.key === 'Escape') document.getElementById('menu-resume')?.click();
    return;
  }
  if (!myTurn()) return;
  const slots = [...document.querySelectorAll<HTMLButtonElement>('.hand .card')];
  const n = Number(e.key);
  if (n >= 1 && n <= slots.length) selectHandCard(Number(slots[n - 1].dataset.id));
  else if (e.key === 'Enter') playSelected();
  else if (e.key === 'Escape') {
    clearSelection();
    render();
  } else if (e.key.toLowerCase() === 'l') {
    const card = selectedCardObj();
    if (card && canLay(card, game!.hand.table, game!.hand.rules)) humanPlay(false);
  }
});

// ---------- animation steps ----------

const rectOf = (selector: string): DOMRect | null => {
  const el = document.querySelector(selector);
  return el ? cardRect(el) : null;
};
const rectOfCard = (c: Card) => rectOf(`[data-key="${keyOf(c)}"]`);

/** Fly cards to a side's captured pile and leave them hidden until the next render. */
async function flyToPile(cards: Card[], side: number): Promise<void> {
  const to = rectOf(`.pile[data-side="${side}"] .pile-spot`);
  const flights = cards.map((c) => {
    const from = rectOfCard(c);
    return from && to ? fly(cardSvg(c, settings.showPoints), from, to, { ms: 380 * speed(), vanish: true }) : null;
  });
  cards.forEach((c) => hidden.add(keyOf(c)));
  render();
  await Promise.all(flights);
}

/** Deal animation: card backs fly from the deck to every newly dealt card, in dealing order. */
async function animateDeal(withTable: boolean): Promise<void> {
  const h = game!.hand;
  const token = gen;
  const targets: { key: string; seat: Seat | 'table' }[] = [];
  if (withTable) for (const c of h.table) targets.push({ key: keyOf(c), seat: 'table' });
  for (let k = 0; k < 4; k++) {
    for (let i = 1; i <= h.players; i++) {
      const p = (h.dealer + i) % h.players;
      if (h.hands[p][k]) targets.push({ key: p === 0 ? keyOf(h.hands[p][k]) : `p${p}-${k}`, seat: seatOf(p) });
    }
  }
  targets.forEach((t) => hidden.add(t.key));
  deckShown = h.deck.length + targets.length;
  render();
  sfx.deal();

  const from = rectOf('.deck .card');
  const back = backSvg(settings.back);
  await Promise.all(
    targets.map(async (t, i) => {
      const el = document.querySelector(`[data-key="${t.key}"]`);
      if (from && el) {
        await fly(back, from, cardRect(el), { ms: 340 * speed(), delay: i * 90 * speed(), rotate: t.seat === 'left' || t.seat === 'right' ? 90 : 0 });
      }
      if (token !== gen) return; // a new game started: leave its cards alone
      hidden.delete(t.key);
      el?.classList.remove('unseen');
      if (t.seat === 'bottom' || t.seat === 'table') el?.classList.add('flip-in');
      const count = document.getElementById('deck-count');
      if (count && deckShown) count.textContent = String(--deckShown);
    }),
  );
  if (token !== gen) return;
  hidden.clear();
  deckShown = null;
}

// ---------- game flow ----------

async function doMove(player: number, cardId: number, capture: number[] | null): Promise<void> {
  if (!game) return;
  const token = gen;
  const h = game.hand;
  const card = h.hands[player].find((c) => c.id === cardId)!;
  const taken = h.table.filter((c) => capture?.includes(c.id));
  busy = true;

  // 1. The card flies from the hand to the table.
  const from = player === 0 ? rectOfCard(card) : rectOf(`.seat-${seatOf(player)} .fan .card:last-child`);
  inFlight = { player, card };
  hidden.add(keyOf(card));
  render();
  const slot = rectOfCard(card);
  sfx.place();
  if (from && slot) await fly(cardSvg(card, settings.showPoints), from, slot, { ms: 300 * speed() });
  hidden.delete(keyOf(card));

  // 2. Captured cards light up, then fly to the capturer's pile.
  if (taken.length) {
    [card, ...taken].forEach((c) => glow.add(c.id));
    render();
    sfx.capture();
    await delay(520);
    if (token === gen) await flyToPile([card, ...taken], sideOf(player));
  } else {
    render();
    await delay(260);
  }
  if (token !== gen) return;

  // 3. Apply the move.
  inFlight = null;
  hidden.clear();
  glow.clear();
  const res = playCard(h, player, cardId, capture);
  saveGame();
  lastLaid = taken.length ? null : card.id;
  lastLog = taken.length
    ? `${names()[player]} played ${shortName(card)} and took ${taken.map(shortName).join(' ')}.`
    : `${names()[player]} laid down ${shortName(card)}.`;
  if (res.pastra) {
    banner = { text: res.pastra === 20 ? 'Double Pastra!' : 'Pastra!', sub: `${sideName(sideOf(player))} +${res.pastra}`, big: true };
    lastLog += ` <b class="gold">Pastra +${res.pastra}</b>`;
    sfx.pastra();
    render();
    burst(document.querySelector('.table'));
    await delay(1400);
    if (token !== gen) return;
    banner = null;
  }
  if (token === gen && res.redealt) await animateDeal(false);
  if (token === gen && h.over) await endHand();
  if (token !== gen) return;
  busy = false;
  render();
  void botTurn();
}

async function botTurn(): Promise<void> {
  if (!game || busy || game.hand.over || game.hand.turn === 0) return;
  const token = gen;
  const h = game.hand;
  busy = true;
  render();
  const [move] = await Promise.all([askBot(h, h.turn, game.difficulty), delay(600 + Math.random() * 400)]);
  if (token === gen) await doMove(h.turn, move.cardId, move.capture);
}

function startGame(): void {
  gen++;
  game = {
    players: settings.players,
    rules: rulesFrom(settings),
    difficulty: settings.difficulty,
    totals: [0, 0],
    dealer: settings.players - 1, // so you lead the first hand
    handNo: 0,
    hand: null as unknown as HandState,
    history: [],
    scored: false,
  };
  void startHand();
}

async function startHand(): Promise<void> {
  if (!game) return;
  const token = gen;
  game.handNo++;
  game.hand = newHand(game.players, game.dealer, game.rules, Math.random);
  game.scored = false;
  saveGame();
  clearSelection();
  hidden.clear();
  glow.clear();
  inFlight = tableOverride = banner = null;
  lastLaid = null;
  lastLog = `${names()[game.dealer]} dealt.`;
  overlayEl.hidden = true;
  busy = true;
  await animateDeal(true);
  if (token !== gen) return;
  busy = false;
  render();
  void botTurn();
}

async function endHand(): Promise<void> {
  const g = game!;
  const token = gen;
  const sweep = g.hand.sweep;
  if (sweep?.cards.length) {
    // Show the leftover cards going to the last capturer.
    tableOverride = sweep.cards;
    banner = { text: 'Last cards', sub: `${sideName(sweep.side)} take${g.players === 4 || sweep.side === 0 ? '' : 's'} the ${sweep.cards.length} left on the table` };
    render();
    await delay(1200);
    if (token !== gen) return;
    banner = null;
    await flyToPile(sweep.cards, sweep.side);
    if (token !== gen) return;
    tableOverride = null;
    hidden.clear();
  }
  if (token !== gen) return;
  const scores = scoreHand(g.hand);
  g.history.push(scores);
  g.totals = [g.totals[0] + scores[0].total, g.totals[1] + scores[1].total];
  g.scored = true;
  saveGame();
  render();
  showHandSummary(scores, gameWinner(g.totals, g.rules.target));
}

// ---------- overlays ----------

function openOverlay(html: string, cls = ''): void {
  overlayEl.innerHTML = `<div class="panel ${cls}">${html}</div>`;
  overlayEl.hidden = false;
}

const row = (label: string, a: number | string, b: number | string, note = '') =>
  `<tr><th>${label}${note ? `<small>${note}</small>` : ''}</th><td>${a}</td><td>${b}</td></tr>`;

function showHandSummary([a, b]: [SideScore, SideScore], winner: number | null): void {
  const g = game!;
  const pts = (n: number, note = '') => `${n ? `<b>${n}</b>` : '<span class="muted">0</span>'}${note ? ` <small>${note}</small>` : ''}`;
  let run = [0, 0];
  const history =
    g.history.length > 1
      ? `<div class="history">${g.history
          .map((s, i) => {
            run = [run[0] + s[0].total, run[1] + s[1].total];
            return `<div class="hist"><small>Hand ${i + 1}</small><span>${s[0].total}–${s[1].total}</span><b>${run[0]}–${run[1]}</b></div>`;
          })
          .join('')}</div>`
      : '';
  const table = `
    <table class="score-table">
      <thead><tr><th></th><th>${sideName(0)}</th><th>${sideName(1)}</th></tr></thead>
      <tbody>
        ${row('Most cards', pts(a.mostCards, String(a.cards)), pts(b.mostCards, String(b.cards)), '3 pts, 27+ cards')}
        ${row('10♦', pts(a.tenDiamonds), pts(b.tenDiamonds), 'the good ten')}
        ${row('2♣', pts(a.twoClubs), pts(b.twoClubs), 'the good two')}
        ${row('Aces', pts(a.aces), pts(b.aces), '1 each')}
        ${row('Jacks', pts(a.jacks), pts(b.jacks), '1 each')}
        ${row('Pastras', pts(a.pastraPoints, `×${a.pastras}`), pts(b.pastraPoints, `×${b.pastras}`), '10 each, 20 for Jack on Jack')}
      </tbody>
      <tfoot>
        <tr class="hand-total"><th>This hand</th><td>${a.total}</td><td>${b.total}</td></tr>
        <tr class="game-total"><th>Game</th><td>${g.totals[0]}</td><td>${g.totals[1]}</td></tr>
      </tfoot>
    </table>${history}`;

  if (winner === null) {
    const tied = g.totals[0] === g.totals[1] && g.totals[0] >= g.rules.target;
    openOverlay(
      `<h2>Hand ${g.handNo}</h2>
       <p class="lede">${tied ? 'Tied past the target: one more hand decides it.' : `First to ${g.rules.target} wins.`}</p>
       ${table}
       <div class="panel-actions"><button class="btn primary" id="ov-next" type="button">Next hand <kbd>↵</kbd></button></div>`,
    );
    $('ov-next').addEventListener('click', () => {
      g.dealer = (g.dealer + 1) % g.players;
      void startHand();
    });
    return;
  }

  clearSavedGame(); // the game is decided
  const won = winner === 0;
  const record = stats[g.difficulty];
  record.played++;
  if (won) record.won++;
  saveStats(stats);
  openOverlay(
    `<div class="olive">${oliveSvg()}</div>
     <h2>${won ? (g.players === 4 ? 'Your team wins!' : 'You win!') : `${sideName(1)} win${g.players === 4 ? '' : 's'}.`}</h2>
     <p class="lede">${g.totals[0]} – ${g.totals[1]} after ${g.handNo} hand${g.handNo > 1 ? 's' : ''}. Your record on ${g.difficulty}: ${record.won} won of ${record.played}.</p>
     ${table}
     <div class="panel-actions"><button class="btn primary" id="ov-again" type="button">Play again</button><button class="btn" id="ov-menu" type="button">Menu</button></div>`,
  );
  if (won) {
    sfx.win();
    burst(overlayEl.querySelector('.panel'));
  } else sfx.lose();
  $('ov-again').addEventListener('click', startGame);
  $('ov-menu').addEventListener('click', showMenu);
}

const DIFFICULTY_NOTES: Record<Difficulty, string> = {
  easy: 'grabs what it sees, makes mistakes',
  medium: 'counts cards, avoids giving pastras',
  hard: 'plays out many possible deals',
  expert: 'searches every line of the deal',
};

function showMenu(): void {
  const s = settings;
  const inGame = !!game && !game.hand.over;
  const radio = (name: string, value: string | number, on: boolean, title: string, note: string, cls = 'choice') =>
    `<label class="${cls}"><input type="radio" name="${name}" value="${value}" ${on ? 'checked' : ''}><span><b>${title}</b><small>${note}</small></span></label>`;
  const check = (id: string, on: boolean, title: string, note = '') =>
    `<label class="toggle"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><span>${title}${note ? ` <small>${note}</small>` : ''}</span></label>`;
  const swatch = (name: string, value: string, on: boolean, label: string, thumb: string) =>
    `<label class="swatch"><input type="radio" name="${name}" value="${value}" ${on ? 'checked' : ''}>${thumb}<small>${label}</small></label>`;
  const record = (d: Difficulty) => (stats[d].played ? ` · you ${stats[d].won}/${stats[d].played}` : '');

  openOverlay(
    `<div class="title-art">
       <div class="title-cards">${cardSvg({ id: -1, rank: JACK, suit: 'D' }, false)}${cardSvg({ id: -2, rank: QUEEN, suit: 'C' }, false)}${cardSvg({ id: -3, rank: KING, suit: 'H' }, false)}</div>
       <h1><span class="greek">ΠΑΣΤΡΑ</span><span>Pastra</span></h1>
       <p class="lede">The Greek fishing card game. Match or add up cards to capture them, sweep with a Jack, and clear the table for a <b>pastra</b>.</p>
     </div>
     <div class="menu-grid">
       <fieldset><legend>Players</legend>
         ${radio('players', 2, s.players === 2, '1 vs 1', 'you against Nikos')}
         ${radio('players', 4, s.players === 4, '2 vs 2', 'you and Eleni against two bots')}
       </fieldset>
       <fieldset><legend>Play to</legend>
         ${radio('target', 100, s.target === 100, '100', 'full game')}
         ${radio('target', 51, s.target === 51, '51', 'quick game')}
       </fieldset>
       <fieldset class="wide"><legend>Bots</legend>
         <div class="diff-row">${DIFFICULTIES.map((d) => radio('difficulty', d, s.difficulty === d, d, DIFFICULTY_NOTES[d] + record(d), 'diff')).join('')}</div>
       </fieldset>
     </div>
     <details class="options">
       <summary>Options: house rules, display, card back and table</summary>
       <div class="menu-grid">
         <fieldset class="wide"><legend>House rules &amp; display</legend>
           ${check('opt-forced', s.forcedCapture, 'Must capture', 'a card that can take, must take')}
           ${check('opt-live', s.showLive, 'Show points taken during the hand', 'and which point cards are still out')}
           ${check('opt-points', s.showPoints, 'Point badges on scoring cards')}
           ${check('opt-sort', s.sortHand, 'Sort my hand')}
           ${check('opt-fast', s.fast, 'Fast animations')}
         </fieldset>
         <fieldset><legend>Card back</legend>
           <div class="swatches">${BACKS.map((b) => swatch('back', b.id, s.back === b.id, b.name, `<span class="back-thumb">${backSvg(b.id)}</span>`)).join('')}</div>
         </fieldset>
         <fieldset><legend>Table</legend>
           <div class="swatches">${TABLES.map((t) => swatch('table', t.id, s.table === t.id, t.name, `<span class="felt-thumb felt-${t.id}"></span>`)).join('')}</div>
         </fieldset>
       </div>
     </details>
     <div class="panel-actions">
       <button class="btn primary" id="menu-start" type="button">${inGame ? 'New game' : 'Play'}</button>
       ${inGame ? '<button class="btn" id="menu-resume" type="button">Resume</button>' : ''}
       <button class="btn ghost" id="menu-rules" type="button">How to play</button>
       <button class="btn ghost" id="menu-deck" type="button">See the deck</button>
     </div>`,
    'menu',
  );

  const input = (selector: string) => overlayEl.querySelector<HTMLInputElement>(selector);
  const picked = (name: string) => input(`input[name=${name}]:checked`)?.value;
  /** Save the menu. Game options (players, target, bots, must-capture) only apply to a new game. */
  const read = (): void => {
    settings = {
      ...settings,
      players: Number(picked('players')) as 2 | 4,
      target: Number(picked('target')),
      difficulty: picked('difficulty') as Difficulty,
      forcedCapture: input('#opt-forced')!.checked,
      showLive: input('#opt-live')!.checked,
      showPoints: input('#opt-points')!.checked,
      sortHand: input('#opt-sort')!.checked,
      fast: input('#opt-fast')!.checked,
      back: picked('back') as BackStyle,
      table: picked('table') as TableTheme,
    };
    saveSettings(settings);
    applySettings();
  };
  overlayEl.querySelector('.panel')!.addEventListener('change', read);
  $('menu-start').addEventListener('click', startGame);
  $('menu-resume')?.addEventListener('click', () => {
    overlayEl.hidden = true;
    render();
  });
  $('menu-rules').addEventListener('click', () => showRules(showMenu));
  $('menu-deck').addEventListener('click', showDeck);
}

function showDeck(): void {
  openOverlay(
    `<h2>The deck</h2>
     <p class="lede">Each suit has its own vase-painting style: ♠ terracotta and Greek key, ♣ olive and waves, ♥ wine and dots, ♦ Aegean blue and gold.</p>
     <div class="sheet">${allCardsSheet()}</div>
     <div class="panel-actions"><button class="btn primary" id="deck-close" type="button">Back</button></div>`,
    'deck-panel',
  );
  $('deck-close').addEventListener('click', showMenu);
}

function showRules(onClose?: () => void): void {
  // Describe the game in progress if there is one, otherwise the next game's settings.
  const rules = game && !game.hand.over ? game.rules : rulesFrom(settings);
  openOverlay(
    `<h2>How to play</h2>
     <div class="rules">
       <p><b>Goal:</b> capture cards from the table and score points. First side to ${rules.target} wins.</p>
       <p><b>Deal:</b> everyone gets 4 cards and 4 go face up on the table. When hands run out, 4 more each, none to the table, until the deck is gone.</p>
       <p><b>Your turn:</b> play one card.</p>
       <ul>
         <li><b>A–10</b> take cards of the same rank, or numeral cards that <b>add up</b> to it (A = 1): a 7 takes 4 + 3. You can take several groups at once.</li>
         <li><b>Queen / King</b> take only Queens / Kings.</li>
         <li><b>Jack</b> sweeps the whole table. On an empty table it just sits there.</li>
         <li>Otherwise, <b>lay the card down</b> on the table.${rules.forcedCapture ? ' <i>Must capture</i> is on: a card that can take something has to.' : ''}</li>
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
  );
  $('rules-close').addEventListener('click', () => {
    if (onClose) onClose();
    else if (game) overlayEl.hidden = true;
    else showMenu();
  });
}

// ---------- start ----------

/** Pick a saved game up where it stopped. */
async function resumeGame(saved: Game): Promise<void> {
  gen++;
  game = saved;
  const token = gen;
  const h = saved.hand;
  lastLog = 'Welcome back. Your game was saved.';
  overlayEl.hidden = true;
  if (!h.over) {
    render();
    return void botTurn();
  }
  if (!saved.scored) {
    // Closed during the last play of a hand: finish the hand.
    busy = true;
    await endHand();
    if (token === gen) busy = false;
    return;
  }
  render();
  showHandSummary(scoreHand(h), gameWinner(saved.totals, saved.rules.target));
}

const savedGame = loadSavedGame();
if (new URLSearchParams(location.search).has('deck')) showDeck();
else if (savedGame) void resumeGame(savedGame);
else showMenu();
