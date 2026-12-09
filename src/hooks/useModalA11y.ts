import { useEffect, useId, useRef } from 'react';
import { useEditorStore } from '../store/useEditorStore';

/**
 * Registers an open modal/drawer on the global LIFO Escape stack, moves keyboard focus
 * cleanly into the dialog container, and restores focus to the trigger element on close.
 */
export function useModalA11y(open: boolean, onClose: () => void, customId?: string) {
  const autoId = useId();
  const modalId = customId ?? autoId;
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;

    const previouslyFocused =
      typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;

    useEditorStore.getState().pushModal(modalId, () => onCloseRef.current());

    // Focus dialog container cleanly if focus is not already inside it
    const raf =
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame(() => {
            const el = dialogRef.current;
            if (el && !el.contains(document.activeElement)) {
              el.focus({ preventScroll: true });
            }
          })
        : null;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const stack = useEditorStore.getState().modalStack;
      if (stack.length === 0) return;
      const top = stack[stack.length - 1];
      if (top.id === modalId) {
        e.preventDefault();
        e.stopPropagation();
        useEditorStore.getState().closeTopModal();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      if (raf !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(raf);
      }
      window.removeEventListener('keydown', handleKeyDown, true);
      useEditorStore.getState().popModal(modalId);
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [open, modalId]);

  return {
    dialogRef,
    dialogProps: {
      role: 'dialog' as const,
      'aria-modal': true as const,
      tabIndex: -1,
    },
  };
}
