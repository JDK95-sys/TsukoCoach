import type { Config, Context } from '@netlify/functions';
import { transaction, prune } from './_shared/pilot.ts';
import { configuration, sessionStore } from './_shared/platform.ts';

export default async (_request: Request, context: Context) => {
  const { closesAt, access } = configuration();
  await transaction(sessionStore(context), state => prune(state, Date.now(), closesAt, access));
};
export const config: Config = { schedule: '@daily' };
