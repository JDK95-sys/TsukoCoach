import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react';
import { magnetic } from './motion';
import { messages, type ServiceStatus } from './api';
import { Icon } from './Icon';
import { ExampleProof } from './ExampleProof';
import { Orb, ORB_SQUARE } from './Orb';
import { FLIGHT, story } from './story';
import { CALL_MINUTES } from './limits';
import { HISTORY_DAYS } from './history-types';
import { deal, deck, examples, type Starter } from './starters';

type HomeProps = {
  status: ServiceStatus | null;
  statusError: boolean;
  perPerson: number | null;
  canTalk: boolean;
  startLabel: string;
  startDisabled: boolean;
  /** Whether the orb itself can start a conversation right now. */
  orbStarts: boolean;
  chosen: Starter | null;
  onChoose: (starter: Starter | null) => void;
  onStart: () => void;
  onPreview: () => void;
  onPrivacy: () => void;
};

// The scroll story, in steps of the story's scroll length (about 1.3 views each): the opening, one
// step per mark and the close. Each step shows one of the orb's forms along the story's sequence
// (story.ts): the field of stars for the opening, a mark's form for each mark, the orb again for the
// close. A form flies in over FLIGHT (story.ts) around each step boundary and holds for the rest of
// its step; the step's words change at the boundary, the old ones leaving over FADE before the new
// arrive.
const FADE = 0.12;
// The forms along the story, with the marks and without (story.ts numbers them).
const SEQUENCE = { marks: [0, 5, 1, 2, 3, 4, 0], plain: [0, 5, 1, 2, 3, 0] };
// A jump (a link, the page returning to its top) is not a scroll: the speed the orb sees is capped,
// in viewport heights per second.
const FASTEST = 6;
const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp = (t: number) => Math.min(1, Math.max(0, t));

/**
 * The place along the story's sequence at story position `p` (steps scrolled through the story),
 * for `steps` steps, where `top` is the story position at the top of the page. 0 is the living orb
 * of the hero. The opening's flight, from the orb into the field of stars, starts with the page's
 * first scroll and runs evenly with it until the field holds under the opening's heading. With
 * reduced motion each step shows its form at once.
 */
function morphAt(p: number, steps: number, reduced: boolean, top: number) {
  if (reduced) return p < 0 ? 0 : Math.min(steps, Math.floor(p) + 1);
  if (p <= top) return 0;
  if (p < FLIGHT / 2) return (p - top) / (FLIGHT / 2 - top);
  const boundary = Math.round(p);
  if (boundary >= 1 && boundary < steps && Math.abs(p - boundary) < FLIGHT / 2)
    return boundary + smooth((p - boundary + FLIGHT / 2) / FLIGHT);
  return Math.min(steps, Math.floor(p) + 1);
}

/**
 * Drives the scroll story: writes story.morph, story.at, story.velocity, story.focus and
 * story.horizon for the orb and the motes, and moves the hero's and each step's words in and out.
 * Section offsets are measured on resize; each frame only compares scrollY with them and writes
 * transform and opacity (and, when a layer crosses into or out of sight, a class that lets the
 * pointer through it). The loop runs while the page scrolls and stops once the velocity has settled.
 * While the story is mounted the page's scroll snaps to its holds (home.css html.snap-story), so a
 * stop in the middle of a flight settles on a stage instead of between two.
 */
function useScrollStory(marks: boolean) {
  const track = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = track.current;
    const section = root?.querySelector<HTMLElement>('.conversation-promise');
    const pin = section?.querySelector<HTMLElement>('.story-pin');
    const stage = root?.querySelector<HTMLElement>('.home-stage');
    if (!root || !section || !pin || !stage) return;
    story.forms = marks ? SEQUENCE.marks : SEQUENCE.plain;
    story.rings = marks ? 4 : 0;
    const steps = [...section.querySelectorAll<HTMLElement>('.story-step')];
    const hero = root.querySelector<HTMLElement>('.studio-hero');
    const rule = root.querySelector<HTMLElement>('.hero-rule');
    const steady = [
      ...root.querySelectorAll<HTMLElement>('.studio-hero :is(.lead, .hero-actions)'),
    ];
    const panels = root.querySelector<HTMLElement>('.home-panels');
    const end = root.querySelector<HTMLElement>('.home-end');
    const orb = stage.querySelector<HTMLElement>('.orb-frame');
    const progress = section.querySelector<HTMLElement>('.story-progress');
    const stats = section.querySelector<HTMLElement>('.home-stats');
    const lit = progress?.querySelector<HTMLElement>('b');
    const pills = [...(progress?.querySelectorAll<HTMLElement>('i') ?? [])];
    // The numbers count up once, the first time they come into view: from 0 to each true value
    // over 0.9 s, eased out, on frames of their own (the scroll loop stops once the page rests).
    // With reduced motion they simply stand. Each ends on the value React rendered, and so does a
    // count cut short, so the page never shows a number that isn't true.
    const digits = stats ? [...stats.querySelectorAll<HTMLElement>('dd')] : [];
    const values = digits.map(dd => Number(dd.textContent) || 0);
    let counting = 0,
      counted = false;
    const countUp = () => {
      const began = performance.now();
      const count = (now: number) => {
        const t = Math.min(1, (now - began) / 900),
          eased = 1 - Math.pow(1 - t, 3);
        digits.forEach((dd, k) => (dd.textContent = String(Math.round(values[k] * eased))));
        counting = t < 1 ? requestAnimationFrame(count) : 0;
      };
      counting = requestAnimationFrame(count);
    };
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const phone = matchMedia('(max-width: 760px)');
    const forms = steps.length - 2;
    let start = 0,
      unit = 1,
      top = -1,
      view = innerHeight,
      pinTop = 0,
      panelsTop = Infinity,
      drop = 0,
      heroDrop = 0,
      overflow = 0,
      endBottom = Infinity,
      endRise = 0,
      stageHeight = 0,
      stride = 0,
      centre = [0, 0, 0];
    let frame = 0,
      last = 0,
      lastY = scrollY,
      resting = 0,
      held = '',
      formed = false;
    const shown = steps.map(() => ({ opacity: -1, shift: NaN, gone: false }));
    let placed = '',
      heroGone = false,
      statsShown = -1;
    const marked = { along: -1, seen: -1, passed: -1 },
      heroShown = { opacity: -1, lift: -1 };
    const tick = (now: number) => {
      frame = 0;
      const y = scrollY;
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60;
      last = now;
      if (dt > 0) {
        const speed = Math.max(-FASTEST, Math.min(FASTEST, (y - lastY) / view / dt));
        story.velocity += (speed - story.velocity) * (1 - Math.exp(-dt / 0.12));
      }
      resting = y === lastY ? resting + dt : 0;
      lastY = y;
      const p = (y - start) / unit,
        still = reduced.matches,
        release = start + steps.length * unit;
      story.morph = morphAt(p, steps.length, still, top);
      story.at = p;
      const opacities = steps.map((step, k) => {
        // The opening's heading fades in only over the last quarter step before it pins, once it has
        // risen past the orb, so it never crosses the orb as it opens into the field.
        const enter = k === 0 ? clamp((p + 0.25) / 0.25) : clamp((p - k) / FADE),
          leave = k === steps.length - 1 ? 1 : clamp((k + 1 - p) / FADE);
        const opacity = still
          ? +((k === 0 || p >= k) && (k === steps.length - 1 || p < k + 1))
          : smooth(Math.min(enter, leave));
        // The close's words scroll up with the story once it lets go of its pin: they go over the
        // first 36 px of that scroll, before they could reach the bar (the heading starts at least
        // that far under it). The numbers at the foot keep their own, later, fade (below).
        const gone =
          k === steps.length - 1
            ? still
              ? +(y - release < 36)
              : smooth(clamp(1 - (y - release) / 36))
            : 1;
        const visible = opacity * gone;
        const shift = still ? 0 : Math.round(((1 - enter) * 28 - (1 - leave) * 28) * 10) / 10;
        const was = shown[k];
        if (Math.abs(was.opacity - visible) > 0.004 || was.shift !== shift) {
          was.opacity = visible;
          was.shift = shift;
          step.style.opacity = visible.toFixed(3);
          step.style.transform = shift ? `translate3d(0, ${shift}px, 0)` : '';
        }
        // A step out of sight lets the pointer through, so its link can't be pressed unseen.
        if (was.gone !== visible < 0.02) step.classList.toggle('is-gone', (was.gone = !was.gone));
        return opacity;
      });
      // The hero's words fade as they leave. On a wide screen the headline and the captions on the
      // left keep their place, drifting up at 30 % of the scroll (the rule behind the orb with
      // them), while the lead and the keys on the right scroll as the page does, so a key scrolled
      // into view stays where it was put; they hold at a third of their light until the opening's
      // heading is half lit, so the view is never empty. On a phone, where they are stacked under
      // the orb, they scroll as the page does and go within a quarter of a view, before they could
      // rise across it. A hero taller than the view (a long note on a small phone) first scrolls
      // as it is, until its foot and its key are in view. With reduced motion the words simply go
      // once the page has scrolled a little past that.
      const past = Math.max(0, y - overflow),
        heroOpacity = still
          ? +(past < view * 0.3)
          : Math.round(
              100 *
                (phone.matches
                  ? 1 - smooth(clamp(past / (view * 0.25)))
                  : Math.min(
                      1 - 0.65 * smooth(clamp(past / (view * 0.5))),
                      1 - clamp((opacities[0] - 0.5) / 0.3),
                    )),
            ) / 100,
        lift = still || phone.matches ? 0 : Math.round(0.7 * Math.min(past, view));
      if (heroOpacity !== heroShown.opacity || lift !== heroShown.lift) {
        heroShown.opacity = heroOpacity;
        heroShown.lift = lift;
        for (const layer of [hero, rule])
          if (layer) {
            layer.style.opacity = heroOpacity === 1 ? '' : String(heroOpacity);
            layer.style.transform = lift ? `translate3d(0, ${lift}px, 0)` : '';
          }
        // The lead and the keys take the drift back (`translate` composes with the entrance
        // animation's transform rather than being overridden by it).
        for (const layer of steady) layer.style.translate = lift ? `0 ${-lift}px` : '';
        if (hero && heroGone !== heroOpacity < 0.05)
          hero.classList.toggle('is-gone', (heroGone = !heroGone));
      }
      // The numbers come with the close, and go as the starting points rise toward them, before
      // they could pass under the bar.
      const numbers =
        opacities[opacities.length - 1] *
        (still
          ? +(panelsTop - y > view * 0.42)
          : smooth(clamp((panelsTop - y - view * 0.3) / (view * 0.25))));
      if (stats && Math.abs(numbers - statsShown) > 0.004) {
        stats.style.opacity = (statsShown = numbers).toFixed(3);
        stats.classList.toggle('is-gone', numbers < 0.02);
      }
      if (numbers > 0.05 && !counted) {
        counted = true;
        if (!still) countUp();
      }
      // A mark's form is not a way in: only the orb itself starts a call.
      const form = story.morph > 0.05 && story.morph < steps.length - 0.05;
      if (form !== formed) stage.classList.toggle('is-form', (formed = form));
      // In the hero the orb sits a little low (--hero-drop), clear of the headline; in the story it
      // drops a little under the headings (--story-drop); from the close on it settles smaller,
      // between its heading and the numbers. When the story lets go of its pin the orb leaves with
      // it, so nothing in the close scrolls across it. Once it is out of view above and the
      // starting points have passed under the bar, it rides in with the end band instead, whole
      // again and low, so that at the foot of the page it rises out of the footer's edge (the
      // horizon, below which it does not draw) with --end-rise of its height above it, under the
      // band's heading and keys. The orb is drawn on a canvas that covers the whole view; the page
      // moves only its square (.orb-frame), and the canvas follows it (story.focus).
      const inStory = still ? +(p >= 0) : smooth(clamp((p - top) / (FLIGHT / 2 - top)));
      const settle = still ? +(p >= forms + 1) : smooth(clamp((p - forms - 0.75) / 0.3));
      const after = panelsTop <= y + pinTop,
        side = Math.max(1, centre[2]),
        leave = !after && y > release ? (y - release) / side : 0,
        horizon = endBottom - y,
        lifted = Math.min(0, horizon - stageHeight),
        risen =
          horizon -
          (endRise * 2 * ORB_SQUARE.radius - ORB_SQUARE.radius - (0.5 - ORB_SQUARE.centre)) * side;
      const lower = after
        ? ((risen - centre[1]) / side) * 100
        : ((1 - inStory) * heroDrop + inStory * (1 - settle) * drop + settle * 0.04 - leave) * 100;
      const scale = after ? 1 : 1 - 0.28 * settle;
      const place =
        lower || scale !== 1
          ? `translate3d(0, ${lower.toFixed(2)}%, 0) scale(${scale.toFixed(3)})`
          : '';
      if (orb && place !== placed) orb.style.transform = placed = place;
      // Where the orb now sits, for the canvas it is drawn on and the motes that turn round it, and
      // the edge it rises from.
      story.focus[0] = centre[0];
      story.focus[1] = centre[1] + (lower / 100) * centre[2];
      story.focus[2] = centre[2] * scale;
      story.horizon = horizon;
      // The stage keeps the canvas on the view: at the very foot of the page, where the footer would
      // lift the pinned stage, it is held down again. While the orb is wholly out of view (it has
      // left with the story, and the end band has not yet brought it back) the stage steps out, so
      // the orb, which pauses when it is out of view, stops drawing.
      const reach = 0.55 * story.focus[2],
        away = story.focus[1] + reach < 0 || story.focus[1] - reach > view,
        hold = away
          ? 'translate3d(0, -300%, 0)'
          : lifted < 0
            ? `translate3d(0, ${(-lifted).toFixed(1)}px, 0)`
            : '';
      if (hold !== held) stage.style.transform = held = hold;
      // The marks' progress: one pill per form, the lit one travelling with each flight; the pills
      // it has left turn white, the ones ahead stay dim.
      const along =
          Math.round(Math.min(forms - 1, Math.max(0, (story.morph || 2) - 2)) * 1000) / 1000,
        seen = Math.round(clamp((p - 0.75) / 0.25) * (1 - settle) * 1000) / 1000,
        passed = Math.round(along);
      if (progress && lit && (along !== marked.along || seen !== marked.seen)) {
        marked.along = along;
        marked.seen = seen;
        progress.style.opacity = String(seen);
        lit.style.transform = `translate3d(${(along * stride).toFixed(1)}px, 0, 0)`;
      }
      if (passed !== marked.passed) {
        marked.passed = passed;
        pills.forEach((pill, k) => pill.classList.toggle('is-passed', k < passed));
      }
      if (Math.abs(story.velocity) < 0.002 && resting > 0.25) {
        story.velocity = 0;
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    const schedule = () => {
      if (frame) return;
      last = 0;
      frame = requestAnimationFrame(tick);
    };
    const measure = () => {
      const y = scrollY;
      view = innerHeight;
      pinTop = parseFloat(getComputedStyle(pin).top) || 0;
      const box = section.getBoundingClientRect();
      start = box.top + y - pinTop;
      unit = Math.max(1, (box.height - pin.offsetHeight) / steps.length);
      top = Math.min(-0.05, -start / unit);
      const look = orb ? getComputedStyle(orb) : null;
      drop = parseFloat(look?.getPropertyValue('--story-drop') ?? '') || 0;
      heroDrop = parseFloat(look?.getPropertyValue('--hero-drop') ?? '') || 0;
      endRise = parseFloat(look?.getPropertyValue('--end-rise') ?? '') || 0;
      endBottom = end ? end.getBoundingClientRect().bottom + y : Infinity;
      stageHeight = stage.offsetHeight;
      // How far the hero runs past the foot of the view, untransformed.
      overflow = hero
        ? Math.max(
            0,
            root.getBoundingClientRect().top + y + hero.offsetTop + hero.offsetHeight - view,
          )
        : 0;
      // The orb's square, untransformed: centred across the view, at --orb-at of the view under the
      // bar (the stage itself covers the whole view).
      centre = orb ? [innerWidth / 2, parseFloat(look!.top) || 0, orb.offsetWidth] : [0, 0, 0];
      const segment = progress?.querySelector('i');
      stride = segment ? segment.getBoundingClientRect().width + 8 : 0;
      if (panels) panelsTop = panels.getBoundingClientRect().top + y;
      statsShown = -1;
      schedule();
    };
    const sizes = new ResizeObserver(measure);
    sizes.observe(root);
    addEventListener('resize', measure);
    addEventListener('scroll', schedule, { passive: true });
    reduced.addEventListener('change', schedule);
    measure();
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(counting);
      digits.forEach((dd, k) => (dd.textContent = String(values[k])));
      sizes.disconnect();
      removeEventListener('resize', measure);
      removeEventListener('scroll', schedule);
      reduced.removeEventListener('change', schedule);
      story.morph = 0;
      story.at = 0;
      story.velocity = 0;
      story.focus = [0, 0, 0];
      story.forms = [0];
      story.horizon = Infinity;
      story.rings = 0;
    };
  }, [marks]);
  // The page's scroll snaps to the story's holds while the home page is shown (home.css
  // html.snap-story). A layout effect, so the class comes off in the very commit that takes the
  // page away, before App.tsx's own layout effect scrolls the next screen to its top: a passive
  // cleanup ran after that scroll, when the root was still a mandatory snap container whose only
  // area left was the footer, and Chromium snapped the new screen straight to its foot.
  useLayoutEffect(() => {
    document.documentElement.classList.add('snap-story');
    return () => {
      document.documentElement.classList.remove('snap-story');
    };
  }, []);
  return track;
}

/**
 * The studio's front page: one orb drawn over the whole view behind a scroll story. The hero and
 * the way in, the four marks as the orb's forms, a few true numbers in the open, the starting
 * points as the page's only cards and the privacy line under them, and a close where the orb
 * itself is the way in.
 */
export function Home({
  status,
  statusError,
  perPerson,
  canTalk,
  startLabel,
  startDisabled,
  orbStarts,
  chosen,
  onChoose,
  onStart,
  onPreview,
  onPrivacy,
}: HomeProps) {
  const marks = Boolean(status?.marks);
  const track = useScrollStory(marks);
  const starter = useRef<HTMLDivElement>(null);
  const shown = useRef(chosen);
  useEffect(() => {
    // Bring the chosen line and its button into view when they open below the fold. Only a new
    // choice scrolls: coming back to the studio with a line already chosen starts at the top.
    if (shown.current === chosen) return;
    shown.current = chosen;
    const box = chosen ? starter.current?.getBoundingClientRect() : undefined;
    if (box && box.bottom > innerHeight - 16)
      window.scrollBy({
        top: box.bottom - innerHeight + 24,
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
  }, [chosen]);
  const dealt = chosen !== null && deck.includes(chosen);
  const availability = !status?.ready
    ? statusError
      ? 'Tsuko can’t be reached right now. You can still explore the interface.'
      : !status
        ? ''
        : 'Explore the interface while voice access is being prepared.'
    : status.signedIn && status.availability
      ? status.availability.blockedReason
        ? messages[status.availability.blockedReason]
        : `${status.availability.callsLeft === null || perPerson === null ? 'Ready when you are' : `${status.availability.callsLeft} of ${perPerson} conversation${perPerson === 1 ? '' : 's'} left today`}. Your pace. One idea at a time.`
      : '';
  // True numbers only: the marks a call can reach, its length (limits.ts, a maximum), the two
  // languages the consent dialog offers and how long saved text is kept (history-types.ts).
  const facts = [
    ...(marks ? [{ value: 4, label: 'Marks' }] : []),
    { value: CALL_MINUTES, label: 'Minutes per conversation' },
    { value: 2, label: 'Languages' },
    { value: HISTORY_DAYS, label: 'Days saved text is kept' },
  ];
  const index = (step: number) => String(step).padStart(2, '0');
  // The story's steps: the opening, one per mark and the close.
  const steps = (marks ? 4 : 3) + 2;

  return (
    <div className="home-track" ref={track}>
      {/* The top of the page's snap (home.css .hero-anchor): a box the scroll loop never moves,
          where the hero's top is before it is lifted. */}
      <i className="hero-anchor" aria-hidden="true" />
      <div className="home-stage">
        <Orb onActivate={orbStarts ? onStart : undefined} story />
      </div>
      <div className="home-edge" aria-hidden="true" />
      <div className="hero-rule" aria-hidden="true" />

      <section className="studio-hero" aria-label="Talk to Tsuko">
        <div className="hero-copy">
          <h1>
            <span className="line">
              <span>Bring ambition.</span>
            </span>{' '}
            <span className="line">
              <span>
                <em>Expect pushback.</em>
              </span>
            </span>
          </h1>
        </div>
        <div className="hero-kicker">Your business sparring partner</div>
        {/* The lead sits in the open: on a wide screen three large light lines at the right of the
            headline; on a phone the first line is a statement in the headline's own voice under
            the orb and the other two its supporting lines (home.css). */}
        <p className="lead">
          <span className="lead-open">
            Talk through a business idea, out loud.
            <br />
          </span>
          <span className="lead-rest">
            Tsuko asks the questions <br className="lead-break" />
            you might skip.
            <br />
            <span className="hero-promise">Your next move, considered.</span>
          </span>
        </p>
        {/* The marks: one row of four small chips of white frost in the accent's ink (home.css). */}
        <p className="hero-tags" aria-hidden="true">
          <span>Goal</span>
          <span>Weak spot</span>
          <span>Better plan</span>
          <span>Test</span>
        </p>
        <p className="availability-note" aria-live="polite">
          {availability}
        </p>
        {/* The call to action comes first, then the small capsule to the example. */}
        <div className="hero-actions">
          <button
            className="primary-button start-button"
            onClick={onStart}
            disabled={startDisabled}
            aria-busy={!status && !statusError ? true : undefined}
            {...magnetic}
          >
            <span className="start-label">{startLabel}</span>
            <span className="start-cell" aria-hidden="true">
              <Icon name={canTalk ? 'mic' : 'arrow'} size={18} />
            </span>
          </button>
          <button className="preview-link" onClick={onPreview}>
            <span className="preview-play" aria-hidden="true">
              <Icon name="play" size={12} />
            </span>
            Watch an example
          </button>
        </div>
      </section>

      <section
        className="conversation-promise"
        aria-label="The conversation"
        style={{ '--steps': steps } as CSSProperties}
      >
        <div className="story-pin">
          {marks ? (
            <>
              <div className="story-step story-open">
                <p>
                  Four marks.
                  <br />
                  <em>One conversation.</em>
                </p>
              </div>
              <div className="promise-marks">
                {[
                  ['Goal', 'Say what the idea should change.'],
                  ['Weak spot', 'Find what would break it.'],
                  ['Better plan', 'Leave with a sharper approach.'],
                  ['Test', 'One small step you can measure.'],
                ].map(([name, line], step) => (
                  <div className="story-step" key={name}>
                    <h2>
                      <span className="story-index">{index(step + 1)}</span>
                      <b>{name}</b>
                    </h2>
                    <p>{line}</p>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="story-step story-open">
                <p>
                  Say it out loud.
                  <br />
                  <em>See it differently.</em>
                </p>
              </div>
              {[
                'Bring a real question.',
                'Examine the assumptions.',
                'Find a small next step.',
              ].map((line, step) => (
                <div className="story-step story-plain" key={line}>
                  <h2>
                    <span className="story-index">{index(step + 1)}</span>
                    <span>{line}</span>
                  </h2>
                </div>
              ))}
            </>
          )}
          <div className="story-progress" aria-hidden="true">
            {Array.from({ length: marks ? 4 : 3 }, (_, at) => (
              <i key={at} />
            ))}
            <b />
          </div>
          <div className={`story-step story-close${marks ? '' : ' is-plain'}`}>
            {marks && (
              <p className="promise-note">
                Each mark lights up
                <br />
                as your call reaches it.
              </p>
            )}
          </div>
          <dl className="home-stats">
            {facts.map(fact => (
              <div key={fact.label}>
                <dt>{fact.label}</dt>
                <dd>{fact.value}</dd>
              </div>
            ))}
          </dl>
        </div>
        {/* One snap anchor at each hold's centre (home.css .story-anchor): the k-th sits (k + 0.5)
            story units down the section, where the k-th step's form holds. */}
        {Array.from({ length: steps }, (_, k) => (
          <i
            key={k}
            className="story-anchor"
            aria-hidden="true"
            style={{ '--k': k } as CSSProperties}
          />
        ))}
      </section>

      <ExampleProof onPreview={onPreview} />

      <div className="home-panels">
        <section className="starting-points" aria-labelledby="starting-title">
          <h2 id="starting-title">Where shall we start?</h2>
          <p className="section-hint">
            Not sure how to begin? Pick one for a line you can open with.
          </p>
          <div className="prompt-grid">
            {examples.map((example, at) => (
              <button
                key={example.title}
                className={`prompt-card ${chosen === example ? 'chosen' : ''}`}
                aria-pressed={chosen === example}
                onClick={() => onChoose(chosen === example ? null : example)}
              >
                <span className="prompt-index" aria-hidden="true">
                  {index(at + 1)}
                </span>
                <div>
                  <h3>{example.title}</h3>
                  <p>{example.subtitle}</p>
                </div>
                <span className="prompt-pick" aria-hidden="true">
                  <Icon name={chosen === example ? 'check' : 'close'} size={16} />
                </span>
              </button>
            ))}
          </div>
          <button className="deal-button" onClick={() => onChoose(deal(chosen))}>
            <Icon name="deal" size={18} />
            {dealt ? 'Deal another challenge' : 'Or deal me a challenge'}
          </button>
          {chosen && (
            <div
              className={`starter${dealt ? ' is-dealt' : ''}`}
              key={chosen.prompt}
              ref={starter}
              aria-live="polite"
            >
              <span>{dealt ? 'Dealt challenge' : 'Your opening line'}</span>
              {dealt && <h3>{chosen.title}</h3>}
              <p>“{chosen.prompt}”</p>
              <button className="primary-button" onClick={onStart} disabled={startDisabled}>
                <span className="start-label">{canTalk ? 'Begin with this line' : startLabel}</span>
                <span className="start-cell" aria-hidden="true">
                  <Icon name="arrow" size={18} />
                </span>
              </button>
            </div>
          )}
        </section>

        {/* One quiet line with a tiny lock, and the way to the boundaries beside it (the consent
            dialog asks for fictional or public examples before any call). */}
        <section className="quiet-note" aria-label="Privacy">
          <p className="quiet-facts">
            <Icon name="lock" size={14} />
            This app does not record audio. Text history is optional.
          </p>
          <button onClick={onPrivacy}>
            Privacy & boundaries
            <Icon name="arrow" size={15} />
          </button>
        </section>
      </div>

      <section className="home-end" aria-labelledby="end-title">
        <h2 id="end-title">
          A little friction.
          <br />
          <em>Better thinking.</em>
        </h2>
        <div className="end-foot">
          {/* The orb below is the way in (its button is named "Talk to Tsuko"); this key only
              points at it, so it stays out of the accessibility tree and the tab order. */}
          {orbStarts && (
            <span className="end-caption" aria-hidden="true" onClick={onStart}>
              <span className="start-label">Talk to Tsuko</span>
              <span className="start-cell">
                <Icon name="mic" size={18} />
              </span>
            </span>
          )}
          <button className="preview-link" onClick={onPreview}>
            <span className="preview-play" aria-hidden="true">
              <Icon name="play" size={12} />
            </span>
            Watch an example
          </button>
        </div>
      </section>
    </div>
  );
}
