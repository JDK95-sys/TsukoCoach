import type { HistoryLine } from './history-types';

// The reasons someone can give when reporting a conversation, in the order the form shows them.
// The server validates reports against the same list.
export const reportOptions = [
  ['harmful', 'Harmful or offensive'],
  ['inaccurate', 'Wrong or misleading'],
  ['not_working', 'Didn’t work properly'],
  ['other', 'Something else'],
] as const;
export type ReportReason = (typeof reportOptions)[number][0];
export const reportReasons: readonly ReportReason[] = reportOptions.map(([reason]) => reason);
/** The longest note a report can carry. */
export const REPORT_DETAIL_LIMIT = 500;
/** A report as Tsuko's operators read it, with the conversation's text if it was saved. */
export type ReportView = {
  sessionId: string;
  reason: ReportReason;
  detail?: string;
  reportedAt: number;
  startedAt: number;
  conversation: Pick<HistoryLine, 'role' | 'message'>[] | null;
};
