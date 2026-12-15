import { api } from './api';
import {
  MAX_HISTORY_CHARACTERS,
  MAX_HISTORY_LINES,
  MAX_LINE_CHARACTERS,
  type HistoryInput,
  type HistoryLine,
} from './history-types';

export type SaveState = 'off' | 'waiting' | 'saving' | 'saved' | 'error';
export class HistoryRecorder {
  private lines: HistoryLine[] = [];
  private revision = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private chain = Promise.resolve();
  private closed = false;
  private limited = false;
  constructor(
    private sessionId: string,
    private language: 'en' | 'nl',
    private notify: (state: SaveState) => void,
    private save: (body: HistoryInput) => Promise<unknown> = body =>
      api('history', body, AbortSignal.timeout(8000)),
  ) {}
  record(lines: HistoryLine[]) {
    if (this.closed) return;
    let size = 0;
    this.lines = lines.filter((line, index) => {
      size += line.message.length;
      const include =
        index < MAX_HISTORY_LINES &&
        size <= MAX_HISTORY_CHARACTERS &&
        line.message.length <= MAX_LINE_CHARACTERS;
      if (!include) this.limited = true;
      return include;
    });
    // Batch transcript updates; never put conversation content in browser storage.
    if (!this.timer)
      this.timer = setTimeout(() => {
        this.timer = undefined;
        void this.flush(false);
      }, 15_000);
  }
  private flush(complete: boolean) {
    if (!this.lines.length) return this.chain;
    const body: HistoryInput = {
      sessionId: this.sessionId,
      language: this.language,
      revision: ++this.revision,
      complete: complete && !this.limited,
      lines: this.lines.map(line => ({ ...line })),
    };
    this.chain = this.chain.then(async () => {
      this.notify('saving');
      try {
        await this.save(body);
        this.notify(this.limited ? 'error' : 'saved');
      } catch {
        this.notify('error');
      }
    });
    return this.chain;
  }
  async close(complete: boolean) {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timer);
    await this.flush(complete);
    this.lines = [];
  }
}
