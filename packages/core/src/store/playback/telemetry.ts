import type { ServerAdapter } from '../../adapter';
import type { Connection } from '../../adapter/connection';
import { VelaError } from '../../adapter/errors';
import type { Ack, PlaybackPlan, PlayerObservation } from '../../wire';
import type { Session } from '../session';

export interface LastPosition {
  sessionId: string;
  seconds: number;
  ended: boolean;
}

interface ObservationAuthority {
  adapter: ServerAdapter;
  owner?: { connection: Connection; viewer: string };
}

/** The player's last reported position and the reports other playback operations wait for. */
export class PlaybackTelemetry {
  private last?: LastPosition;
  private reporting: Promise<Ack | undefined> = Promise.resolve(undefined);

  constructor(
    private readonly session: Pick<Session, 'ready' | 'tokens'>,
    private readonly currentPlan: () => PlaybackPlan | null,
    private readonly retuning: (sessionId: string) => Promise<boolean> | undefined,
    private readonly readOnEnd: (sessionId: string) => void,
  ) {}

  get pending(): Promise<Ack | undefined> { return this.reporting; }

  position(sessionId: string): LastPosition | undefined {
    return this.last?.sessionId === sessionId ? this.last : undefined;
  }

  record(position: LastPosition): void {
    this.last = position;
  }

  report(sessionId: string, observation: PlayerObservation, held?: ObservationAuthority): Promise<Ack> {
    const ended = observation.state === 'ended';
    this.record({ sessionId, seconds: observation.positionSeconds, ended });
    const sent = (async () => {
      if (held?.owner && (await this.session.tokens(held.owner.connection))?.viewer.id !== held.owner.viewer) {
        throw new Error('Playback viewer changed');
      }
      const adapter = held?.adapter ?? (await this.session.ready()).adapter;
      try {
        return await adapter.reportObservation(sessionId, observation);
      } catch (error) {
        // A retune can retire the archive before its new generations are published.
        if (!(error instanceof VelaError) || (error.status !== 404 && error.status !== 410)) throw error;
        const goLive = this.retuning(sessionId);
        if (goLive && await goLive) return { accepted: true } as const;
        const current = this.currentPlan();
        if (current?.sessionId === sessionId && (current.sourceGeneration > observation.sourceGeneration
          || current.seekGeneration > observation.seekGeneration)) return { accepted: true } as const;
        throw error;
      }
    })();
    // Stop and queued handoff see the in-flight report before they release the session.
    this.reporting = sent.catch(() => undefined);
    if (ended) void sent.then(() => this.readOnEnd(sessionId), () => undefined);
    return sent;
  }
}
