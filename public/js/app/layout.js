// Which layout the app is in: the phone one (one column, tabs at the bottom) or the laptop one (a sidebar and two
// panes, docs/superpowers/specs/2026-12-13-responsive-layout-design.md). CSS does the styling; the views need to
// know only where the day card and a customer's detail go. No DOM: window.matchMedia arrives as a parameter.

/** The laptop layout starts here (the same width as the @media rules in styles.css). */
export const WIDE_QUERY = '(min-width: 1024px)';

/**
 * @param {{ matchMedia?: (query: string) => any }} [deps]
 * @returns {{ wide: () => boolean, onChange: (fn: (wide: boolean) => void) => void }}
 */
export function createLayout({ matchMedia } = {}) {
  const mql = typeof matchMedia === 'function' ? matchMedia(WIDE_QUERY) : null;
  const wide = () => Boolean(mql && mql.matches);
  return {
    wide,
    onChange(fn) {
      if (!mql) return;
      const handler = () => fn(wide());
      if (typeof mql.addEventListener === 'function') mql.addEventListener('change', handler);
      else if (typeof mql.addListener === 'function') mql.addListener(handler); // Safari before 14
    },
  };
}
