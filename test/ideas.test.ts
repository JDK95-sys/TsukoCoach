import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createIdea,
  deleteAllIdeas,
  deleteIdea,
  parseIdeaUpdate,
  parseNewIdea,
  readIdeas,
  updateIdea,
  type IdeaShelf,
  type IdeaStore,
} from '../netlify/functions/_shared/ideas.ts';
import { currentStage, MAX_IDEAS, reachedCount } from '../src/ideas-types.ts';

class MemoryStore implements IdeaStore {
  shelves = new Map<string, { data: IdeaShelf; etag: number }>();
  async getWithMetadata(key: string) {
    const entry = this.shelves.get(key);
    return entry ? { data: structuredClone(entry.data), etag: String(entry.etag) } : null;
  }
  async setJSON(
    key: string,
    value: IdeaShelf,
    condition: { onlyIfMatch: string } | { onlyIfNew: true },
  ) {
    const entry = this.shelves.get(key);
    if ('onlyIfNew' in condition ? entry : condition.onlyIfMatch !== String(entry?.etag))
      return { modified: false };
    this.shelves.set(key, { data: structuredClone(value), etag: (entry?.etag ?? 0) + 1 });
    return { modified: true };
  }
  async delete(key: string) {
    this.shelves.delete(key);
  }
}
const now = Date.UTC(2026, 10, 1, 8);
const ideaId = 'd1f2686f-a090-42af-8174-bcccf01a6b28';

test('an idea moves through Goal, Weak spot, Better plan and Test in that order', () => {
  assert.equal(currentStage({ marks: {} }), 'goal');
  assert.equal(currentStage({ marks: { goal: 'Faster replies' } }), 'weak_spot');
  assert.equal(currentStage({ marks: { goal: 'a', weak_spot: 'b' } }), 'better_approach');
  assert.equal(
    currentStage({ marks: { goal: 'a', weak_spot: 'b', better_approach: 'c' } }),
    'experiment',
  );
  assert.equal(
    currentStage({ marks: { goal: 'a', weak_spot: 'b', better_approach: 'c', experiment: 'd' } }),
    null,
  );
  // A skipped mark is still the one to work on.
  assert.equal(currentStage({ marks: { weak_spot: 'b', experiment: 'd' } }), 'goal');
});

test('progress counts only marks with words in them', () => {
  assert.equal(reachedCount({ marks: {} }), 0);
  assert.equal(reachedCount({ marks: { goal: 'a', weak_spot: '   ' } }), 1);
  assert.equal(
    reachedCount({ marks: { goal: 'a', weak_spot: 'b', better_approach: 'c', experiment: 'd' } }),
    4,
  );
});

test('each account only sees and changes its own ideas', async () => {
  const store = new MemoryStore();
  await createIdea(store, 'alice', { title: 'AI triage for support email' }, now, ideaId);
  assert.equal((await readIdeas(store, 'alice')).length, 1);
  assert.deepEqual(await readIdeas(store, 'bob'), []);
  await assert.rejects(
    updateIdea(store, 'bob', { id: ideaId, title: 'Taken', marks: {}, expectedRevision: 1 }, now),
    { code: 'idea_not_found' },
  );
  await deleteIdea(store, 'bob', ideaId);
  assert.equal((await readIdeas(store, 'alice')).length, 1);
});

test('saving marks bumps the revision, and a stale save is refused', async () => {
  const store = new MemoryStore();
  await createIdea(store, 'alice', { title: 'Idea' }, now, ideaId);
  const { idea } = await updateIdea(
    store,
    'alice',
    { id: ideaId, title: 'Idea', marks: { goal: 'Halve reply time' }, expectedRevision: 1 },
    now + 1,
  );
  assert.equal(idea.revision, 2);
  assert.equal(currentStage(idea), 'weak_spot');
  await assert.rejects(
    updateIdea(store, 'alice', { id: ideaId, title: 'Idea', marks: {}, expectedRevision: 1 }, now),
    { code: 'idea_conflict' },
  );
});

test(`an account keeps at most ${MAX_IDEAS} ideas`, async () => {
  const store = new MemoryStore();
  for (let i = 0; i < MAX_IDEAS; i++) await createIdea(store, 'alice', { title: `Idea ${i}` }, now);
  await assert.rejects(createIdea(store, 'alice', { title: 'One more' }, now), {
    code: 'ideas_full',
  });
});

test('deleting an account removes all of its ideas', async () => {
  const store = new MemoryStore();
  await createIdea(store, 'alice', { title: 'Idea' }, now);
  await deleteAllIdeas(store, 'alice');
  assert.deepEqual(await readIdeas(store, 'alice'), []);
});

test('ideas and marks are checked before they are stored', () => {
  assert.deepEqual(parseNewIdea({ title: '  Trim me  ' }), { title: 'Trim me' });
  assert.throws(() => parseNewIdea({ title: '' }), { code: 'invalid_idea' });
  assert.throws(() => parseNewIdea({ title: 'x'.repeat(101) }), { code: 'invalid_idea' });
  assert.throws(() => parseNewIdea({ title: 'ok', owner: 'bob' }), { code: 'invalid_idea' });
  const update = parseIdeaUpdate({
    id: ideaId,
    title: 'Idea',
    marks: { goal: ' Halve reply time ', weak_spot: '' },
    expectedRevision: 1,
  });
  assert.deepEqual(update.marks, { goal: 'Halve reply time' });
  assert.throws(
    () => parseIdeaUpdate({ id: ideaId, title: 'Idea', marks: { vibe: 'x' }, expectedRevision: 1 }),
    { code: 'invalid_idea' },
  );
  assert.throws(
    () =>
      parseIdeaUpdate({
        id: ideaId,
        title: 'Idea',
        marks: { goal: 'x'.repeat(401) },
        expectedRevision: 1,
      }),
    { code: 'invalid_idea' },
  );
});
