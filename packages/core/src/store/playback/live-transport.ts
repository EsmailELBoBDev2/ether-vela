import type { PlaybackPlan, SessionCommand } from '../../wire';

export type LiveTransportCommand =
  | { kind: 'pause' | 'resume' | 'goLive' }
  | { kind: 'seek'; positionSeconds: number };

interface PendingCommand {
  sessionId: string;
  result: Promise<boolean>;
}

/** Serialize live transport and resolve generations at dispatch so queued commands follow a retune. */
export class LiveTransport {
  private pending?: PendingCommand;
  private goLive?: PendingCommand;

  constructor(
    private readonly currentPlan: () => PlaybackPlan | null,
    private readonly key: () => string,
    private readonly dispatch: (sessionId: string, command: SessionCommand) => Promise<boolean>,
  ) {}

  retuning(sessionId: string): Promise<boolean> | undefined {
    return this.goLive?.sessionId === sessionId ? this.goLive.result : undefined;
  }

  send(sessionId: string, command: LiveTransportCommand): Promise<boolean> {
    const queue = this.pending?.sessionId === sessionId ? this.pending.result : Promise.resolve();
    const result = queue.then(() => {
      const plan = this.currentPlan();
      if (!plan?.live || plan.sessionId !== sessionId) return false;
      const sent = this.dispatch(sessionId, {
        ...command, sourceGeneration: plan.sourceGeneration, seekGeneration: plan.seekGeneration,
        idempotencyKey: this.key(),
      });
      if (command.kind !== 'goLive') return sent;
      this.goLive = { sessionId, result: sent };
      return sent.finally(() => {
        if (this.goLive?.result === sent) this.goLive = undefined;
      });
    });
    this.pending = { sessionId, result };
    void result.then(() => {
      if (this.pending?.result === result) this.pending = undefined;
    });
    return result;
  }
}
