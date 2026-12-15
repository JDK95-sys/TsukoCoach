import { randomUUID } from 'node:crypto';
import { IDEA_LIMITS, MAX_IDEAS, type Idea, type IdeaUpdate } from '../../../src/ideas-types.ts';
import { stages, type Stage } from '../../../src/referee.ts';
import { RequestError, SESSION_ID } from './pilot.ts';

/** Everything one account keeps in its idea tracker, stored under the account's hashed ID. */
export type IdeaShelf = { ideas: Idea[] };
export interface IdeaStore {
  getWithMetadata(key: string): Promise<{ data: IdeaShelf; etag: string } | null>;
  setJSON(
    key: string,
    value: IdeaShelf,
    options: { onlyIfMatch: string } | { onlyIfNew: true },
  ): Promise<{ modified: boolean }>;
  delete(key: string): Promise<void>;
}
// The key comes only from the verified account (memberKey), never from a request field.
const shelfKey = (member: string) => `member/${member}`;
// Line breaks and tabs are fine in a mark; other control characters are not.
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

function text(value: unknown, limit: number, error: string) {
  if (typeof value !== 'string' || value.length > limit || CONTROL.test(value))
    throw new RequestError(400, error);
  return value.trim();
}
export function parseNewIdea(body: Record<string, unknown>) {
  if (Object.keys(body).join(',') !== 'title') throw new RequestError(400, 'invalid_idea');
  const title = text(body.title, IDEA_LIMITS.title, 'invalid_idea');
  if (!title) throw new RequestError(400, 'invalid_idea');
  return { title };
}
export function parseIdeaUpdate(body: Record<string, unknown>): IdeaUpdate {
  if (
    Object.keys(body).sort().join(',') !== 'expectedRevision,id,marks,title' ||
    typeof body.id !== 'string' ||
    !SESSION_ID.test(body.id) ||
    !Number.isInteger(body.expectedRevision) ||
    Number(body.expectedRevision) < 1 ||
    Number(body.expectedRevision) > 1_000_000 ||
    !body.marks ||
    typeof body.marks !== 'object' ||
    Array.isArray(body.marks)
  )
    throw new RequestError(400, 'invalid_idea');
  const title = text(body.title, IDEA_LIMITS.title, 'invalid_idea');
  if (!title) throw new RequestError(400, 'invalid_idea');
  const marks: Partial<Record<Stage, string>> = {};
  for (const [stage, value] of Object.entries(body.marks as Record<string, unknown>)) {
    if (!(stages as readonly string[]).includes(stage)) throw new RequestError(400, 'invalid_idea');
    const mark = text(value, IDEA_LIMITS.mark, 'invalid_idea');
    // An emptied mark is simply not reached.
    if (mark) marks[stage as Stage] = mark;
  }
  return { id: body.id, title, marks, expectedRevision: Number(body.expectedRevision) };
}

const newest = (ideas: Idea[]) => [...ideas].sort((a, b) => b.updatedAt - a.updatedAt);

export async function readIdeas(store: IdeaStore, member: string) {
  return newest((await store.getWithMetadata(shelfKey(member)))?.data.ideas ?? []);
}
/** Reads the account's shelf, changes it and writes it back only if nothing else wrote in between. */
async function change<T>(store: IdeaStore, member: string, mutate: (shelf: IdeaShelf) => T) {
  const key = shelfKey(member);
  for (let attempt = 0; attempt < 8; attempt++) {
    const existing = await store.getWithMetadata(key);
    const shelf = existing?.data ?? { ideas: [] };
    const value = mutate(shelf);
    const result = await store.setJSON(
      key,
      shelf,
      existing ? { onlyIfMatch: existing.etag } : { onlyIfNew: true },
    );
    if (result.modified) return value;
  }
  throw new RequestError(409, 'please_retry');
}
export function createIdea(
  store: IdeaStore,
  member: string,
  input: { title: string },
  now: number,
  id: string = randomUUID(),
) {
  return change(store, member, shelf => {
    if (shelf.ideas.length >= MAX_IDEAS) throw new RequestError(409, 'ideas_full');
    const idea: Idea = {
      id,
      title: input.title,
      marks: {},
      createdAt: now,
      updatedAt: now,
      revision: 1,
    };
    shelf.ideas.push(idea);
    return { idea };
  });
}
export function updateIdea(store: IdeaStore, member: string, input: IdeaUpdate, now: number) {
  return change(store, member, shelf => {
    const idea = shelf.ideas.find(item => item.id === input.id);
    if (!idea) throw new RequestError(404, 'idea_not_found');
    if (idea.revision !== input.expectedRevision) throw new RequestError(409, 'idea_conflict');
    idea.title = input.title;
    idea.marks = input.marks;
    idea.updatedAt = now;
    idea.revision++;
    return { idea: structuredClone(idea) };
  });
}
export function deleteIdea(store: IdeaStore, member: string, id: string) {
  return change(store, member, shelf => {
    shelf.ideas = shelf.ideas.filter(item => item.id !== id);
    return { deleted: true };
  });
}
/** Removes every idea of an account, as deleting the account does. */
export async function deleteAllIdeas(store: IdeaStore, member: string) {
  await store.delete(shelfKey(member));
}
