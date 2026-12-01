// Shared root Back exit-confirmation state machine: pressing Back at the root arms a short
// confirmation window instead of exiting the app on an accidental press; pressing Back again
// inside the window confirms the exit. Pure logic, shared across TV/native hosts.

export const EXIT_CONFIRM_WINDOW_MS = 2500;

export type ExitConfirmOutcome = 'confirm' | 'exit';

export interface ExitConfirmController {
  /** Handle a Back press at the root. Returns 'confirm' on the first press and 'exit' on a second
   * press within the confirmation window. */
  press(now: number): ExitConfirmOutcome;
  /** Whether the confirmation window is currently armed at `now`. */
  isArmed(now: number): boolean;
  /** Cancel any armed confirmation (for example when navigating away or backgrounding). */
  reset(): void;
}

export function createExitConfirm(windowMs = EXIT_CONFIRM_WINDOW_MS): ExitConfirmController {
  let armedUntil = 0;
  return {
    press(now) {
      if (armedUntil > 0 && now <= armedUntil) {
        armedUntil = 0;
        return 'exit';
      }
      armedUntil = now + windowMs;
      return 'confirm';
    },
    isArmed(now) {
      return armedUntil > 0 && now <= armedUntil;
    },
    reset() {
      armedUntil = 0;
    },
  };
}
