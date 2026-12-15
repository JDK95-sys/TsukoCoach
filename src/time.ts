/** Saved conversations and reports show times in Brussels time, where the pilot runs, and say so. */
export const brusselsTime = (time: number) =>
  new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Europe/Brussels',
  }).format(new Date(time));
