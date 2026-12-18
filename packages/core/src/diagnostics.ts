import { redactMediaError } from '@vela/protocol/media-error';
import type { ClientDiagnosticsFeature, DiagnosticCategory, DiagnosticPlayback, DiagnosticReport } from '@vela/protocol/types';

export const DEFAULT_DIAGNOSTICS_MAX_BYTES = 256 * 1024;
export type DiagnosticHostFacts = Pick<DiagnosticReport, 'device' | 'decoders' | 'audio'> & {
  app: Omit<DiagnosticReport['app'], 'skin'>;
};

// Apply this to free text only. Collect structured playback facts by field, without copying
// server responses, headers, media grants or release/name/provider metadata into the ring.
export function redactDiagnosticText(value: string): string {
  return redactMediaError(value
    .replace(/(?:\bhttps?:)?\/\/[^\s<>"'\\]+/gi, text => {
      try {
        return new URL(text.startsWith('//') ? `https:${text}` : text).pathname;
      } catch {
        return '[media URL]';
      }
    })
    .replace(/\b(?:[\w-]+\.)*plex\.direct\b/gi, '[media host]')
    .replace(/\bmagnet:\?[^\s<>"']*/gi, '[media locator]')
    .replace(/\?[^\s<>"'\\]*/g, '')
    .replace(/\/[^\s<>"'\\]*#[^\s<>"'\\]*/g, text => text.split('#')[0]!)
    .replace(/["']?\b(?:authorization|proxy-authorization|x-emby-authorization|x-media-browser-authorization|cookie|set-cookie|(?:x-[\w-]+-)?(?:access[-_]?|refresh[-_]?|session[-_]?|id[-_]?)token|(?:x-)?api[-_]?key|x-media-browser-token|password)\b["']?\s*[:=][^\r\n]*/gi, '[redacted]')
    .replace(/["']?\b(?:release(?:[-_ ]?(?:origin|name|title))?|(?:indexer|provider|source)[-_ ]?name|indexer|provider|source[-_ ]?origin)\b["']?\s*[:=][^\r\n]*/gi, '[redacted]')
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[redacted]')
    .replace(/\bBasic\s+[A-Za-z0-9+/=]+/gi, 'Basic [redacted]'));
}

function redactStrings<T>(value: T): T {
  if (typeof value === 'string') return redactDiagnosticText(value) as T;
  if (Array.isArray(value)) return value.map(redactStrings) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactStrings(item)])) as T;
  }
  return value;
}

export class DiagnosticRing {
  private readonly lines: DiagnosticReport['log'] = [];
  private readonly events: DiagnosticPlayback[] = [];

  clear(): void {
    this.lines.length = 0;
    this.events.length = 0;
  }

  log(level: string, tag: string, message: string): void {
    this.lines.push(redactStrings({ at: new Date().toISOString(), level, tag, message: message.slice(0, 8192) }));
    if (this.lines.length > 500) this.lines.shift();
  }

  playback(event: Omit<DiagnosticPlayback, 'at'>): void {
    this.events.push(redactStrings({ ...event, at: new Date().toISOString() }));
    if (this.events.length > 10) this.events.shift();
  }

  report(host: DiagnosticHostFacts, skin: string, category: DiagnosticCategory, note?: string): DiagnosticReport {
    return {
      generation: 1,
      category,
      app: redactStrings({ ...host.app, skin }),
      device: redactStrings(host.device),
      decoders: redactStrings(host.decoders),
      audio: redactStrings(host.audio),
      playback: this.events.slice(),
      log: this.lines.slice(),
      note: note?.trim() ? redactDiagnosticText(note.trim().slice(0, 500)) : undefined,
    };
  }
}

// JSON.stringify escapes lone surrogates. Count the UTF-8 bytes of the resulting string without
// depending on TextEncoder, which is unavailable in some native JS runtimes.
export function diagnosticBytes(value: unknown): number {
  let bytes = 0;
  for (const character of JSON.stringify(value)) {
    const code = character.codePointAt(0)!;
    bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
  }
  return bytes;
}

export function fitDiagnosticReport(report: DiagnosticReport, maxBytes = DEFAULT_DIAGNOSTICS_MAX_BYTES): DiagnosticReport {
  const fitted = { ...report };
  let bytes = diagnosticBytes(fitted);
  for (const key of ['log', 'playback', 'decoders'] as const) {
    if (bytes <= maxBytes) break;
    const items = fitted[key];
    let removed = 0;
    while (removed < items.length && bytes > maxBytes) {
      bytes -= diagnosticBytes(items[removed++]) + (items.length > removed ? 1 : 0);
    }
    Object.assign(fitted, { [key]: items.slice(removed) });
  }
  if (bytes > maxBytes) throw new Error('Diagnostics report exceeds the upload limit');
  return fitted;
}

export function diagnosticOffer(kind: string | undefined, feature?: ClientDiagnosticsFeature): ClientDiagnosticsFeature | undefined {
  return kind === 'ether' && feature?.available === true ? feature : undefined;
}
