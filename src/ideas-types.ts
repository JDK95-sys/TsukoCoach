import { stages, type Stage } from './referee';

/** One AI idea a person is working through, and what they wrote at each of the four marks. */
export type Idea = {
  id: string;
  title: string;
  /** What the person settled at each mark, in their own words. A mark with text counts as reached. */
  marks: Partial<Record<Stage, string>>;
  createdAt: number;
  updatedAt: number;
  /** Goes up by one with every save, so an edit from another window can't be silently overwritten. */
  revision: number;
};
export type IdeaUpdate = {
  id: string;
  title: string;
  marks: Partial<Record<Stage, string>>;
  expectedRevision: number;
};
export const IDEA_LIMITS = { title: 100, mark: 400 } as const;
/** How many ideas one account can keep at once. */
export const MAX_IDEAS = 24;

/** How many of the four marks an idea has reached. */
export const reachedCount = (idea: Pick<Idea, 'marks'>) =>
  stages.filter(stage => idea.marks[stage]?.trim()).length;

/** The mark an idea is working toward: the first one not reached yet, or null once all four are. */
export const currentStage = (idea: Pick<Idea, 'marks'>): Stage | null =>
  stages.find(stage => !idea.marks[stage]?.trim()) ?? null;
