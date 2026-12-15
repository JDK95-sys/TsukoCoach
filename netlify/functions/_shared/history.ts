import {
  MAX_HISTORY_CHARACTERS,
  MAX_HISTORY_LINES,
  MAX_LINE_CHARACTERS,
  NOTE_LIMITS,
  type HistoryInput,
  type NoteInput,
} from '../../../src/history-types.ts';
import {
  credentialed,
  RequestError,
  RETENTION_MS,
  SESSION_ID,
  transaction,
  type AtomicStore,
  type ServiceState,
} from './pilot.ts';

export function parseHistory(body: Record<string, unknown>): HistoryInput {
  if (
    Object.keys(body).sort().join(',') !== 'complete,language,lines,revision,sessionId' ||
    typeof body.sessionId !== 'string' ||
    !SESSION_ID.test(body.sessionId) ||
    !Number.isInteger(body.revision) ||
    Number(body.revision) < 1 ||
    Number(body.revision) > 200 ||
    !['en', 'nl'].includes(String(body.language)) ||
    typeof body.complete !== 'boolean' ||
    !Array.isArray(body.lines) ||
    !body.lines.length ||
    body.lines.length > MAX_HISTORY_LINES
  ) {
    throw new RequestError(400, 'invalid_history');
  }
  let size = 0;
  const ids = new Set<string>();
  for (const line of body.lines) {
    if (
      !line ||
      Object.keys(line).sort().join(',') !== 'id,message,role' ||
      typeof line.id !== 'string' ||
      !/^(user|agent):[a-zA-Z0-9_-]{1,80}$/.test(line.id) ||
      ids.has(line.id) ||
      !['user', 'agent'].includes(line.role) ||
      !line.id.startsWith(`${line.role}:`) ||
      typeof line.message !== 'string' ||
      !line.message.trim() ||
      line.message.length > MAX_LINE_CHARACTERS
    ) {
      throw new RequestError(400, 'invalid_history');
    }
    ids.add(line.id);
    size += line.message.length;
  }
  if (size > MAX_HISTORY_CHARACTERS) throw new RequestError(413, 'body_too_large');
  return body as HistoryInput;
}
function ownHistory(state: ServiceState | null, member: string, now: number) {
  // Ownership always comes from the verified server account, never a request field.
  return Object.values(state?.sessions ?? {})
    .filter(
      s =>
        s.member === member &&
        !s.historyDeleted &&
        s.conversation &&
        s.createdAt + RETENTION_MS > now,
    )
    .map(s => s.conversation!)
    .sort((a, b) => b.createdAt - a.createdAt);
}
export async function readHistory(store: AtomicStore, member: string, now: number) {
  return ownHistory(
    (await store.getWithMetadata('pilot-v1', { type: 'json' }))?.data ?? null,
    member,
    now,
  );
}
export async function saveHistory(
  store: AtomicStore,
  member: string,
  input: HistoryInput,
  now: number,
) {
  return transaction(store, state => {
    const s = state.sessions[input.sessionId];
    if (
      !s ||
      s.member !== member ||
      !credentialed(s) ||
      s.historyDeleted ||
      now >= s.createdAt + RETENTION_MS
    )
      throw new RequestError(404, 'history_not_found');
    // No history creation without a recently issued, owned voice session.
    if (now > s.createdAt + 20 * 60_000) throw new RequestError(403, 'history_window_closed');
    const previous = s.conversation;
    // Retries are idempotent; out-of-order snapshots cannot replace newer data.
    if (previous && (input.revision <= previous.revision || previous.complete))
      return { saved: true };
    s.conversation = {
      ...input,
      createdAt: s.createdAt,
      expiresAt: s.createdAt + RETENTION_MS,
      updatedAt: now,
      ...(previous?.note ? { note: previous.note } : {}),
    };
    return { saved: true };
  });
}
export function parseNote(body: Record<string, unknown>): NoteInput {
  if (
    Object.keys(body).sort().join(',') !== 'expectedRevision,nextStep,sessionId,takeaway,title' ||
    typeof body.sessionId !== 'string' ||
    !SESSION_ID.test(body.sessionId) ||
    !Number.isInteger(body.expectedRevision) ||
    Number(body.expectedRevision) < 0 ||
    Number(body.expectedRevision) > 1_000_000
  ) {
    throw new RequestError(400, 'invalid_note');
  }
  for (const [key, limit] of Object.entries(NOTE_LIMITS)) {
    const value = body[key];
    if (
      typeof value !== 'string' ||
      value.length > limit ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)
    ) {
      throw new RequestError(400, 'invalid_note');
    }
  }
  return {
    sessionId: body.sessionId,
    expectedRevision: Number(body.expectedRevision),
    title: (body.title as string).trim(),
    takeaway: (body.takeaway as string).trim(),
    nextStep: (body.nextStep as string).trim(),
  };
}
export async function saveNote(store: AtomicStore, member: string, input: NoteInput, now: number) {
  return transaction(store, state => {
    const session = state.sessions[input.sessionId];
    if (
      !session ||
      session.member !== member ||
      !credentialed(session) ||
      session.historyDeleted ||
      !session.conversation ||
      now >= session.createdAt + RETENTION_MS
    )
      throw new RequestError(404, 'history_not_found');
    const current = session.conversation.note;
    // A retry after a lost response is harmless; a stale tab must never overwrite another edit.
    if (
      current &&
      current.title === input.title &&
      current.takeaway === input.takeaway &&
      current.nextStep === input.nextStep
    )
      return { note: current };
    if (input.expectedRevision !== (current?.revision ?? 0))
      throw new RequestError(409, 'note_conflict');
    const note = {
      title: input.title,
      takeaway: input.takeaway,
      nextStep: input.nextStep,
      revision: (current?.revision ?? 0) + 1,
      updatedAt: now,
    };
    session.conversation.note = note;
    // Notes share the original transcript's retention. Editing cannot extend it.
    return { note };
  });
}
export async function deleteHistory(store: AtomicStore, member: string, id: unknown) {
  if (id !== 'all' && (typeof id !== 'string' || !SESSION_ID.test(id)))
    throw new RequestError(400, 'invalid_history');
  await transaction(store, state => {
    if (
      id !== 'all' &&
      (!state.sessions[id as string] || state.sessions[id as string].member !== member)
    ) {
      throw new RequestError(404, 'history_not_found');
    }
    for (const [sessionId, s] of Object.entries(state.sessions)) {
      if (s.member !== member || (id !== 'all' && id !== sessionId)) continue;
      delete s.conversation;
      // Keep a bounded tombstone until the original session expires so a delayed
      // autosave cannot resurrect a conversation the user just deleted.
      s.historyDeleted = true;
    }
  });
}
/** Deleting an account removes everything personal on its sessions at once: the saved text and notes,
 *  feedback, a report's note and the hashed account ID, and the pilot's record of the member. A bare
 *  session stays until it expires: its times and status keep the day's limits right, the tombstone stops
 *  a late autosave, and a report keeps its reason for the operators. */
export async function deleteAccountData(store: AtomicStore, member: string) {
  await transaction(store, state => {
    for (const s of Object.values(state.sessions)) {
      if (s.member !== member) continue;
      delete s.member;
      delete s.conversation;
      s.historyDeleted = true;
      delete s.rating;
      delete s.wouldReuse;
      delete s.report?.detail;
    }
    delete state.members[member];
  });
}
