/**
 * The toast queue: one toast visible at a time, in arrival order, so two messages never
 * overlap. Pure (no timers, no DOM): the component that shows the visible toast runs its
 * timer, keyed by the toast's id, and calls dismiss(id) when it expires.
 */

export const SUCCESS_TOAST_MS = 2500;
export const ERROR_TOAST_MS = 6000;
/** Toasts waiting behind the visible one; the oldest waiting toast is dropped beyond this. */
export const MAX_WAITING_TOASTS = 3;

export interface ToastInput {
  /** Who shows it (one StatusMessage instance); a source has at most one toast. */
  source: string;
  text: string;
  error: boolean;
}

export interface Toast extends ToastInput {
  id: number;
}

export function toastDuration(toast: { error: boolean }): number {
  return toast.error ? ERROR_TOAST_MS : SUCCESS_TOAST_MS;
}

export interface ToastQueue {
  /** Adds a toast, or replaces the source's toast in place (with a new id). */
  push(input: ToastInput): Toast;
  /** Removes the toast with this id; an old id (already replaced) does nothing. */
  dismiss(id: number): void;
  dismissSource(source: string): void;
  current(): Toast | null;
  size(): number;
  subscribe(listener: () => void): () => void;
}

export function createToastQueue(): ToastQueue {
  let toasts: Toast[] = [];
  let nextId = 1;
  const listeners = new Set<() => void>();

  const update = (next: Toast[]) => {
    toasts = next;
    for (const listener of listeners) listener();
  };

  return {
    push(input) {
      const toast: Toast = { ...input, id: nextId++ };
      const index = toasts.findIndex((t) => t.source === input.source);
      if (index !== -1) {
        update(toasts.map((t, i) => (i === index ? toast : t)));
        return toast;
      }
      const next = [...toasts, toast];
      // Keep the visible toast (index 0); drop the oldest waiting ones.
      while (next.length > MAX_WAITING_TOASTS + 1) next.splice(1, 1);
      update(next);
      return toast;
    },
    dismiss(id) {
      if (toasts.some((t) => t.id === id)) update(toasts.filter((t) => t.id !== id));
    },
    dismissSource(source) {
      if (toasts.some((t) => t.source === source)) {
        update(toasts.filter((t) => t.source !== source));
      }
    },
    current: () => toasts[0] ?? null,
    size: () => toasts.length,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** The app's one queue: every StatusMessage shares it. */
let shared: ToastQueue | null = null;
export function sharedToastQueue(): ToastQueue {
  shared ??= createToastQueue();
  return shared;
}
