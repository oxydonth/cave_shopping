// A second tap in the same place must not hit what has just appeared or changed there:
// "Use this week" becomes "Replace", a sheet opens under the finger, a row moves. Such a
// click is swallowed, links and sheets included. Installed once, around the whole app.

/** Two taps this close in time and place count only on the same, unchanged control. */
export const TAP_MS = 500;
export const TAP_PX = 40;

const CONTROL = 'button, a[href], summary, input, select, textarea';

/** What a tap on `control` does, as far as the control itself shows it. */
function meaning(control: Element): string {
  const input = control instanceof HTMLLabelElement ? control.control : control;
  return JSON.stringify([
    location.hash,
    control.textContent,
    control.getAttribute('aria-label'),
    control.getAttribute('href'),
    control.getAttribute('aria-expanded'),
    control.getAttribute('aria-pressed'),
    control.parentElement instanceof HTMLDetailsElement && control.parentElement.open,
    input instanceof HTMLInputElement && input.checked,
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
  const onClick = (event: MouseEvent) => {
    const target = event.target as Element;
    const passed = target === passedOn;
    passedOn = null;
    // No finger: the keyboard, a screen reader, a script, or a label passing the click on.
    if (passed || event.detail === 0) return;
    // A field and its label are one control.
    const control = target.closest('label') ?? target.closest(CONTROL) ?? target;
    const tap = {
      at: performance.now(),
      x: event.clientX,
      y: event.clientY,
      control,
      meaning: meaning(control),
    };
    if (
      last &&
      tap.at - last.at < TAP_MS &&
      Math.hypot(tap.x - last.x, tap.y - last.y) <= TAP_PX &&
      (tap.control !== last.control || tap.meaning !== last.meaning)
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    last = tap;
    if (control instanceof HTMLLabelElement && target !== control.control) passedOn = control.control;
  };
  // In the capture phase of the window: ahead of every handler and of the browser's own.
  on.addEventListener('click', onClick, true);
  return () => on.removeEventListener('click', onClick, true);
}
