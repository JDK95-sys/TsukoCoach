import type { CSSProperties } from 'react';
import type { HistoryLine } from './history-types';
import { typeset } from './typeset';

/** One line of a conversation, labelled with who said it. */
export function TranscriptLine({
  line,
  person = 'You',
  style,
}: {
  line: Pick<HistoryLine, 'role' | 'message'>;
  /** What to call the person: "You" in their own transcripts. */
  person?: string;
  style?: CSSProperties;
}) {
  return (
    <div className={`transcript-line ${line.role}`} style={style}>
      <span className="eyebrow">{line.role === 'user' ? person : 'Tsuko'}</span>
      <p>{typeset(line.message)}</p>
    </div>
  );
}
