/**
 * Where the home page's scroll story stands, shared by the page (which writes it on scroll) and the
 * orb (which reads it every frame). The story is a sequence of the orb's forms, `forms`, by form:
 * 0 the living orb, 1 Goal, 2 Weak spot, 3 Better plan, 4 Test and 5 the field of stars that opens
 * the story. `morph` is a place along that sequence: a whole number shows its form, a fraction is a
 * flight between two neighbours. `at` is the story's own place, in steps scrolled since its layer
 * pinned, unrounded, so a form can keep moving while it holds (holdAt). velocity is the page's scroll
 * speed in viewport heights per second (signed), for streaks and wakes, and exactly 0 once the page
 * has come to rest. focus is where the orb's square sits in the view, [centre x, centre y, side] in
 * CSS pixels (side 0 when the page has no orb), so the motes behind it can turn round it. horizon is
 * where the page's last hairline sits in the view, in CSS pixels, which the orb rises from at the end.
 * rings is how many rings the close lights round the orb, one for each mark (none without).
 */
export const story = {
  morph: 0,
  at: 0,
  velocity: 0,
  focus: [0, 0, 0],
  forms: [0],
  horizon: Infinity,
  rings: 0,
};

/** The share of a story step that a flight takes, centred on the step's boundary; a form holds for the rest. */
export const FLIGHT = 0.5;

/**
 * How far the form at place `j` along the story's sequence is through its hold when the story stands
 * at `at`: 0 as it lands, 1 as it leaves, and held at either end through the flights on either side.
 */
export function holdAt(j: number, at: number) {
  return Math.min(1, Math.max(0, (at - (j - 1) - FLIGHT / 2) / (1 - FLIGHT)));
}

/** The form the story shows at place `at` along its sequence (rounded down). */
export function formAt(at: number) {
  const { forms } = story;
  return forms[Math.max(0, Math.min(forms.length - 1, Math.floor(at)))] ?? 0;
}

/**
 * The display's own frame interval in milliseconds: 16.7 at 60 Hz, 8.3 at 120, 33.3 when the system
 * holds the page to 30 frames a second (as iOS does in Low Power Mode). A steady 30 Hz display is not
 * a slow device, so the renderers judge their frames against it. Measured once, from the first frames
 * of the page: the second-shortest of 30 intervals, since busy frames only ever lengthen an interval.
 * Until then, 60 Hz.
 */
export const display = { interval: 1000 / 60, measured: false };
let measuring = false;
export function measureDisplay() {
  if (measuring) return;
  measuring = true;
  const intervals: number[] = [];
  let last = 0;
  const tick = (now: number) => {
    if (last && now > last) intervals.push(now - last);
    last = now;
    if (intervals.length < 30) {
      requestAnimationFrame(tick);
      return;
    }
    intervals.sort((a, b) => a - b);
    display.interval = Math.max(4, intervals[1]);
    display.measured = true;
  };
  requestAnimationFrame(tick);
}
