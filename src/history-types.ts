export type HistoryLine = { id: string; role: 'user' | 'agent'; message: string };
export type HistoryInput = {
  sessionId: string;
  revision: number;
  language: 'en' | 'nl';
  complete: boolean;
  lines: HistoryLine[];
};
export type DecisionNote = {
  title: string;
  takeaway: string;
  nextStep: string;
  revision: number;
  updatedAt: number;
};
export type NoteInput = Pick<DecisionNote, 'title' | 'takeaway' | 'nextStep'> & {
  sessionId: string;
  expectedRevision: number;
};
export type SavedConversation = HistoryInput & {
  createdAt: number;
  expiresAt: number;
  updatedAt: number;
  note?: DecisionNote;
};
export const NOTE_LIMITS = { title: 100, takeaway: 1200, nextStep: 600 } as const;
export const HISTORY_DAYS = 14;
export const MAX_HISTORY_CHARACTERS = 60_000;
export const MAX_HISTORY_LINES = 400;
export const MAX_LINE_CHARACTERS = 10_000;
