// The phone's end of `/api/live`, which says only that something changed (WP-5
// section 4). A stream is open only while the app is seen and signed in, so that
// it costs no battery in the background. Without one the app syncs as usual.

const FIRST_PAUSE = 2 * 1000;
const MOST_PAUSE = 60 * 1000;

export interface LiveEvents {
  opened(): void;
  changed(): void;
  /** Once, also where the stream never opened. */
  ended(): void;
}

/** Opens one stream; the result closes it. */
export type Listen = (events: LiveEvents) => () => void;

export const eventStream =
  (url = '/api/live', Source: typeof EventSource = EventSource): Listen =>
  (events) => {
    const source = new Source(url);
    source.onopen = () => events.opened();
    source.onmessage = () => events.changed();
    // Also where the browser would try again by itself: the pauses are ours.
    source.onerror = () => {
      source.close();
      events.ended();
    };
    return () => source.close();
  };

/** `changed` asks for a sync. */
export function createLive(listen: Listen, wanted: () => boolean, changed: () => void) {
  /** The stream that counts; what an earlier one still says is not heard. */
  let current: { close: () => void } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pause = FIRST_PAUSE;

  function stop(): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    const stream = current;
    current = null;
    stream?.close();
  }

  function open(): void {
    const stream = { close: () => {} };
    let since: number | null = null;
    current = stream;
    stream.close = listen({
      opened() {
        if (current !== stream) return;
        since = performance.now();
        // What changed while there was no stream.
        changed();
      },
      changed() {
        if (current === stream) changed();
      },
      ended() {
        if (current !== stream) return;
        current = null;
        // One that lasted was fine; a server that ends each at once is left alone.
        if (since !== null && performance.now() - since >= MOST_PAUSE) pause = FIRST_PAUSE;
        timer = setTimeout(() => {
          timer = null;
          check();
        }, pause);
        pause = Math.min(pause * 2, MOST_PAUSE);
        // It may have been the session that ended: a sync tells.
        if (since !== null) changed();
      },
    });
  }

  /** Opens or closes the stream, as is wanted now. */
  function check(): void {
    if (!wanted()) {
      stop();
      pause = FIRST_PAUSE;
    } else if (current === null && timer === null) open();
  }

  return {
    check,
    /** As `check`, without waiting out a pause: the app is seen again, or online. */
    retry(): void {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      pause = FIRST_PAUSE;
      check();
    },
    stop,
  };
}
