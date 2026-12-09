import React from 'react';
import { useEditorStore } from '../store/useEditorStore';

interface ToastBannerProps {
  suppressed?: boolean;
}

/**
 * Isolated Toast notification subscribed directly to Zustand so transient feedback
 * messages never trigger re-renders of App.tsx or the 3D WebGL viewport.
 */
export const ToastBanner: React.FC<ToastBannerProps> = React.memo(({ suppressed = false }) => {
  const toast = useEditorStore((s) => s.toast);
  if (!toast || suppressed) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="studio-sheet animate-studio-pop pointer-events-none fixed bottom-[82px] md:bottom-[76px] left-1/2 z-50 -translate-x-1/2 rounded-full px-4 py-2 text-xs font-medium text-zinc-100 whitespace-nowrap max-w-[calc(100vw-24px)] truncate"
    >
      {toast}
    </div>
  );
});

ToastBanner.displayName = 'ToastBanner';
