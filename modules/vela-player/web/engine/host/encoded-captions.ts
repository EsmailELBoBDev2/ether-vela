import { CeaDecoder, type CaptionChange, type CaptionService } from '../core/demux/cea-decoder';
import type { TimedCaptionPairs } from '../init-codecs';
import type { HlsCaption } from '../hls';
import type { HostContext } from './state';
import { readPosition } from './position';
import { publishHostState } from './events';

export function startEncodedCaptions(context: HostContext) {
  const surface = context.surface.video.parentElement;
  if (!surface?.ownerDocument) return;
  const captions = new EncodedCaptions(
    surface,
    () => context.surface.video.seeking ? NaN : readPosition(context),
    () => context.surface.captionInsets?.bottom ?? 0,
    () => {
      if (context.media.encodedCaptions !== captions) return;
      captions.select(context.tracks.subtitle);
      publishHostState(context, true);
    },
  );
  context.media.encodedCaptions = captions;
  return captions;
}

function captionID({ codec, service }: CaptionService) {
  return `hls-${codec}-${service}`;
}

export class EncodedCaptions {
  private decoder = new CeaDecoder();
  private readonly history = new Map<string, CaptionChange[]>();
  private readonly facts = new Map<string, HlsCaption>();
  private clockTimer?: ReturnType<typeof setInterval>;
  private shown?: HTMLDivElement;
  private selected: string | null = null;
  private latestTime = -Infinity;

  constructor(
    private readonly surface: HTMLElement,
    private readonly position: () => number,
    private readonly bottomInset: () => number,
    private readonly changed: () => void,
  ) {}

  get tracks() {
    return [...this.facts].map(([id, { codec, service, name, language }]) => ({
      fact: { id, codec, captionService: service, label: name, language: language ?? '' },
      showing: this.selected === id,
    }));
  }

  declare(tracks: readonly HlsCaption[]) {
    if (!tracks.length) return;
    for (const track of tracks) this.facts.set(captionID(track), track);
    this.changed();
  }

  discontinuity(time: number) {
    // A new decode after a seek can start at the preceding random access point.
    // Older buffered cues still describe the media leading into that point.
    this.decoder = new CeaDecoder();
    this.latestTime = -Infinity;
    for (const history of this.history.values()) {
      while (history.length && history.at(-1)!.time >= time) history.pop();
      const previous = history.at(-1);
      if (previous?.text) history.push({ ...previous, time, text: '' });
    }
    this.draw();
  }

  samples(samples: readonly TimedCaptionPairs[]) {
    let discovered = false;
    for (const { time, pairs } of samples) {
      if (time < this.latestTime) continue;
      this.latestTime = time;
      for (const cue of this.decoder.push(time, pairs)) {
        const id = captionID(cue);
        if (!this.facts.has(id)) {
          this.facts.set(id, {
            codec: cue.codec, service: cue.service,
            name: cue.codec === 'cea-608' ? `CC${cue.service}` : `Service ${cue.service}`,
          });
          discovered = true;
        }
        const entries = this.history.get(id) ?? [];
        if (entries.at(-1)?.time === cue.time) entries[entries.length - 1] = cue;
        else entries.push(cue);
        // Keep live sessions bounded even if the caption channel is never selected.
        if (entries.length > 12_000) entries.splice(0, 2_000);
        this.history.set(id, entries);
      }
    }
    if (discovered) this.changed();
    this.draw();
  }

  select(id: string | null) {
    const selected = id && this.facts.has(id) ? id : null;
    if (selected === this.selected) return selected !== null;
    this.disposePresentation();
    this.selected = selected;
    if (!selected) return false;
    this.shown = this.surface.ownerDocument.createElement('div');
    this.shown.dataset.velaInStreamCaptions = '';
    Object.assign(this.shown.style, {
      position: 'absolute', left: '8%', right: '8%', bottom: '9%', zIndex: '2',
      textAlign: 'center', whiteSpace: 'pre-line', pointerEvents: 'none', color: 'white',
      font: '600 max(16px, 3cqh) system-ui', textShadow: '0 1px 3px black',
    });
    const text = this.shown.appendChild(this.surface.ownerDocument.createElement('span'));
    Object.assign(text.style, { background: 'rgba(0,0,0,.8)', boxDecorationBreak: 'clone', padding: '0 .25em' });
    this.surface.appendChild(this.shown);
    this.clockTimer = setInterval(() => this.draw(), 50);
    this.draw();
    return true;
  }

  private draw() {
    if (!this.shown || !this.selected) return;
    const times = this.history.get(this.selected) ?? [];
    const time = this.position();
    let low = 0;
    let high = times.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (times[middle].time <= time) low = middle + 1;
      else high = middle;
    }
    const text = times[low - 1]?.text ?? '';
    const content = this.shown.firstElementChild!;
    if (content.textContent !== text) content.textContent = text;
    this.shown.style.bottom = `max(9%, ${this.bottomInset()}px)`;
    this.shown.hidden = !text;
  }

  private disposePresentation() {
    clearInterval(this.clockTimer);
    this.shown?.remove();
    this.shown = undefined;
  }

  dispose() {
    this.disposePresentation();
    this.history.clear();
    this.facts.clear();
  }
}
