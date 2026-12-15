import type { HistoryLine } from './history-types';

// The four marks a pressure test can reach, in the order a good call usually reaches them.
export const stages = ['goal', 'weak_spot', 'better_approach', 'experiment'] as const;
export type Stage = (typeof stages)[number];
export type Mark = { stage: Stage; summary: string };
export type RefereeLink = {
  add(line: HistoryLine): void;
  finish(timeoutMs?: number): Promise<void>;
  close(): void;
};
type Socket = Pick<WebSocket, 'send' | 'close' | 'addEventListener'>;

/** A summary is shown as plain text: one line, at most fourteen words and 110 characters. */
function tidy(summary: string) {
  const words = summary
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 14);
  let text = '';
  for (const word of words) {
    if ((text ? text.length + 1 : 0) + word.length > 110) break;
    text = text ? `${text} ${word}` : word;
  }
  return text;
}

/** Reads one referee reply. Anything other than the expected JSON counts as no new marks. */
export function readVerdict(reply: string): Mark[] {
  const start = reply.indexOf('{'),
    end = reply.lastIndexOf('}');
  if (start < 0 || end <= start) return [];
  let value: unknown;
  try {
    value = JSON.parse(reply.slice(start, end + 1));
  } catch {
    return [];
  }
  const marks = (value as { marks?: unknown } | null)?.marks;
  if (!Array.isArray(marks)) return [];
  const seen = new Set<string>();
  return marks.flatMap(item => {
    const { stage, summary } = (item ?? {}) as { stage?: unknown; summary?: unknown };
    if (
      typeof stage !== 'string' ||
      !(stages as readonly string[]).includes(stage) ||
      seen.has(stage) ||
      typeof summary !== 'string'
    )
      return [];
    const text = tidy(summary);
    if (!text) return [];
    seen.add(stage);
    return [{ stage: stage as Stage, summary: text }];
  });
}

/**
 * A text-only conversation with the referee agent, which reads the call transcript and replies with the
 * marks reached so far. It never speaks and never touches the voice call: if it fails, the call goes on
 * without marks. One transcript update is out at a time; lines that arrive meanwhile go in the next one.
 */
export class Referee implements RefereeLink {
  private socket?: Socket;
  private ready = false;
  private waiting = false;
  private closed = false;
  private pending: string[] = [];
  private sent = new Set<string>();
  private patience?: ReturnType<typeof setTimeout>;
  private settle?: (force: boolean) => void;

  constructor(
    url: string,
    private onMarks: (marks: Mark[]) => void,
    private onLost: () => void,
    open: (url: string) => Socket = target => new WebSocket(target, ['convai']),
  ) {
    try {
      const target = new URL(url);
      if (target.protocol !== 'wss:' || target.hostname !== 'api.elevenlabs.io')
        throw new Error('Unexpected referee host');
      const socket = open(url);
      this.socket = socket;
      socket.addEventListener('open', () =>
        this.send({ type: 'conversation_initiation_client_data' }),
      );
      socket.addEventListener('message', event => this.receive((event as MessageEvent).data));
      socket.addEventListener('close', () => this.lost());
      socket.addEventListener('error', () => this.lost());
    } catch {
      queueMicrotask(() => this.lost());
    }
  }

  /** Adds a transcript line once. A line is final when it arrives, so later copies are ignored. */
  add(line: HistoryLine) {
    const text = line.message.trim();
    if (this.closed || this.sent.has(line.id) || !text) return;
    this.sent.add(line.id);
    this.pending.push(`${line.role === 'user' ? 'PERSON' : 'TSUKO'}: ${text}`);
    this.flush();
  }

  /** Sends the rest of the transcript, waits a little for the last verdict, then closes. */
  finish(timeoutMs = 6000) {
    if (this.closed) return Promise.resolve();
    if (this.pending.length) this.pending.push('(The call has ended.)');
    return new Promise<void>(resolve => {
      const limit = setTimeout(() => this.settle?.(true), timeoutMs);
      this.settle = force => {
        if (!force && (this.waiting || this.pending.length)) return;
        clearTimeout(limit);
        this.settle = undefined;
        this.close();
        resolve();
      };
      this.flush();
      this.settle(false);
    });
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.patience);
    try {
      this.socket?.close();
    } catch {
      /* Already closed. */
    }
    this.settle?.(true);
  }

  private send(message: unknown) {
    try {
      this.socket?.send(JSON.stringify(message));
      return true;
    } catch {
      this.lost();
      return false;
    }
  }

  private flush() {
    if (!this.ready || this.waiting || this.closed || !this.pending.length) return;
    const text = this.pending.join('\n');
    this.pending = [];
    if (!this.send({ type: 'user_message', text })) return;
    this.waiting = true;
    // A verdict that never arrives must not hold back the next update.
    this.patience = setTimeout(() => {
      this.waiting = false;
      this.flush();
      this.settle?.(false);
    }, 12_000);
  }

  private receive(raw: unknown) {
    let event: {
      type?: unknown;
      ping_event?: { event_id?: unknown };
      agent_response_event?: { agent_response?: unknown };
    };
    try {
      event = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (event.type === 'conversation_initiation_metadata') {
      this.ready = true;
      this.flush();
      return;
    }
    if (event.type === 'ping') {
      this.send({ type: 'pong', event_id: event.ping_event?.event_id });
      return;
    }
    if (event.type !== 'agent_response') return;
    const marks = readVerdict(String(event.agent_response_event?.agent_response ?? ''));
    clearTimeout(this.patience);
    this.waiting = false;
    if (marks.length) {
      try {
        this.onMarks(marks);
      } catch {
        /* Showing marks must never break the call. */
      }
    }
    this.flush();
    this.settle?.(false);
  }

  private lost() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.patience);
    try {
      this.socket?.close();
    } catch {
      /* Already closed. */
    }
    const finishing = Boolean(this.settle);
    this.settle?.(true);
    if (!finishing) {
      try {
        this.onLost();
      } catch {
        /* Losing marks must never break the call. */
      }
    }
  }
}
