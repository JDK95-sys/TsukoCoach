// Limits the server enforces (netlify/functions/_shared/pilot.ts) and the app describes.

/** How long a call can last. */
export const CALL_SECONDS = 600;
export const CALL_MINUTES = CALL_SECONDS / 60;
/** How long a call that connected holds its place: its length and a minute more, even if it ends early. */
export const HOLD_SECONDS = CALL_SECONDS + 60;
/** How long the app waits for Call Tsuko on the ready screen, and for the voice to connect. */
export const READY_SECONDS = 300;
export const CONNECT_SECONDS = 45;
/** How long a call that hasn't connected yet holds its place: connecting, the ready screen, connecting
 *  again after Call Tsuko, and a little more. It counts only once it connects. */
export const WAIT_SECONDS = READY_SECONDS + 2 * CONNECT_SECONDS + 30;
/** The pilot: places for invited members and calls a day across everyone. One call runs at a time. */
export const PILOT_LIMITS = { places: 10, perDay: 50 } as const;
/** The shortest password the app accepts when someone sets one. */
export const PASSWORD_MIN = 12;

const words = 'zero one two three four five six seven eight nine ten eleven twelve'.split(' ');
/** A count as the copy writes it: "three calls", or "Ten minutes" to open a sentence. */
export function spell(count: number, capital = false) {
  const word = words[count] ?? String(count);
  return capital ? word[0].toUpperCase() + word.slice(1) : word;
}
