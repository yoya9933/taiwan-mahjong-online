import { useEffect, useRef, type ReactNode } from 'react';
import { ModalLayerStack } from './modalLayer';

const modalStack = new ModalLayerStack<symbol>();

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  '[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

interface ModalShellProps {
  labelledBy: string;
  describedBy?: string;
  className?: string;
  backdropClassName?: string;
  role?: 'dialog' | 'alertdialog';
  initialFocus?: 'dialog' | 'first-focusable';
  closeOnEscape?: boolean;
  onClose?: () => void;
  children: ReactNode;
}

export function ModalShell({
  labelledBy,
  describedBy,
  className = '',
  backdropClassName = 'modal-backdrop',
  role = 'dialog',
  initialFocus = 'dialog',
  closeOnEscape = true,
  onClose,
  children,
}: ModalShellProps) {
  const dialogRef = useRef<HTMLElement>(null);
  const tokenRef = useRef<symbol>(Symbol('modal'));
  const onCloseRef = useRef(onClose);
  const closeOnEscapeRef = useRef(closeOnEscape);
  onCloseRef.current = onClose;
  closeOnEscapeRef.current = closeOnEscape;

  useEffect(() => {
    const token = tokenRef.current;
    const dialog = dialogRef.current;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    modalStack.push(token);

    const getFocusable = (): HTMLElement[] => {
      if (!dialog) return [];
      return Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (el) => !el.hasAttribute('disabled') && el.getClientRects().length > 0,
      );
    };

    const initial = getFocusable();
    if (initialFocus === 'first-focusable' && initial.length > 0) {
      initial[0].focus();
    } else {
      dialog?.focus();
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!modalStack.isTop(token)) return;

      if (event.key === 'Escape') {
        if (closeOnEscapeRef.current && onCloseRef.current) {
          event.preventDefault();
          event.stopPropagation();
          onCloseRef.current();
        }
        return;
      }

      if (event.key !== 'Tab') return;
      const focusable = getFocusable();
      if (focusable.length === 0) {
        event.preventDefault();
        dialog?.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      const insideDialog = active instanceof Node && dialog?.contains(active);

      if (event.shiftKey) {
        if (!insideDialog || active === first || active === dialog) {
          event.preventDefault();
          last.focus();
        }
      } else if (!insideDialog || active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    const handleFocusIn = (event: FocusEvent) => {
      if (!modalStack.isTop(token)) return;
      const target = event.target;
      if (!(target instanceof Node) || dialog?.contains(target)) return;
      const focusable = getFocusable();
      (focusable[0] ?? dialog)?.focus();
    };

    document.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('focusin', handleFocusIn, true);

    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('focusin', handleFocusIn, true);
      modalStack.remove(token);
      if (previouslyFocused && previouslyFocused.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, []);

  return (
    <div className={backdropClassName}>
      <section
        ref={dialogRef}
        role={role}
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        tabIndex={-1}
        className={className}
      >
        {children}
      </section>
    </div>
  );
}
