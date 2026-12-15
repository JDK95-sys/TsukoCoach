import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from './Icon';

/** A native modal dialog. Escape and a tap on the backdrop close it; `closing` keeps it on screen
 *  while it animates out, and `onClosed` follows once it has. Focus starts on the element marked
 *  `data-autofocus`, if there is one, and returns to what opened the dialog. */
export function Modal({
  title,
  close,
  closing = false,
  onClosed,
  children,
}: {
  title: string;
  close: () => void;
  closing?: boolean;
  onClosed?: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closed = useRef(onClosed);
  closed.current = onClosed;
  useEffect(() => {
    // React removes the dialog before this cleanup runs, so focus goes back to its opener by hand.
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const element = dialog.current;
    element?.showModal();
    element?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    return () => {
      element?.close();
      opener?.focus({ preventScroll: true });
    };
  }, []);
  // The exit animation's length comes from motion.css; with reduced motion there is none.
  useEffect(() => {
    if (!closing || !dialog.current) return;
    const seconds = parseFloat(getComputedStyle(dialog.current).animationDuration) || 0;
    if (!seconds) {
      closed.current?.();
      return;
    }
    const timer = setTimeout(() => closed.current?.(), seconds * 1000);
    return () => clearTimeout(timer);
  }, [closing]);
  return (
    <dialog
      ref={dialog}
      className={`modal${closing ? ' is-closing' : ''}`}
      aria-hidden={closing || undefined}
      onCancel={event => {
        event.preventDefault();
        close();
      }}
      onClick={event => {
        if (event.target === dialog.current) close();
      }}
      aria-labelledby="modal-title"
    >
      <div className="modal-head">
        <h2 id="modal-title">{title}</h2>
        <button className="icon-button" onClick={close} aria-label="Close dialog">
          <Icon name="close" />
        </button>
      </div>
      <div className="modal-body">{children}</div>
    </dialog>
  );
}

/**
 * A question asked inside a dialog, such as "Delete this conversation?". It opens in the flow of
 * the dialog, never over the content it is about, and scrolls itself into view.
 */
export function Confirm({
  label,
  className = 'delete-confirm',
  children,
}: {
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.scrollIntoView({
      block: 'nearest',
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  }, []);
  return (
    <div ref={panel} className={className} role="group" aria-label={label}>
      {children}
    </div>
  );
}
