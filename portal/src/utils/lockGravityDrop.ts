/**
 * Cinematic gravity-drop animation when locking the workstation session
 * (either via the Lock Session button or inactivity auto-lock timeout).
 *
 * Uses GPU-composited Web Animations API (transform + opacity only) so every
 * visible card, KPI tile, chart, and table cascades downward smoothly at 60fps
 * without React re-renders or layout thrash, then springs cleanly back on unlock.
 */

let activeAnimations: Animation[] = [];

function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/** Collect visible leaf cards, KPI tiles, charts, sections, and table blocks inside `<main>`. */
function collectDropTargets(): HTMLElement[] {
  const root = document.querySelector('main') || document.querySelector('.apple-tab-panel');
  if (!root) return [];

  const vh = window.innerHeight || 900;
  const vw = window.innerWidth || 1280;

  // Candidate selectors covering Dashboard cards, KPI cards, charts, review tables, headers, and panels.
  const selector = [
    '[data-testid="kpi-summary-cards"] > *',
    '.grid > div',
    '.grid > button',
    '.grid > article',
    '.grid > section',
    'section',
    'article',
    'table',
  ].join(',');

  const raw = Array.from(root.querySelectorAll<HTMLElement>(selector));
  const visible = raw.filter((el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 60 || r.height < 44) return false;
    if (r.bottom < -40 || r.top > vh + 120) return false;
    if (r.right < 0 || r.left > vw) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    return true;
  });

  // Prefer finer-grained cards over a giant wrapper section that contains multiple cards.
  // If an element contains 2+ other visible candidates, skip the wrapper so its inner cards fall individually!
  const visibleSet = new Set(visible);
  const filtered: HTMLElement[] = [];

  for (const el of visible) {
    let childCandidateCount = 0;
    for (const other of visible) {
      if (other !== el && el.contains(other)) {
        childCandidateCount++;
        if (childCandidateCount >= 2) break;
      }
    }
    if (childCandidateCount >= 2) continue;
    filtered.push(el);
  }

  // Deduplicate: if both a card and a single child inside it survived, keep only the outermost card.
  const finalTargets = filtered.filter((el) => {
    let p = el.parentElement;
    while (p && p !== root) {
      if (visibleSet.has(p) && filtered.includes(p)) return false;
      p = p.parentElement;
    }
    return true;
  });

  // Fallback: if nothing matched (e.g. a very minimal view), drop direct children of the active panel.
  if (finalTargets.length === 0) {
    const panel = root.querySelector<HTMLElement>('.apple-tab-panel') || (root as HTMLElement);
    return Array.from(panel.children).filter((c): c is HTMLElement => c instanceof HTMLElement);
  }

  // Sort bottom-to-top so lower cards give way first and upper cards cascade naturally behind them.
  return finalTargets.sort((a, b) => {
    const ra = a.getBoundingClientRect();
    const rb = b.getBoundingClientRect();
    const rowDiff = rb.top - ra.top;
    if (Math.abs(rowDiff) > 40) return rowDiff;
    return ra.left - rb.left;
  });
}

/**
 * Plays the staggered gravity-drop animation on all visible workspace cards/graphs/tables.
 * Returns the delay (ms) until the lock modal should appear.
 */
export function playLockGravityDrop(): number {
  resetLockGravityDrop(false);
  if (prefersReducedMotion() || typeof Element === 'undefined' || !Element.prototype.animate) {
    return 0;
  }

  const targets = collectDropTargets();
  if (targets.length === 0) return 0;

  const vh = window.innerHeight || 900;
  const maxStagger = 240;
  const stepDelay = targets.length > 1 ? Math.min(34, maxStagger / (targets.length - 1)) : 0;

  targets.forEach((el, idx) => {
    const rect = el.getBoundingClientRect();
    const dropDistance = Math.max(vh - rect.top + 140, 420);
    // Deterministic natural scatter per card so each card tilts & drifts slightly differently
    const seed = ((idx * 37 + Math.round(rect.left)) % 19) - 9; // -9..+9
    const tiltDeg = (seed === 0 ? 4 : seed) * 1.05; // ~ -9.5deg .. +9.5deg
    const driftX = seed * 3.2; // ~ -29px .. +29px
    const delay = Math.round(idx * stepDelay);
    const duration = 520 + ((idx * 29) % 140); // 520..660ms

    el.style.willChange = 'transform, opacity';

    const anim = el.animate(
      [
        {
          transform: 'translate3d(0, 0, 0) rotate(0deg) scale(1)',
          opacity: 1,
          offset: 0,
        },
        {
          transform: `translate3d(${(driftX * 0.14).toFixed(1)}px, -5px, 0) rotate(${(tiltDeg * 0.24).toFixed(1)}deg) scale(0.992)`,
          opacity: 1,
          offset: 0.14,
        },
        {
          transform: `translate3d(${driftX.toFixed(1)}px, ${dropDistance.toFixed(0)}px, 0) rotate(${tiltDeg.toFixed(1)}deg) scale(0.92)`,
          opacity: 0,
          offset: 1,
        },
      ],
      {
        duration,
        delay,
        easing: 'cubic-bezier(0.55, 0.055, 0.675, 0.19)',
        fill: 'forwards',
      }
    );

    activeAnimations.push(anim);
  });

  // Return timing right as the cascade clears the viewport so SessionLockModal glides in seamlessly
  return Math.min(640, Math.round(maxStagger + 380));
}

/**
 * Restores all dropped elements cleanly (with an optional soft spring-back fade when unlocking).
 */
export function resetLockGravityDrop(animateBack = true): void {
  const prev = activeAnimations;
  activeAnimations = [];

  const elements = new Set<HTMLElement>();
  for (const anim of prev) {
    const target = (anim.effect as KeyframeEffect | null)?.target;
    if (target instanceof HTMLElement) elements.add(target);
    try {
      anim.cancel();
    } catch {
      // ignore
    }
  }

  if (!animateBack || prefersReducedMotion() || elements.size === 0) {
    elements.forEach((el) => {
      el.style.willChange = '';
    });
    return;
  }

  let idx = 0;
  elements.forEach((el) => {
    const delay = Math.min(180, idx * 18);
    idx++;
    try {
      const back = el.animate(
        [
          { transform: 'translate3d(0, 14px, 0) scale(0.985)', opacity: 0 },
          { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 },
        ],
        {
          duration: 280,
          delay,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          fill: 'backwards',
        }
      );
      back.onfinish = () => {
        el.style.willChange = '';
      };
      back.oncancel = () => {
        el.style.willChange = '';
      };
    } catch {
      el.style.willChange = '';
    }
  });
}
