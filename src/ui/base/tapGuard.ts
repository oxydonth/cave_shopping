// A second tap in the same place must not hit what has just appeared or changed there:
// "Use this week" becomes "Replace", a sheet opens under the finger, a row moves. Such a
// click is swallowed, links and sheets included. So is one on what has just appeared by
// itself: a plan that took long, news of the other phone. Installed once, around the app.

/** Two taps this close in time and place count only on the same, unchanged control. */
export const TAP_MS = 500;
export const TAP_PX = 40;

const CONTROL = 'button, a[href], summary, input, select, textarea';

/**
 * What a tap on `control` does, as far as the control itself shows it. Not whether a
 * box is ticked: a second tap takes the tick back, on purpose or not.
 */
function meaning(control: Element): string {
  return JSON.stringify([
    location.hash,
    control.textContent,
    control.getAttribute('aria-label'),
    control.getAttribute('href'),
    control.getAttribute('aria-expanded'),
    control.getAttribute('aria-pressed'),
    control.parentElement instanceof HTMLDetailsElement && control.parentElement.open,
  ]);
}

interface Tap {
  at: number;
  x: number;
  y: number;
  control: Element;
  meaning: string;
}

export function installTapGuard(on: Window = window): () => void {
  let last: Tap | null = null;
  // The click a label passes on to its field, right after its own.
  let passedOn: Element | null = null;
  // When the user last did something, and when what came by itself came.
  let acted: number | null = null;
  const born = new WeakMap<Element, number>();
  const act = () => {
    acted = performance.now();
  };
  const note = (changes: MutationRecord[]) => {
    const at = performance.now();
    // The first page of all, and what follows a tap or a key at once, was asked for.
    if (acted === null || at - acted < TAP_MS) return;
    for (const { addedNodes } of changes)
      for (const node of addedNodes) if (node instanceof Element) born.set(node, at);
  };
  const observer = new MutationObserver(note);
  observer.observe(on.document.body, { childList: true, subtree: true });
  const justAppeared = (target: Element) => {
    note(observer.takeRecords());
    const now = performance.now();
    for (let element: Element | null = target; element; element = element.parentElement)
      if (now - (born.get(element) ?? -Infinity) < TAP_MS) return true;
    return false;
  };
  const onClick = (event: MouseEvent) => {
    const target = event.target as Element;
    const passed = target === passedOn;
    passedOn = null;
    // No finger: the keyboard, a screen reader, a script, or a label passing the click on.
    if (passed || event.detail === 0) return act();
    // A field and its label are one control.
    const control = target.closest('label') ?? target.closest(CONTROL) ?? target;
    const tap = {
      at: performance.now(),
      x: event.clientX,
      y: event.clientY,
      control,
      meaning: meaning(control),
    };
    const moved =
      last &&
      tap.at - last.at < TAP_MS &&
      Math.hypot(tap.x - last.x, tap.y - last.y) <= TAP_PX &&
      (tap.control !== last.control || tap.meaning !== last.meaning);
    if (moved || justAppeared(target)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    last = tap;
    act();
    if (control instanceof HTMLLabelElement && target !== control.control) passedOn = control.control;
  };
  // In the capture phase of the window: ahead of every handler and of the browser's own.
  on.addEventListener('click', onClick, true);
  // Typing and "Back" bring things up as well.
  const others = ['keydown', 'input', 'popstate'];
  for (const type of others) on.addEventListener(type, act, true);
  return () => {
    observer.disconnect();
    on.removeEventListener('click', onClick, true);
    for (const type of others) on.removeEventListener(type, act, true);
  };
}
