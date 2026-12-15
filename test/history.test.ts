import test from 'node:test';
import assert from 'node:assert/strict';
import {
  blankState,
  assertAccount,
  callAvailability,
  dayKey,
  listReports,
  prune,
  saveFeedback,
  saveReport,
  type AtomicStore,
  type ServiceState,
} from '../netlify/functions/_shared/pilot.ts';
import {
  deleteAccountData,
  deleteHistory,
  parseHistory,
  parseNote,
  readHistory,
  saveHistory,
  saveNote,
} from '../netlify/functions/_shared/history.ts';
import { HistoryRecorder } from '../src/history-recorder.ts';
import type { HistoryInput } from '../src/history-types.ts';

class MemoryStore implements AtomicStore {
  state: ServiceState = blankState();
  revision = 0;
  async getWithMetadata() {
    return { data: structuredClone(this.state), etag: String(this.revision) };
  }
  async setJSON(
    _key: string,
    value: ServiceState,
    condition: { onlyIfMatch: string } | { onlyIfNew: true },
  ) {
    if ('onlyIfNew' in condition || condition.onlyIfMatch !== String(this.revision))
      return { modified: false };
    this.state = structuredClone(value);
    this.revision++;
    return { modified: true };
  }
}
const now = Date.UTC(2026, 9, 3, 12);
const id = 'd1f2686f-a090-42af-8174-bcccf01a6b28';
const otherId = '933b8289-2e0d-4ae4-b533-333cc976b3bb';
const input = (sessionId = id, revision = 1): HistoryInput => ({
  sessionId,
  revision,
  complete: false,
  language: 'en',
  lines: [{ id: 'user:1', role: 'user', message: 'A fictional proposal-writing workflow' }],
});
function setup() {
  const store = new MemoryStore();
  store.state.sessions[id] = { member: 'alice', createdAt: now, status: 'issued' };
  store.state.sessions[otherId] = { member: 'bob', createdAt: now, status: 'issued' };
  return store;
}
test('history requires a confirmed server account, even for read and deletion', () => {
  assert.throws(() => assertAccount(null), /sign_in_required/);
  assert.throws(() => assertAccount({ id: 'alice' }), /sign_in_required/);
  assert.ok(assertAccount({ id: 'alice', confirmedAt: 'confirmed' }));
});
test('two accounts can save and retrieve only their own histories; guessed IDs cannot write or delete', async () => {
  const store = setup();
  await saveHistory(store, 'alice', input(), now);
  await saveHistory(store, 'bob', input(otherId), now);
  assert.deepEqual(
    (await readHistory(store, 'alice', now)).map(c => c.sessionId),
    [id],
  );
  assert.deepEqual(
    (await readHistory(store, 'bob', now)).map(c => c.sessionId),
    [otherId],
  );
  assert.deepEqual(await readHistory(store, 'stranger', now), []);
  await assert.rejects(() => saveHistory(store, 'bob', input(), now), /history_not_found/);
  await assert.rejects(() => deleteHistory(store, 'bob', id), /history_not_found/);
});
test('request validation rejects owner injection, malformed lines, repeated IDs and oversized transcripts', () => {
  assert.deepEqual(parseHistory(input()), input());
  for (const body of [
    { ...input(), member: 'bob' },
    { ...input(), revision: 201 },
    { ...input(), lines: [input().lines[0], input().lines[0]] },
    { ...input(), lines: [{ ...input().lines[0], message: 'x'.repeat(10_001) }] },
    { ...input(), sessionId: '../../bob' },
  ]) {
    assert.throws(() => parseHistory(body), /invalid_history/);
  }
});
test('history creation needs a recently issued owned session and does not extend retention', async () => {
  const store = setup();
  store.state.sessions[id].status = 'failed';
  await assert.rejects(() => saveHistory(store, 'alice', input(), now), /history_not_found/);
  store.state.sessions[id].status = 'issued';
  await assert.rejects(
    () => saveHistory(store, 'alice', input(), now + 1_200_001),
    /history_window_closed/,
  );
  await saveHistory(store, 'alice', input(), now + 500_000);
  assert.equal(store.state.sessions[id].conversation?.expiresAt, now + 14 * 86_400_000);
});
test('concurrent and stale saves preserve the latest revision; completed snapshots cannot be overwritten', async () => {
  const store = setup();
  await Promise.all([
    saveHistory(store, 'alice', input(id, 2), now),
    saveHistory(store, 'alice', input(id, 1), now),
  ]);
  assert.equal(store.state.sessions[id].conversation?.revision, 2);
  await saveHistory(store, 'alice', { ...input(id, 3), complete: true }, now);
  await saveHistory(store, 'alice', input(id, 4), now);
  assert.equal(store.state.sessions[id].conversation?.revision, 3);
});
test('delete wins over a racing autosave and does not reset usage counters', async () => {
  const store = setup();
  store.state.members.alice = { used: 2 };
  await saveHistory(store, 'alice', input(), now);
  await Promise.allSettled([
    saveHistory(store, 'alice', input(id, 2), now),
    deleteHistory(store, 'alice', id),
  ]);
  assert.deepEqual(await readHistory(store, 'alice', now), []);
  await assert.rejects(() => saveHistory(store, 'alice', input(id, 3), now), /history_not_found/);
  assert.equal(store.state.members.alice.used, 2);
});
test('delete all only clears the current account, including tombstones for pending autosaves', async () => {
  const store = setup();
  await saveHistory(store, 'alice', input(), now);
  await saveHistory(store, 'bob', input(otherId), now);
  await deleteHistory(store, 'alice', 'all');
  assert.deepEqual(await readHistory(store, 'alice', now), []);
  assert.equal((await readHistory(store, 'bob', now)).length, 1);
});
test('expired history is hidden immediately and physically removed by daily pruning', async () => {
  const store = setup();
  await saveHistory(store, 'alice', input(), now);
  assert.deepEqual(await readHistory(store, 'alice', now + 14 * 86_400_000), []);
  prune(store.state, now + 14 * 86_400_000 + 1, now + 10 * 86_400_000);
  assert.equal(store.state.sessions[id], undefined);
});
test('recorder saves full text at normal close, serializes updates and clears timer', async () => {
  const requests: HistoryInput[] = [];
  const statuses: string[] = [];
  const recorder = new HistoryRecorder(
    id,
    'nl',
    status => statuses.push(status),
    async body => {
      requests.push(body);
    },
  );
  recorder.record(input().lines);
  await recorder.close(true);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].complete, true);
  assert.equal(requests[0].language, 'nl');
  assert.deepEqual(statuses, ['saving', 'saved']);
  recorder.record(input().lines);
  await recorder.close(true);
  assert.equal(requests.length, 1);
});
test('interrupted calls remain partial; save errors are explicit and never expose provider details', async () => {
  const requests: HistoryInput[] = [];
  const statuses: string[] = [];
  const recorder = new HistoryRecorder(
    id,
    'en',
    status => statuses.push(status),
    async body => {
      requests.push(body);
      throw new Error('secret');
    },
  );
  recorder.record(input().lines);
  await recorder.close(false);
  assert.equal(requests[0].complete, false);
  assert.deepEqual(statuses, ['saving', 'error']);
});

const noteInput = () => ({
  sessionId: id,
  expectedRevision: 0,
  title: 'A smaller experiment',
  takeaway: 'Start with public examples.',
  nextStep: 'Review ten drafts with a person before any customer sees them.',
});
test('decision notes require an existing owned opted-in transcript; another account cannot add or edit them', async () => {
  const store = setup();
  await assert.rejects(() => saveNote(store, 'alice', noteInput(), now), /history_not_found/);
  await saveHistory(store, 'alice', input(), now);
  await assert.rejects(() => saveNote(store, 'bob', noteInput(), now), /history_not_found/);
  const result = await saveNote(store, 'alice', noteInput(), now + 30_000);
  assert.equal(result.note.revision, 1);
  assert.equal((await readHistory(store, 'alice', now))[0].note?.nextStep, noteInput().nextStep);
  assert.deepEqual(await readHistory(store, 'bob', now), []);
});
test('notes reject owner injection, oversized fields, control characters and invalid revisions', () => {
  assert.deepEqual(parseNote({ ...noteInput(), title: '  A smaller experiment  ' }), noteInput());
  for (const body of [
    { ...noteInput(), owner: 'bob' },
    { ...noteInput(), title: 'x'.repeat(101) },
    { ...noteInput(), takeaway: 'x'.repeat(1201) },
    { ...noteInput(), nextStep: 'x'.repeat(601) },
    { ...noteInput(), title: '\u0000' },
    { ...noteInput(), expectedRevision: -1 },
    { ...noteInput(), expectedRevision: 1.5 },
  ]) {
    assert.throws(() => parseNote(body), /invalid_note/);
  }
});
test('concurrent note edits cannot silently overwrite; retrying the same saved draft is idempotent', async () => {
  const store = setup();
  await saveHistory(store, 'alice', input(), now);
  const edits = await Promise.allSettled([
    saveNote(store, 'alice', noteInput(), now),
    saveNote(store, 'alice', { ...noteInput(), nextStep: 'A different next move' }, now),
  ]);
  assert.equal(edits.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(
    edits.filter(
      result => result.status === 'rejected' && /note_conflict/.test(String(result.reason)),
    ).length,
    1,
  );
  const current = store.state.sessions[id].conversation!.note!;
  await saveNote(
    store,
    'alice',
    {
      ...noteInput(),
      title: current.title,
      takeaway: current.takeaway,
      nextStep: current.nextStep,
    },
    now + 1,
  );
  assert.equal(store.state.sessions[id].conversation!.note!.revision, 1);
  await saveHistory(store, 'alice', { ...input(id, 2), complete: true }, now + 2);
  assert.deepEqual(store.state.sessions[id].conversation!.note, current);
});
test('notes can be edited after a call, but never extend retention or resurrect deleted text', async () => {
  const store = setup();
  await saveHistory(store, 'alice', input(), now);
  await saveNote(store, 'alice', noteInput(), now + 2 * 86_400_000);
  assert.equal(store.state.sessions[id].conversation!.expiresAt, now + 14 * 86_400_000);
  await assert.rejects(
    () => saveNote(store, 'alice', { ...noteInput(), expectedRevision: 1 }, now + 14 * 86_400_000),
    /history_not_found/,
  );
  await Promise.allSettled([
    saveNote(
      store,
      'alice',
      { ...noteInput(), expectedRevision: 1, nextStep: 'Revised' },
      now + 3 * 86_400_000,
    ),
    deleteHistory(store, 'alice', id),
  ]);
  assert.deepEqual(await readHistory(store, 'alice', now), []);
  await assert.rejects(
    () => saveNote(store, 'alice', { ...noteInput(), expectedRevision: 2 }, now),
    /history_not_found/,
  );
});
test('deleting an account removes everything personal on its sessions and its pilot place', async () => {
  const store = setup();
  await saveHistory(store, 'alice', input(), now);
  await saveNote(store, 'alice', noteInput(), now);
  await saveFeedback(store, 'alice', { sessionId: id, rating: 4, wouldReuse: true }, now);
  await saveReport(
    store,
    'alice',
    { sessionId: id, reason: 'harmful', detail: 'It was rude.' },
    now,
  );
  await saveHistory(store, 'bob', input(otherId), now);
  await saveFeedback(store, 'bob', { sessionId: otherId, rating: 2, wouldReuse: false }, now);
  Object.assign(store.state.sessions[id], { status: 'started', startedAt: now });
  store.state.members = { alice: { used: 2 }, bob: { used: 1 } };
  store.state.daily[dayKey(now)] = 2;
  const bob = structuredClone(store.state.sessions[otherId]);
  await deleteAccountData(store, 'alice');
  // A bare session stays until it expires: no ID, text, note, feedback or report note.
  assert.deepEqual(store.state.sessions[id], {
    createdAt: now,
    status: 'started',
    startedAt: now,
    historyDeleted: true,
    report: { reason: 'harmful', at: now },
  });
  assert.deepEqual(store.state.sessions[otherId], bob);
  assert.deepEqual(store.state.members, { bob: { used: 1 } });
  assert.equal(store.state.daily[dayKey(now)], 2);
  // Operators keep the report's reason, without the note or the text.
  assert.deepEqual(listReports(store.state, now), [
    { sessionId: id, reason: 'harmful', reportedAt: now, startedAt: now, conversation: null },
  ]);
  // Nothing late can write to it again, and the call still holds the line while it runs.
  await assert.rejects(() => saveHistory(store, 'alice', input(id, 2), now), /history_not_found/);
  await assert.rejects(
    () => saveFeedback(store, 'alice', { sessionId: id, rating: 5, wouldReuse: true }, now),
    /session_not_found/,
  );
  await assert.rejects(
    () => saveReport(store, 'alice', { sessionId: id, reason: 'other', detail: 'Again.' }, now),
    /session_not_found/,
  );
  assert.equal(
    callAvailability(store.state, 'carol', now + 1, now + 30 * 86_400_000).blockedReason,
    'pilot_busy',
  );
});
