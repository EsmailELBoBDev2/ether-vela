type Video = Pick<HTMLVideoElement, 'videoHeight' | 'currentTime' | 'paused' | 'seeking' |
  'playbackRate' | 'getVideoPlaybackQuality'>;

interface WindowStart {
  at: number;
  total: number;
  dropped: number;
}

/** MSE can present a different height from the rendition currently being fetched.
 * Only consecutive bad windows at the presented height constrain Auto. */
export class DecoderPressure {
  private height = 0;
  private settleUntil = 0;
  private baseline?: WindowStart;
  private previousBad = false;
  private lastPosition = -1;
  private expires = new Map<number, number>();

  reset() {
    this.height = 0;
    this.lastPosition = -1;
    this.baseline = undefined;
    this.previousBad = false;
  }

  observe(video: Video, visible: boolean, now: number) {
    if (!visible || video.paused || video.seeking || !(video.playbackRate > 0) || !video.videoHeight) {
      this.reset();
      return;
    }
    if (this.height !== video.videoHeight) {
      this.reset();
      this.height = video.videoHeight;
      this.settleUntil = now + 2000;
    }
    const advancing = video.currentTime > this.lastPosition;
    this.lastPosition = video.currentTime;
    if (!advancing) {
      this.baseline = undefined;
      this.previousBad = false;
      return;
    }
    if (now < this.settleUntil) return;
    const quality = video.getVideoPlaybackQuality?.();
    if (!quality) return;
    const sample = { at: now, total: quality.totalVideoFrames,
      dropped: quality.droppedVideoFrames };
    const start = this.baseline;
    if (!start || sample.total < start.total || sample.dropped < start.dropped) {
      this.baseline = sample;
      this.previousBad = false;
      return;
    }
    const frames = sample.total - start.total;
    if (now - start.at < 1000 || frames < 30) return;
    const lost = sample.dropped - start.dropped;
    const bad = lost <= frames && lost > frames * 0.05;
    if (bad && this.previousBad) this.expires.set(this.height, now + 60_000);
    this.previousBad = bad;
    this.baseline = sample;
  }

  blockedHeight(now: number) {
    for (const [height, until] of this.expires) {
      if (now >= until) this.expires.delete(height);
    }
    return Math.min(...this.expires.keys());
  }
}
