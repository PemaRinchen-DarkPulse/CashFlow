// Dialogs are drawn by DialogHost (mounted once in the root layout) so they match the rest of the app,
// instead of the plain system alert.
export type Dialog = {
  title: string;
  message: string;
  /** Label of the main button. */
  action: string;
  /** Present for a question; absent for a plain notice that only needs OK. */
  onConfirm?: () => void;
};

let current: Dialog | null = null;
const listeners = new Set<() => void>();

const show = (dialog: Dialog | null) => {
  current = dialog;
  listeners.forEach((listener) => listener());
};

export const dialogStore = {
  get: () => current,
  close: () => show(null),
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

// Asks before something destructive.
export function confirm(title: string, message: string, action: string, onConfirm: () => void) {
  show({ title, message, action, onConfirm });
}

// Tells the person something and waits for OK.
export function notify(title: string, message: string) {
  show({ title, message, action: 'OK' });
}
