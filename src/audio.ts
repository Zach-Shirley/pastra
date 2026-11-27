// Tiny synthesized sounds: card snap, capture, pastra lyre flourish.

let ctx: AudioContext | null = null;
let muted = false;

export function setMuted(m: boolean): void {
  muted = m;
}
export function isMuted(): boolean {
  return muted;
}

function ac(): AudioContext | null {
  if (muted) return null;
  try {
    if (!ctx) ctx = new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function snap(at = 0, gain = 0.18): void {
  const a = ac();
  if (!a) return;
  const len = Math.floor(a.sampleRate * 0.05);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = 2400;
  const g = a.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(a.destination);
  src.start(a.currentTime + at);
}

function pluck(freq: number, at: number, dur = 0.9, gain = 0.12): void {
  const a = ac();
  if (!a) return;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = 'triangle';
  o.frequency.value = freq;
  const t = a.currentTime + at;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur);
}

export const sfx = {
  place: () => snap(),
  capture: () => {
    snap(0, 0.16);
    snap(0.07, 0.12);
  },
  pastra: () => {
    // D Dorian-ish arpeggio on a "lyre".
    [293.66, 349.23, 440, 523.25, 587.33].forEach((f, i) => pluck(f, i * 0.08, 1.1));
  },
  deal: () => {
    for (let i = 0; i < 4; i++) snap(i * 0.06, 0.08);
  },
  win: () => {
    [392, 493.88, 587.33, 783.99].forEach((f, i) => pluck(f, i * 0.12, 1.4, 0.14));
  },
  lose: () => {
    [392, 349.23, 293.66].forEach((f, i) => pluck(f, i * 0.16, 1.2, 0.1));
  },
};
