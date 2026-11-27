import './style.css';
import {
  type Card,
  type HandState,
  type Rules,
  type SideScore,
  DEFAULT_RULES,
  JACK,
  QUEEN,
  KING,
  bestCapture,
  gameWinner,
  isValidCapture,
  newHand,
  playCard,
  scoreHand,
  sideOf,
} from './engine';
import { chooseMove } from './bot';
import { backSvg, cardSvg, columnSvg, oliveSvg, shortName, cardName } from './art';
import { isMuted, setMuted, sfx } from './audio';

// ---------- settings & persistence ----------

interface Settings {
  players: 2 | 4;
  rules: Rules;
  showCounts: boolean;
  showPoints: boolean;
  fast: boolean;
  muted: boolean;
}

interface Stats {
  played: number;
  won: number;
}

const DEFAULT_SETTINGS: Settings = {
  players: 2,
  rules: { ...DEFAULT_RULES },
  showCounts: false,
  showPoints: true,
  fast: false,
  muted: false,
};

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const v = JSON.parse(raw);
    return { ...fallback, ...v, ...(typeof v === 'object' && 'rules' in v ? { rules: { ...DEFAULT_RULES, ...v.rules } } : {}) };
  } catch {
    return fallback;
  }
}
function save(key: string, v: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* storage unavailable */
  }
}

let settings: Settings = load('pastra.settings', DEFAULT_SETTINGS);
let stats: Stats = load('pastra.stats', { played: 0, won: 0 });
setMuted(settings.muted);

// ---------- game state ----------

type Seat = 'bottom' | 'left' | 'top' | 'right';

interface Game {
  players: 2 | 4;
  rules: Rules;
  totals: [number, number];
  dealer: number;
  handNo: number;
  hand: HandState;
  history: [SideScore, SideScore][];
}

const NAMES_2 = ['You', 'Nikos'];
const NAMES_4 = ['You', 'Nikos', 'Eleni', 'Yiannis'];

let game: Game | null = null;
let busy = false;
let selectedCard: number | null = null;
let selection = new Set<number>();
let lastLog = '';
let banner: { text: string; sub?: string } | null = null;
let anim: { player: number; card: Card; captured: Set<number>; phase: 'arrive' | 'fly' } | null = null;

const names = () => (game?.players === 4 ? NAMES_4 : NAMES_2);
const sideName = (side: number) =>
  game?.players === 4 ? (side === 0 ? 'Us' : 'Them') : names()[side];

function seatOf(player: number): Seat {
  if (!game) return 'bottom';
  if (game.players === 2) return player === 0 ? 'bottom' : 'top';
  return (['bottom', 'left', 'top', 'right'] as Seat[])[player];
}

const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, settings.fast ? ms * 0.45 : ms));

// ---------- DOM skeleton ----------

const app = document.getElementById('app')!;
app.innerHTML = `
  <div class="column col-left" aria-hidden="true">${columnSvg()}</div>
  <div class="column col-right" aria-hidden="true">${columnSvg()}</div>
  <header class="top">
    <div class="brand"><span class="greek">ΠΑΣΤΡΑ</span><span class="latin">Pastra</span></div>
    <div class="scores" id="scores"></div>
    <nav class="nav">
      <button class="icon-btn" id="btn-rules" type="button" title="How to play">?</button>
      <button class="icon-btn" id="btn-mute" type="button" title="Sound"></button>
      <button class="icon-btn" id="btn-menu" type="button" title="Menu">☰</button>
    </nav>
  </header>
  <main class="board" id="board"></main>
  <footer class="controls" id="controls"></footer>
  <div class="overlay" id="overlay" hidden></div>
`;

const $ = (id: string) => document.getElementById(id)!;
const boardEl = $('board');
const controlsEl = $('controls');
const scoresEl = $('scores');
const overlayEl = $('overlay');

$('btn-rules').addEventListener('click', () => showRules());
$('btn-menu').addEventListener('click', () => showMenu());
$('btn-mute').addEventListener('click', () => {
  settings.muted = !settings.muted;
  setMuted(settings.muted);
  save('pastra.settings', settings);
  renderMute();
});
function renderMute() {
  $('btn-mute').textContent = isMuted() ? '🔇' : '🔊';
  $('btn-mute').setAttribute('aria-pressed', String(isMuted()));
}
renderMute();

// ---------- rendering ----------

function cardButton(c: Card, cls = '', attrs = ''): string {
  return `<button type="button" class="card ${cls}" data-id="${c.id}" ${attrs} aria-label="${cardName(c)}">${cardSvg(c, settings.showPoints)}</button>`;
}
function backCard(cls = ''): string {
  return `<div class="card back ${cls}">${backSvg()}</div>`;
}

function render(): void {
  if (!game) return;
  const h = game.hand;
  renderScores();

  const pile = (side: number) => {
    const p = h.piles[side];
    const n = p.cards.length;
    const stack = n ? `<div class="pile-stack">${backCard('pile-card')}${n > 6 ? backCard('pile-card second') : ''}</div>` : '<div class="pile-empty"></div>';
    const laurels = Array.from({ length: p.pastras }, () => '<i class="laurel" title="Pastra"></i>').join('');
    const count = settings.showCounts || h.over ? `<small>${n} cards</small>` : `<small>${n ? 'pile' : 'no cards yet'}</small>`;
    return `<div class="pile pile-${side}">${stack}<div class="pile-info"><b>${sideName(side)}</b>${count}<div class="laurels">${laurels}</div></div></div>`;
  };

  const seats = Array.from({ length: game.players }, (_, p) => p);
  const seatHtml = seats
    .filter((p) => p !== 0)
    .map((p) => {
      const seat = seatOf(p);
      let count = h.hands[p].length;
      if (anim && anim.player === p) count = Math.max(0, count - 1);
      const backs = Array.from({ length: count }, () => backCard('mini')).join('');
      const partner = game!.players === 4 && p === 2;
      const turn = h.turn === p && !h.over ? 'turn' : '';
      return `<div class="seat seat-${seat} ${turn}">
        <div class="nameplate ${partner ? 'partner' : 'opp'}"><b>${names()[p]}</b><small>${partner ? 'partner' : 'opponent'}</small></div>
        <div class="fan fan-${seat}">${backs}</div>
        ${game!.players === 2 ? pile(1) : ''}
      </div>`;
    })
    .join('');

  // Table cards (plus the incoming card during animation).
  const tableCards = h.table
    .map((c) => {
      const sel = selection.has(c.id) && selectedCard !== null ? 'selected' : '';
      const taken = anim?.captured.has(c.id) ? `taken ${anim.phase === 'fly' ? `fly-${seatOf(anim.player)}` : ''}` : '';
      return cardButton(c, `on-table ${sel} ${taken}`);
    })
    .join('');
  const incoming = anim
    ? cardButton(anim.card, `on-table incoming from-${seatOf(anim.player)} ${anim.phase === 'fly' && anim.captured.size ? `taken fly-${seatOf(anim.player)}` : ''}`)
    : '';

  const deck = h.deck.length
    ? `<div class="deck">${backCard('deck-card')}<small>${h.deck.length}</small></div>`
    : `<div class="deck empty"><small>last deal</small></div>`;

  const myHand = h.hands[0]
    .filter((c) => !(anim && anim.player === 0 && anim.card.id === c.id))
    .map((c, i) => {
      const sel = selectedCard === c.id ? 'selected' : '';
      const myTurn = h.turn === 0 && !busy && !h.over ? 'playable' : '';
      return cardButton(c, `in-hand ${sel} ${myTurn}`, `data-key="${i + 1}"`);
    })
    .join('');

  boardEl.className = `board players-${game.players}`;
  boardEl.innerHTML = `
    ${seatHtml}
    <section class="table-wrap">
      <div class="table ${anim ? 'animating' : ''}">
        <div class="table-cards" id="table-cards">${tableCards}${incoming}${
          !h.table.length && !anim ? '<div class="empty-table">the table is clear</div>' : ''
        }</div>
        ${deck}
        ${banner ? `<div class="banner"><b>${banner.text}</b>${banner.sub ? `<small>${banner.sub}</small>` : ''}</div>` : ''}
      </div>
    </section>
    <div class="seat seat-bottom ${h.turn === 0 && !h.over ? 'turn' : ''}">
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
  const lead = t[0] === t[1] ? '' : t[0] > t[1] ? 'lead-0' : 'lead-1';
  scoresEl.innerHTML = `
    <div class="score ${lead === 'lead-0' ? 'lead' : ''}"><small>${sideName(0)}</small><b>${t[0]}</b></div>
    <div class="score-mid"><small>to ${game.rules.target}</small><span>hand ${game.handNo}</span></div>
    <div class="score ${lead === 'lead-1' ? 'lead' : ''}"><small>${sideName(1)}</small><b>${t[1]}</b></div>`;
}

function selectedCardObj(): Card | null {
  if (!game || selectedCard === null) return null;
  return game.hand.hands[0].find((c) => c.id === selectedCard) ?? null;
}

function describeSel(card: Card): { text: string; valid: boolean } {
  const h = game!.hand;
  const sel = h.table.filter((c) => selection.has(c.id));
  if (!sel.length) {
    const best = bestCapture(card, h.table, h.rules);
    return { text: best ? `${shortName(card)} can capture: tap table cards, or lay it down.` : `${shortName(card)} can't capture anything. Lay it down.`, valid: false };
  }
  const valid = isValidCapture(card, h.table, sel, h.rules);
  if (!valid) {
    if (card.rank >= JACK) return { text: `That isn't a legal capture for ${shortName(card)}.`, valid };
    return { text: `Those cards don't split into groups that add up to ${card.rank}.`, valid };
  }
  const clears = sel.length === h.table.length;
  const pastra = clears && card.rank !== JACK;
  return {
    text: `${shortName(card)} takes ${sel.map(shortName).join(' ')}${pastra ? ' · <b class="gold">PASTRA +10</b>' : clears ? ' · sweeps the table' : ''}`,
    valid,
  };
}

function renderControls(): void {
  if (!game) return;
  const h = game.hand;
  let hint = '';
  let canTake = false;
  let canLay = false;
  const card = h.turn === 0 && !busy && !h.over ? selectedCardObj() : null;
  if (h.over) {
    hint = 'Hand over.';
  } else if (h.turn !== 0 || busy) {
    hint = lastLog || `${names()[h.turn]} is thinking…`;
  } else if (!card) {
    hint = lastLog ? `${lastLog}<br><span class="muted">Your turn: pick a card (keys 1–${h.hands[0].length}).</span>` : 'Your turn: pick a card from your hand.';
  } else {
    const d = describeSel(card);
    hint = d.text;
    canTake = d.valid;
    canLay = !(card.rank === JACK && h.table.length > 0);
  }
  const buttons = `
    <button class="btn primary" id="btn-take" type="button" ${canTake ? '' : 'disabled'}>Take <kbd>↵</kbd></button>
    <button class="btn" id="btn-lay" type="button" ${canLay ? '' : 'disabled'} ${card && !canLay ? 'title="A Jack always sweeps the table"' : ''}>Lay down</button>`;
  controlsEl.innerHTML = `<div class="hint">${hint}</div><div class="buttons">${buttons}</div>`;
  $('btn-take')?.addEventListener('click', () => humanPlay(true));
  $('btn-lay')?.addEventListener('click', () => humanPlay(false));
}

// ---------- input ----------

boardEl.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('button.card') as HTMLButtonElement | null;
  if (!btn || !game || busy) return;
  const id = Number(btn.dataset.id);
  const h = game.hand;
  if (h.turn !== 0 || h.over) return;
  if (btn.classList.contains('in-hand')) selectHandCard(id);
  else if (btn.classList.contains('on-table')) toggleTable(id);
});

function selectHandCard(id: number): void {
  const h = game!.hand;
  if (selectedCard === id) {
    // Second tap: do the obvious thing.
    const card = selectedCardObj()!;
    const sel = h.table.filter((c) => selection.has(c.id));
    if (sel.length && isValidCapture(card, h.table, sel, h.rules)) humanPlay(true);
    else if (!(card.rank === JACK && h.table.length)) humanPlay(false);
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
    // Fixed captures: tapping toggles between the full capture and none.
    const best = bestCapture(card, h.table, h.rules);
    selection = selection.size ? new Set() : new Set(best ? best.map((c) => c.id) : []);
  } else {
    if (selection.has(id)) selection.delete(id);
    else selection.add(id);
  }
  render();
}

window.addEventListener('keydown', (e) => {
  if (!game || busy || !overlayEl.hidden) return;
  const h = game.hand;
  if (h.turn !== 0 || h.over) return;
  const n = Number(e.key);
  if (n >= 1 && n <= h.hands[0].length) {
    selectHandCard(h.hands[0][n - 1].id);
  } else if (e.key === 'Enter' && selectedCard !== null) {
    const card = selectedCardObj()!;
    const sel = h.table.filter((c) => selection.has(c.id));
    if (sel.length && isValidCapture(card, h.table, sel, h.rules)) humanPlay(true);
    else if (!(card.rank === JACK && h.table.length)) humanPlay(false);
  } else if (e.key === 'Escape') {
    selectedCard = null;
    selection.clear();
    render();
  } else if (e.key.toLowerCase() === 'l' && selectedCard !== null) {
    const card = selectedCardObj()!;
    if (!(card.rank === JACK && h.table.length)) humanPlay(false);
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

// ---------- flow ----------

async function doMove(player: number, cardId: number, capture: number[] | null): Promise<void> {
  if (!game) return;
  busy = true;
  const h = game.hand;
  const card = h.hands[player].find((c) => c.id === cardId)!;
  anim = { player, card, captured: new Set(capture ?? []), phase: 'arrive' };
  sfx.place();
  render();
  await delay(capture?.length ? 700 : 520);
  if (capture?.length) {
    anim.phase = 'fly';
    sfx.capture();
    render();
    await delay(420);
  }
  anim = null;
  const res = playCard(h, player, cardId, capture);
  const who = names()[player];
  if (res.captured.length) {
    lastLog = `${who === 'You' ? 'You' : who} played ${shortName(res.card)} and took ${res.captured.map(shortName).join(' ')}.`;
  } else {
    lastLog = `${who === 'You' ? 'You' : who} laid down ${shortName(res.card)}.`;
  }
  if (res.pastra) {
    banner = { text: res.pastra === 20 ? 'Double Pastra!' : 'Pastra!', sub: `${sideName(sideOf(player))} +${res.pastra}` };
    lastLog += ` <b class="gold">Pastra +${res.pastra}</b>`;
    sfx.pastra();
    render();
    await delay(1300);
    banner = null;
  }
  if (res.redealt) {
    banner = { text: 'New deal', sub: h.deck.length ? `${h.deck.length} cards left in the deck` : 'last cards of the hand' };
    sfx.deal();
    render();
    await delay(900);
    banner = null;
  }
  busy = false;
  render();
  void tick();
}

async function tick(): Promise<void> {
  if (!game || busy) return;
  const h = game.hand;
  if (h.over) {
    await endHand();
    return;
  }
  if (h.turn !== 0) {
    busy = true;
    render();
    await delay(650 + Math.random() * 450);
    const move = chooseMove(h, h.turn, Math.random);
    busy = false;
    await doMove(h.turn, move.cardId, move.capture);
  }
}

function startGame(): void {
  game = {
    players: settings.players,
    rules: { ...settings.rules },
    totals: [0, 0],
    dealer: settings.players - 1, // so you lead the first hand
    handNo: 0,
    hand: null as unknown as HandState,
    history: [],
  };
  startHand();
}

function startHand(): void {
  if (!game) return;
  game.handNo++;
  game.hand = newHand(game.players, game.dealer, game.rules, Math.random);
  selectedCard = null;
  selection.clear();
  lastLog = game.dealer === 0 ? 'You dealt.' : `${names()[game.dealer]} dealt.`;
  overlayEl.hidden = true;
  sfx.deal();
  render();
  void tick();
}

async function endHand(): Promise<void> {
  if (!game) return;
  const h = game.hand;
  if (h.sweep && h.sweep.cards.length) {
    banner = { text: 'Last cards', sub: `${sideName(h.sweep.side)} take${game.players === 4 || h.sweep.side === 0 ? '' : 's'} the ${h.sweep.cards.length} left on the table` };
    render();
    await delay(1300);
    banner = null;
  }
  const scores = scoreHand(h);
  game.history.push(scores);
  game.totals = [game.totals[0] + scores[0].total, game.totals[1] + scores[1].total];
  render();
  const winner = gameWinner(game.totals, game.rules.target);
  showHandSummary(scores, winner);
}

// ---------- overlays ----------

function openOverlay(html: string, cls = ''): void {
  overlayEl.innerHTML = `<div class="panel ${cls}">${html}</div>`;
  overlayEl.hidden = false;
}

function row(label: string, a: number | string, b: number | string, note = ''): string {
  return `<tr><th>${label}${note ? `<small>${note}</small>` : ''}</th><td>${a}</td><td>${b}</td></tr>`;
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
        ${row('Pastras', `${pts(a.pastraPoints)} <small>×${a.pastras}</small>`, `${pts(b.pastraPoints)} <small>×${b.pastras}</small>`, '10 each')}
      </tbody>
      <tfoot>
        <tr class="hand-total"><th>This hand</th><td>${a.total}</td><td>${b.total}</td></tr>
        <tr class="game-total"><th>Game</th><td>${g.totals[0]}</td><td>${g.totals[1]}</td></tr>
      </tfoot>
    </table>`;
  if (winner !== null) {
    const youWon = winner === 0;
    stats.played++;
    if (youWon) stats.won++;
    save('pastra.stats', stats);
    youWon ? sfx.win() : sfx.lose();
    openOverlay(
      `<div class="olive">${oliveSvg()}</div>
       <h2>${youWon ? (g.players === 4 ? 'Your team wins!' : 'You win!') : `${sideName(1)} win${g.players === 4 ? '' : 's'}.`}</h2>
       <p class="lede">${g.totals[0]} – ${g.totals[1]} after ${g.handNo} hand${g.handNo > 1 ? 's' : ''}. Record: ${stats.won} won of ${stats.played}.</p>
       ${table}
       <div class="panel-actions"><button class="btn primary" id="ov-again" type="button">Play again</button><button class="btn" id="ov-menu" type="button">Menu</button></div>`,
      'summary',
    );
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
    const next = () => {
      g.dealer = (g.dealer + 1) % g.players;
      startHand();
    };
    $('ov-next').addEventListener('click', next);
    $('ov-next').focus();
  }
}

function showMenu(first = false): void {
  const s = settings;
  const inGame = game && !game.hand.over;
  openOverlay(
    `<div class="title-art">
       <div class="title-cards">${cardSvg({ id: -1, rank: JACK, suit: 'S' }, false)}${cardSvg({ id: -2, rank: 10, suit: 'D' }, false)}${cardSvg({ id: -3, rank: KING, suit: 'H' }, false)}</div>
       <h1><span class="greek">ΠΑΣΤΡΑ</span><span>Pastra</span></h1>
       <p class="lede">The Greek fishing card game. Match cards to capture them, sweep the table with a Jack, and clear it for a <b>pastra</b>.</p>
     </div>
     <div class="menu-grid">
       <fieldset><legend>Players</legend>
         <label class="choice"><input type="radio" name="players" value="2" ${s.players === 2 ? 'checked' : ''}><span><b>1 vs 1</b><small>you against Nikos</small></span></label>
         <label class="choice"><input type="radio" name="players" value="4" ${s.players === 4 ? 'checked' : ''}><span><b>2 vs 2</b><small>you and Eleni against two bots</small></span></label>
       </fieldset>
       <fieldset><legend>Play to</legend>
         <label class="choice"><input type="radio" name="target" value="100" ${s.rules.target === 100 ? 'checked' : ''}><span><b>100</b><small>full game</small></span></label>
         <label class="choice"><input type="radio" name="target" value="51" ${s.rules.target === 51 ? 'checked' : ''}><span><b>51</b><small>quick game</small></span></label>
       </fieldset>
       <fieldset class="wide"><legend>House rules</legend>
         <label class="toggle"><input type="checkbox" id="opt-sums" ${s.rules.sums ? 'checked' : ''}><span>Capture by adding up <small>a 7 takes 4 + 3 (standard)</small></span></label>
         <label class="toggle"><input type="checkbox" id="opt-jj" ${s.rules.jackPastra20 ? 'checked' : ''}><span>Jack on a lone Jack = double pastra <small>+20 (Egyptian / Xeri style)</small></span></label>
         <label class="toggle"><input type="checkbox" id="opt-points" ${s.showPoints ? 'checked' : ''}><span>Show point badges on scoring cards</span></label>
         <label class="toggle"><input type="checkbox" id="opt-counts" ${s.showCounts ? 'checked' : ''}><span>Show captured card counts <small>(normally hidden)</small></span></label>
         <label class="toggle"><input type="checkbox" id="opt-fast" ${s.fast ? 'checked' : ''}><span>Fast animations</span></label>
       </fieldset>
     </div>
     <div class="panel-actions">
       <button class="btn primary" id="menu-start" type="button">${inGame ? 'New game' : 'Play'}</button>
       ${inGame ? '<button class="btn" id="menu-resume" type="button">Resume</button>' : ''}
       <button class="btn ghost" id="menu-rules" type="button">How to play</button>
     </div>
     <p class="credit">Bot difficulty: medium. ${stats.played ? `Record: ${stats.won} won of ${stats.played}.` : ''}</p>`,
    'menu',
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
  $('menu-rules').addEventListener('click', () => showRules(() => showMenu(first)));
}

function readMenu(cosmeticOnly = false): void {
  const q = (sel: string) => overlayEl.querySelector(sel) as HTMLInputElement | null;
  const players = Number((q('input[name=players]:checked')?.value ?? '2')) as 2 | 4;
  const target = Number(q('input[name=target]:checked')?.value ?? '100');
  settings = {
    ...settings,
    players: cosmeticOnly ? settings.players : players,
    rules: cosmeticOnly
      ? settings.rules
      : { sums: !!q('#opt-sums')?.checked, jackPastra20: !!q('#opt-jj')?.checked, target },
    showPoints: !!q('#opt-points')?.checked,
    showCounts: !!q('#opt-counts')?.checked,
    fast: !!q('#opt-fast')?.checked,
  };
  save('pastra.settings', settings);
}

function showRules(onClose?: () => void): void {
  openOverlay(
    `<h2>How to play</h2>
     <div class="rules">
       <p><b>Goal:</b> capture cards from the table and score points. First side to ${settings.rules.target} wins.</p>
       <p><b>Deal:</b> everyone gets 4 cards and 4 go face up on the table. When hands run out, 4 more each, none to the table, until the deck is gone.</p>
       <p><b>Your turn:</b> play one card.</p>
       <ul>
         <li><b>A–10</b> take cards of the same rank${settings.rules.sums ? ', or numeral cards that <b>add up</b> to it (A = 1): a 7 takes 4 + 3. You can take several groups at once.' : '.'}</li>
         <li><b>Queen / King</b> take only Queens / Kings.</li>
         <li><b>Jack</b> sweeps the whole table. On an empty table it just sits there.</li>
         <li>Or <b>lay the card down</b> on the table.</li>
       </ul>
       <p><b>Pastra:</b> clear the table with any card except a Jack: <b>+10</b>.${settings.rules.jackPastra20 ? ' A Jack taking a lone Jack is a double pastra: <b>+20</b>.' : ' A Jack sweep is never a pastra.'}</p>
       <p><b>End of hand:</b> cards still on the table go to whoever captured last.</p>
       <table class="score-table mini">
         <tbody>
           ${row('Most cards (27+)', 3, '')}
           ${row('10♦', 3, '')}
           ${row('2♣', 2, '')}
           ${row('Each Ace', 1, '')}
           ${row('Each Jack', 1, '')}
           ${row('Each pastra', 10, '')}
         </tbody>
       </table>
       <p class="muted"><b>Controls:</b> tap a card in your hand. The best capture is pre-selected; tap table cards to change it. Tap the card again (or press Enter) to play. Keys 1–4 pick cards, L lays down, Esc cancels.</p>
     </div>
     <div class="panel-actions"><button class="btn primary" id="rules-close" type="button">Got it</button></div>`,
    'rules-panel',
  );
  $('rules-close').addEventListener('click', () => {
    if (onClose) onClose();
    else overlayEl.hidden = !game ? false : true;
    if (!onClose && !game) showMenu(true);
  });
}

window.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !overlayEl.hidden) {
    const next = document.getElementById('ov-next');
    if (next) {
      e.preventDefault();
      next.click();
    }
  }
});

// ---------- boot ----------

showMenu(true);
