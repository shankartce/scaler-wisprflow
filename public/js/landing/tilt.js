// The landing hero's counter (khata + phone) leans a few degrees towards a desktop pointer. It only sets two CSS
// variables (--rx, --ry); landing.css does the 3D. Touch screens and reduced motion get no tilt at all.

export const MAX_TILT = 6;

/**
 * @param {{ el: any, win: { matchMedia: (q: string) => { matches: boolean } } }} deps
 * @returns {boolean} whether the tilt is on
 */
export function createTilt({ el, win }) {
  if (!el || !win.matchMedia('(hover: hover) and (pointer: fine)').matches) return false;
  if (win.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  const deg = (v) => `${+(Math.max(-1, Math.min(1, v)) * MAX_TILT).toFixed(1)}deg`;
  el.addEventListener('pointermove', (/** @type {PointerEvent} */ e) => {
    const r = el.getBoundingClientRect();
    el.style.setProperty('--rx', deg((0.5 - (e.clientY - r.top) / r.height) * 2));
    el.style.setProperty('--ry', deg(((e.clientX - r.left) / r.width - 0.5) * 2));
  });
  el.addEventListener('pointerleave', () => { el.style.removeProperty('--rx'); el.style.removeProperty('--ry'); });
  return true;
}
