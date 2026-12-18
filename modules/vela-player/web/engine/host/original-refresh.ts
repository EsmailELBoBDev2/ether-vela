import type { MediaFetch } from '../media-auth';
import { originalLostResponse } from '../original-lost';
import { cancelled, type Generation } from '../session';
import { emitHostEvent, publishHostState } from './events';
import { resetMedia } from './media';
import { readPosition } from './position';
import type { HostContext } from './state';

const pendingRefresh = new WeakMap<HostContext, Pick<Generation, 'sessionId' | 'source'>>();

export function originalRefreshPending(context: HostContext, token: Generation) {
  const pending = pendingRefresh.get(context);
  return pending?.sessionId === token.sessionId && pending.source === token.source;
}

export function refreshLostOriginal(context: HostContext, token: Generation, position?: number) {
  const session = context.session.current;
  // An authorized in-place seek can advance the seek counter while retaining
  // the same playlist producer and cancellation signal.
  if (!session || token.signal.aborted || context.session.controller.token().signal !== token.signal ||
      originalRefreshPending(context, token)) return;
  const positionSeconds = position ?? context.session.pendingSeek?.position ?? readPosition(context);
  pendingRefresh.set(context, { sessionId: token.sessionId, source: token.source });
  context.session.controller.suspend();
  resetMedia(context);
  context.playback.resumePosition = positionSeconds;
  context.playback.status = 'loading';
  context.playback.failure = null;
  emitHostEvent(context, { type: 'session-refresh', sessionId: session.id,
    reason: 'original_lost', positionSeconds, sourceGeneration: token.source });
  publishHostState(context, true);
}

export function refreshLostPlaylist(context: HostContext, token: Generation): MediaFetch {
  const fetcher = context.surface.mediaAccess?.fetch ?? fetch;
  return async (url, init) => {
    cancelled(token.signal);
    const response = await fetcher(url, init);
    if (originalLostResponse(response)) {
      void response.body?.cancel().catch(() => {});
      refreshLostOriginal(context, token);
      cancelled(token.signal);
    }
    return response;
  };
}
