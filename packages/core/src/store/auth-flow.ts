/** Presentation navigation shared by every host. Authentication and tokens stay in Auth/Servers.
 * `add` is the welcome (Plex, or a server's address); `address` is typing that address. */
export type AuthStep = { page: 'choose' | 'add' | 'address' | 'plex' } | { page: 'signin' | 'code' | 'server-plex'; serverId: string };
export interface AuthFlow { step: AuthStep; history: AuthStep[] }
export type AuthFlowEvent = { type: 'add' | 'address' | 'plex' | 'back' | 'choose' } | { type: 'server'; serverId: string } | { type: 'sync-server'; serverId: string } | { type: 'code' | 'server-plex' } | { type: 'servers'; count: number };
export function initialAuthFlow(saved: number): AuthFlow {
  return { step: { page: saved ? 'choose' : 'add' }, history: [] };
}
/** Open the selected server's sign-in with a way back when there is another saved server. */
export function selectedAuthFlow(serverId: string, saved: number): AuthFlow {
  return { step: { page: 'signin', serverId }, history: saved > 1 ? [{ page: 'choose' }] : [] };
}
export function authFlow(state: AuthFlow, event: AuthFlowEvent): AuthFlow {
  if (event.type === 'choose') return { step: { page: 'choose' }, history: [] };
  if (event.type === 'sync-server') {
    if (state.step.page !== 'signin' || state.step.serverId === event.serverId) return state;
    return { ...state, step: { page: 'signin', serverId: event.serverId } };
  }
  if (event.type === 'back') return state.history.length ? { step: state.history[state.history.length - 1]!, history: state.history.slice(0, -1) } : state;
  if (event.type === 'servers') {
    if (state.history.length === 0 && (state.step.page === 'choose' || state.step.page === 'add')) return initialAuthFlow(event.count);
    // Saved server rows can arrive after the selected sign-in is already visible.
    if (event.count > 1 && (state.history[0] ?? state.step).page === 'signin') {
      return { ...state, history: [{ page: 'choose' }, ...state.history] };
    }
    return state;
  }
  const next: AuthStep = event.type === 'server' ? { page: 'signin', serverId: event.serverId }
    : (event.type === 'code' || event.type === 'server-plex') ? state.step.page === 'signin' ? { page: event.type, serverId: state.step.serverId } : state.step
    : { page: event.type };
  if (next === state.step || next.page === state.step.page && (next.page !== 'signin' || next.serverId === (state.step.page === 'signin' ? state.step.serverId : ''))) return state;
  return { step: next, history: [...state.history, state.step] };
}
