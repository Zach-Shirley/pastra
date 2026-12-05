// Saved preferences and win records (localStorage).

import { DEFAULT_RULES, type Rules } from './engine';
import { DIFFICULTIES, type Difficulty } from './bot';
import { BACKS, type BackStyle } from './art';

export type TableTheme = 'aegean' | 'olive' | 'wine' | 'marble';
export const TABLES: { id: TableTheme; name: string }[] = [
  { id: 'aegean', name: 'Aegean' },
  { id: 'olive', name: 'Olive grove' },
  { id: 'wine', name: 'Wine dark' },
  { id: 'marble', name: 'Marble' },
];

export interface Settings {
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
  target: DEFAULT_RULES.target,
  forcedCapture: DEFAULT_RULES.forcedCapture,
  difficulty: 'medium',
  showLive: true,
  showPoints: true,
  sortHand: true,
  fast: false,
  muted: false,
  back: 'amphora',
  table: 'aegean',
};

export type Stats = Record<Difficulty, { played: number; won: number }>;
const EMPTY_STATS = Object.fromEntries(DIFFICULTIES.map((d) => [d, { played: 0, won: 0 }])) as Stats;

/** Read a saved object, keeping only keys that still exist and still have the right type. */
function load<T extends object>(key: string, fallback: T): T {
  const out = structuredClone(fallback) as Record<string, unknown>;
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (saved && typeof saved === 'object') {
      for (const k of Object.keys(out)) if (typeof saved[k] === typeof out[k]) out[k] = saved[k];
    }
  } catch {
    /* storage unavailable or corrupt: use the defaults */
  }
  return out as T;
}

function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable */
  }
}

export function loadSettings(): Settings {
  const s = load('pastra.settings.v2', DEFAULT_SETTINGS);
  // Saved values can be stale or hand-edited: fall back to the default for anything out of range.
  const d = DEFAULT_SETTINGS;
  if (!DIFFICULTIES.includes(s.difficulty)) s.difficulty = d.difficulty;
  if (s.players !== 2 && s.players !== 4) s.players = d.players;
  if (s.target !== 100 && s.target !== 51) s.target = d.target;
  if (!TABLES.some((t) => t.id === s.table)) s.table = d.table;
  if (!BACKS.some((b) => b.id === s.back)) s.back = d.back;
  return s;
}
export const saveSettings = (s: Settings): void => save('pastra.settings.v2', s);
export const loadStats = (): Stats => load('pastra.stats.v2', EMPTY_STATS);
export const saveStats = (s: Stats): void => save('pastra.stats.v2', s);
export const rulesFrom = (s: Settings): Rules => ({ forcedCapture: s.forcedCapture, target: s.target });
