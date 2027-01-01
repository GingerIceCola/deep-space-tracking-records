import { useCallback, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

interface PopoverProps {
  label: string;
  trigger: ReactNode;
  buttonClassName?: string;
  panelClassName?: string;
  align?: 'start' | 'end';
  placement?: 'bottom' | 'top';
  children: (close: (restoreFocus?: boolean) => void) => ReactNode;
}

export default function Popover({
  label,
  trigger,
  buttonClassName = '',
  panelClassName = '',
  align = 'end',
  placement = 'bottom',
  children,
}: PopoverProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  const close = useCallback((restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) buttonRef.current?.focus();
  }, []);

  // Layout effect: register the outside-pointer listener in the same commit that paints the
  // panel, so a pointerdown right after opening can never land before the listener exists.
  useLayoutEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close(true);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, close]);

  return (
    <div className="popover-root" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className={buttonClassName}
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        {trigger}
      </button>
      {open && (
        <div
          id={panelId}
          className={`popover-panel panel-surface is-raised ${align === 'start' ? 'is-start' : 'is-end'} ${placement === 'top' ? 'is-up' : ''} ${panelClassName}`.trim()}
          role="dialog"
          aria-label={label}
        >
          {children(close)}
        </div>
      )}
    </div>
  );
}
