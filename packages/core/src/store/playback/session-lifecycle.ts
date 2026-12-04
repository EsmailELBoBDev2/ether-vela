import type { PlaybackPlan } from '../../wire';

/** Recovery belongs to an established session. A failed recovery retains its previous plan for cleanup. */
export type SessionLifecycle =
  | { phase: 'unestablished'; abandoned: PlaybackPlan | null }
  | { phase: 'established'; abandoned: null }
  | { phase: 'recovering'; abandoned: PlaybackPlan | null };
