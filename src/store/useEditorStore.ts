import { create } from 'zustand';

export interface ModalStackEntry {
  id: string;
  onClose: () => void;
}

interface EditorUiStoreState {
  /** Transient toast message — isolated in Zustand so showing a toast never re-renders App.tsx or Viewport3D */
  toast: string | null;
  toastTimerId: ReturnType<typeof setTimeout> | null;
  showToast: (message: string, durationMs?: number) => void;
  clearToast: () => void;

  /** LIFO stack of currently open dialogs/drawers for clean nested Escape handling */
  modalStack: ModalStackEntry[];
  pushModal: (id: string, onClose: () => void) => void;
  popModal: (id: string) => void;
  closeTopModal: () => boolean;
}

export const useEditorStore = create<EditorUiStoreState>((set, get) => ({
  toast: null,
  toastTimerId: null,

  showToast: (message: string, durationMs = 2400) => {
    const prevTimer = get().toastTimerId;
    if (prevTimer) clearTimeout(prevTimer);
    const nextTimer = setTimeout(() => {
      set({ toast: null, toastTimerId: null });
    }, durationMs);
    set({ toast: message, toastTimerId: nextTimer });
  },

  clearToast: () => {
    const prevTimer = get().toastTimerId;
    if (prevTimer) clearTimeout(prevTimer);
    set({ toast: null, toastTimerId: null });
  },

  modalStack: [],

  pushModal: (id, onClose) => {
    set((state) => {
      const filtered = state.modalStack.filter((m) => m.id !== id);
      return { modalStack: [...filtered, { id, onClose }] };
    });
  },

  popModal: (id) => {
    set((state) => {
      if (!state.modalStack.some((m) => m.id === id)) return state;
      return { modalStack: state.modalStack.filter((m) => m.id !== id) };
    });
  },

  closeTopModal: () => {
    const stack = get().modalStack;
    if (stack.length === 0) return false;
    const top = stack[stack.length - 1];
    set({ modalStack: stack.slice(0, -1) });
    top.onClose();
    return true;
  },
}));
