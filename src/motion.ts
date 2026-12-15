import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { flushSync } from 'react-dom';

/**
 * Motion primitives shared by the studio. Everything here is progressive:
 * reduced-motion, older Safari and devices without pointer hover get the
 * same interface with the motion removed, never a broken one.
 */
const reducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = () =>
  typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;

/** Run a React state change inside a document view transition when the browser offers one. */
export function transition(update: () => void, name?: string) {
  const root = document.documentElement;
  const doc = document as Document & {
    startViewTransition?: (callback: () => void) => { finished: Promise<void> };
  };
  // Phones keep the lighter keyframe choreography: a document snapshot with
  // two live WebGL layers is a visible hitch on a handset, not a flourish.
  if (!doc.startViewTransition || reducedMotion() || !finePointer()) {
    update();
    return;
  }
  if (name) root.dataset.transition = name;
  try {
    const run = doc.startViewTransition(() => {
      flushSync(update);
    });
    run.finished.finally(() => {
      if (root.dataset.transition === name) delete root.dataset.transition;
    });
  } catch {
    delete root.dataset.transition;
    update();
  }
}

/**
 * The screen on stage. When the screen changes, the one leaving stays for its exit (`leaving`, a
 * duration from `exit`) before the next comes in, so screens change on a beat instead of in a cut.
 * The change is immediate with reduced motion and inside a document view transition, which
 * animates it itself.
 */
export function useStage<T extends string>(screen: T, exit: (from: T, to: T) => number) {
  const [stage, setStage] = useState({ shown: screen, leaving: 0 });
  if (screen === stage.shown) {
    // Back to the screen that was leaving: it simply stays.
    if (stage.leaving) setStage({ shown: screen, leaving: 0 });
  } else if (!stage.leaving) {
    const ms =
      reducedMotion() || document.documentElement.dataset.transition
        ? 0
        : exit(stage.shown, screen);
    setStage(ms > 0 ? { shown: stage.shown, leaving: ms } : { shown: screen, leaving: 0 });
  }
  useEffect(() => {
    if (!stage.leaving) return;
    const timer = setTimeout(() => setStage({ shown: screen, leaving: 0 }), stage.leaving);
    return () => clearTimeout(timer);
  }, [stage, screen]);
  return { shown: stage.shown, leaving: stage.leaving > 0 };
}

let observer: IntersectionObserver | undefined;
const pending = new WeakMap<Element, () => void>();
function observe(element: Element, reveal: () => void) {
  if (typeof IntersectionObserver === 'undefined') {
    reveal();
    return () => {};
  }
  observer ??= new IntersectionObserver(
    entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        pending.get(entry.target)?.();
        pending.delete(entry.target);
        observer?.unobserve(entry.target);
      }
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
  );
  pending.set(element, reveal);
  observer.observe(element);
  return () => {
    pending.delete(element);
    observer?.unobserve(element);
  };
}

/** Marks an element `data-reveal="in"` the first time it scrolls into view. */
export function useReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.dataset.reveal = 'out';
    if (reducedMotion()) {
      element.dataset.reveal = 'in';
      return;
    }
    // Items already in the viewport on mount reveal in the entrance choreography.
    const rect = element.getBoundingClientRect();
    if (rect.top < innerHeight * 0.92 && rect.bottom > 0) {
      element.dataset.reveal = 'in';
      return;
    }
    return observe(element, () => {
      element.dataset.reveal = 'in';
    });
  }, []);
  return ref;
}

/** True once the page has scrolled past the top band; drives the compact topbar. */
export function useScrolled(threshold = 28) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      setScrolled(scrollY > threshold);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    read();
    addEventListener('scroll', onScroll, { passive: true });
    return () => {
      removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }, [threshold]);
  return scrolled;
}

/** Light follows the pointer across glass surfaces (`--mx`, `--my` in percent). */
export function trackLight(event: ReactPointerEvent<HTMLElement>) {
  const box = event.currentTarget.getBoundingClientRect();
  event.currentTarget.style.setProperty(
    '--mx',
    `${(((event.clientX - box.left) / box.width) * 100).toFixed(1)}%`,
  );
  event.currentTarget.style.setProperty(
    '--my',
    `${(((event.clientY - box.top) / box.height) * 100).toFixed(1)}%`,
  );
}

/** A gentle magnetic pull toward a fine pointer. No-op for touch and reduced motion. */
export const magnetic = {
  onPointerMove(event: ReactPointerEvent<HTMLElement>) {
    if (!finePointer() || reducedMotion()) return;
    const box = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - box.left - box.width / 2) / box.width;
    const y = (event.clientY - box.top - box.height / 2) / box.height;
    event.currentTarget.style.setProperty('--pull-x', `${(x * 10).toFixed(2)}px`);
    event.currentTarget.style.setProperty('--pull-y', `${(y * 8).toFixed(2)}px`);
  },
  onPointerLeave(event: ReactPointerEvent<HTMLElement>) {
    event.currentTarget.style.removeProperty('--pull-x');
    event.currentTarget.style.removeProperty('--pull-y');
  },
};
