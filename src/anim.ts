// Card flights and the pastra leaf burst. Everything is drawn in one fixed
// layer above the board, so the board itself can be re-rendered freely.

let layer: HTMLElement;
export function initFx(el: HTMLElement): void {
  layer = el;
}

/** An element's box as an upright card (fanned side cards are rotated 90°). */
export function cardRect(el: Element): DOMRect {
  const r = el.getBoundingClientRect();
  if (r.width <= r.height) return r;
  return new DOMRect(r.left + (r.width - r.height) / 2, r.top + (r.height - r.width) / 2, r.height, r.width);
}

export interface FlyOptions {
  ms: number;
  delay?: number;
  /** Degrees to turn while flying (90 for cards landing in a side fan). */
  rotate?: number;
  /** Shrink away at the end (cards going into a captured pile). */
  vanish?: boolean;
}

/** Fly a card drawn from `html` between two boxes. Resolves when it lands. */
export function fly(html: string, from: DOMRect, to: DOMRect, o: FlyOptions): Promise<void> {
  return new Promise((resolve) => {
    const el = document.createElement('div');
    el.className = 'card flyer';
    el.innerHTML = html;
    Object.assign(el.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
    layer.appendChild(el);
    const dx = to.left + to.width / 2 - (from.left + from.width / 2);
    const dy = to.top + to.height / 2 - (from.top + from.height / 2);
    const scale = (to.width / from.width) * (o.vanish ? 0.6 : 1);
    el.animate(
      [
        { transform: 'none', opacity: 1 },
        { transform: `translate(${dx}px, ${dy}px) scale(${scale}) rotate(${o.rotate ?? 0}deg)`, opacity: o.vanish ? 0.3 : 1 },
      ],
      { duration: o.ms, delay: o.delay ?? 0, easing: 'cubic-bezier(.25, .8, .3, 1)', fill: 'both' },
    );
    // A timer, not the animation's own event: animations pause in background tabs.
    setTimeout(() => {
      el.remove();
      resolve();
    }, o.ms + (o.delay ?? 0));
  });
}

/** Olive leaves bursting from the middle of `around`. */
export function burst(around: Element | null): void {
  if (!around) return;
  const r = around.getBoundingClientRect();
  for (let i = 0; i < 22; i++) {
    const leaf = document.createElement('i');
    leaf.className = `leaf ${i % 3 === 0 ? 'gold' : ''}`;
    const angle = (i / 22) * Math.PI * 2 + Math.random() * 0.3;
    const dist = 140 + Math.random() * 160;
    leaf.style.left = `${r.left + r.width / 2}px`;
    leaf.style.top = `${r.top + Math.min(r.height / 2, 260)}px`;
    leaf.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
    leaf.style.setProperty('--dy', `${Math.sin(angle) * dist * 0.7}px`);
    leaf.style.setProperty('--rot', `${Math.random() * 720 - 360}deg`);
    layer.appendChild(leaf);
    setTimeout(() => leaf.remove(), 1400);
  }
}
