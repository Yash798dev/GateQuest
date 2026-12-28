/**
 * TEMPORARY diagnostics for "the page scrolls but nothing responds to taps". Remove once production has been quiet.
 *
 * Off unless switched on: open any page with ?diag=1 (?diag=0 switches it off). The log stays on the device,
 * in localStorage under "gq-diag-log", so it survives the refresh that unfreezes the page. To read it, open
 * ?diag=show. Nothing is sent anywhere, and no typed text or page content is recorded.
 */
const FLAG = 'gq-diag';
const LOG = 'gq-diag-log';
const KEEP = 80;

function describe(el: Element | null): string {
  if (!el) return 'none';
  const id = el.id ? `#${el.id}` : el.getAttribute('data-testid') ? `[${el.getAttribute('data-testid')}]` : '';
  const classes = typeof el.className === 'string' ? el.className.split(/\s+/).slice(0, 4).join('.') : '';
  return `${el.tagName.toLowerCase()}${id}${classes ? `.${classes}` : ''}`;
}

/** The outermost fixed layer under the tap that fills the screen, whether or not it can be seen. */
function coveringLayer(el: Element | null): string | null {
  let found: string | null = null;
  for (; el && el !== document.body; el = el.parentElement) {
    const rect = el.getBoundingClientRect();
    if (getComputedStyle(el).position === 'fixed' && rect.width >= innerWidth - 1 && rect.height >= innerHeight - 1) {
      found = describe(el);
    }
  }
  return found;
}

export function startClickDiagnostics() {
  try {
    const wanted = new URLSearchParams(location.search).get('diag');
    if (wanted === '1') localStorage.setItem(FLAG, '1');
    if (wanted === '0') localStorage.removeItem(FLAG);
    if (wanted === 'show') {
      window.alert((JSON.parse(localStorage.getItem(LOG) ?? '[]') as string[]).slice(-25).join('\n') || 'No entries yet');
    }
    if (localStorage.getItem(FLAG) !== '1') return;
  } catch {
    return; // storage blocked: diagnostics are optional
  }

  const write = (entry: string) => {
    const line = `${new Date().toISOString().slice(11, 23)} ${location.pathname} ${entry}`;
    console.info('[diag]', line);
    try {
      const lines = JSON.parse(localStorage.getItem(LOG) ?? '[]') as string[];
      localStorage.setItem(LOG, JSON.stringify([...lines, line].slice(-KEEP)));
    } catch {
      /* full or blocked */
    }
  };

  // A touch that never becomes a click, or whose click never reaches the window again, shows where it was lost.
  document.addEventListener(
    'pointerdown',
    (e) => {
      const top = document.elementFromPoint(e.clientX, e.clientY);
      const cover = coveringLayer(top);
      const busy = document.querySelectorAll('button:disabled, .animate-spin').length;
      write(`down ${describe(top)}${cover ? ` COVERED-BY ${cover}` : ''}${busy ? ` busy=${busy}` : ''}`);
    },
    true
  );
  document.addEventListener('click', (e) => write(`click@document ${describe(e.target as Element)}`), true);
  window.addEventListener('click', (e) => write(`click@end ${describe(e.target as Element)} prevented=${e.defaultPrevented}`));
  window.addEventListener('error', (e) => write(`error ${e.message}`));
  window.addEventListener('unhandledrejection', (e) => write(`rejection ${String(e.reason?.message ?? e.reason).slice(0, 200)}`));
  write('diagnostics on');
}
