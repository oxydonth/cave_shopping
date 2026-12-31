// `/api/live`: a stream that says only that something changed (WP-5 section 4).
// The phone then pulls, so that a lost signal costs nothing. One connection to the
// database listens for all streams, and before a signal each stream is asked who
// it is: a session that has ended gets no more. Each is asked on its own, so that
// one slow answer holds up no other. A wipe keeps the streams: accounts and
// sessions stay, and its signal makes each phone pull and learn of it.
import type { ServerResponse } from 'node:http';
import type { Database } from './database.ts';
import { Busy } from './password.ts';

/** Where the database says what changed. */
const CHANNEL = 'caveshop';
/** How often each stream's session is asked after, and a line is sent. */
export const LIVE_EVERY = 25 * 1000;
/** A stream not answered for in this time ends: a sign-out is to end it within a second. */
export const ASK_LIMIT = 800;
/** Streams at once: of one network account, where the oldest makes way, and in all. */
export const LIVE_EACH = 4;
export const LIVE_ALL = 8;
/** More than this not yet taken: nobody reads at the other end. */
const UNREAD = 1024;
/** Not a signal of the database: the time to look again. */
const BEAT = '';

/** Who a stream's session is. */
export interface Watcher {
  householdId: string | null;
  personId: string | null;
}

/** Whether a signal of the database is for this one. */
export function isFor(signal: string, who: Watcher): boolean {
  const [kind, household, person] = signal.split(':');
  if (who.householdId === null || household !== who.householdId) return false;
  return kind === 'household' || (kind === 'person' && person === who.personId);
}

interface Stream {
  login: string;
  response: ServerResponse;
  /** Null once the session has ended. */
  who: () => Promise<Watcher | null>;
  /** The signals since it was last asked who it is. */
  due: Set<string>;
  asking: boolean;
}

export function createLive(database: Database, every = LIVE_EVERY, askLimit = ASK_LIMIT) {
  const streams = new Set<Stream>();
  let listening: Promise<() => Promise<void>> | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let closed = false;

  function drop(stream: Stream): void {
    streams.delete(stream);
    if (streams.size === 0 && timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  }

  function end(stream: Stream): void {
    drop(stream);
    stream.response.end();
  }

  const endAll = () => [...streams].forEach(end);

  function say(stream: Stream, text: string): void {
    // A reader that takes nothing is cut off rather than written to without end.
    if (stream.response.writableLength > UNREAD) stream.response.destroy();
    else stream.response.write(text);
  }

  /** Not to be asked, or not in time, is as good as ended: the phone asks for a new stream. */
  async function asked(stream: Stream): Promise<Watcher | null> {
    let late: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        stream.who(),
        new Promise<null>((done) => (late = setTimeout(() => done(null), askLimit))),
      ]);
    } catch {
      return null;
    } finally {
      clearTimeout(late);
    }
  }

  /** Asks `stream` who it is, then tells it what is for it. */
  async function tell(stream: Stream): Promise<void> {
    if (stream.asking) return;
    stream.asking = true;
    while (streams.has(stream) && stream.due.size > 0) {
      const signals = [...stream.due];
      stream.due.clear();
      const who = await asked(stream);
      if (!streams.has(stream)) return;
      if (!who) end(stream);
      else if (signals.some((signal) => isFor(signal, who))) say(stream, 'data:\n\n');
      else if (signals.includes(BEAT)) say(stream, ':\n\n');
    }
    stream.asking = false;
  }

  function hear(signal: string): void {
    for (const stream of streams) {
      stream.due.add(signal);
      void tell(stream);
    }
  }

  function listen(): Promise<() => Promise<void>> {
    // What was not heard meanwhile is made up for by a new stream and its pull.
    const made = database.listen(CHANNEL, hear, () => {
      listening = null;
      endAll();
    });
    made.catch(() => (listening = null));
    return made;
  }

  return {
    /**
     * Turns the answer into a stream. Listening comes first: the phone pulls once
     * the stream is open, so that nothing falls in between.
     */
    async open(
      login: string,
      response: ServerResponse,
      who: Stream['who'],
      headers: Record<string, string>,
    ): Promise<void> {
      // Nothing listens anew for a service that ends: it would keep the program.
      if (closed) throw new Busy();
      await (listening ??= listen());
      // Gone while the database was reached.
      if (response.destroyed || response.socket?.destroyed !== false) return;
      // Or closed meanwhile.
      if (closed) throw new Busy();
      const own = [...streams].filter((stream) => stream.login === login);
      // A phone that lost its stream unnoticed must not be kept out by it.
      if (own.length >= LIVE_EACH) end(own[0]!);
      else if (streams.size >= LIVE_ALL) throw new Busy();
      response.writeHead(200, { ...headers, 'Content-Type': 'text/event-stream' });
      response.write(':\n\n');
      const stream = { login, response, who, due: new Set<string>(), asking: false };
      streams.add(stream);
      const { socket } = response;
      const gone = () => {
        response.off('close', gone);
        socket.off('close', gone);
        drop(stream);
      };
      response.once('close', gone);
      // One waiting behind another on a connection that ends is not told itself.
      socket.once('close', gone);
      timer ??= setInterval(() => hear(BEAT), every);
    },

    async close(): Promise<void> {
      closed = true;
      endAll();
      const made = listening;
      listening = null;
      await made?.then((stop) => stop()).catch(() => {});
    },
  };
}
