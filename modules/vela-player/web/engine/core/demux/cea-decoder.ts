import type { CaptionPair } from './cea-sei';

export interface CaptionService {
  codec: 'cea-608' | 'cea-708';
  service: number;
}

export interface CaptionChange extends CaptionService {
  time: number;
  text: string;
}

const special608 = '®°½¿™¢£♪à èâêîôû';
const extended608 = [
  'ÁÉÓÚÜü‘¡*’—©℠•“”ÀÂÇÈÊËëÎÏïÔÙùÛ«»',
  'ÃãÍÌìÒòÕõ{}\\^_|~ÄäÖöß¥¤│ÅåØø┌┐└┘',
];
const basic608 = new Map([
  [0x2a, 'á'], [0x5c, 'é'], [0x5e, 'í'], [0x5f, 'ó'], [0x60, 'ú'], [0x7b, 'ç'],
  [0x7c, '÷'], [0x7d, 'Ñ'], [0x7e, 'ñ'], [0x7f, '█'],
]);

function oddParity(byte: number) {
  byte ^= byte >> 4;
  byte ^= byte >> 2;
  return ((byte ^ (byte >> 1)) & 1) !== 0;
}

class Cea608Channel {
  private displayed = new Map<number, string>();
  private loading = new Map<number, string>();
  private mode: 'pop' | 'paint' | 'roll' = 'pop';
  private row = 15;
  private column = 0;
  private rollRows = 2;
  private lastCommand = 0;

  private get screen() { return this.mode === 'pop' ? this.loading : this.displayed; }
  get text() {
    return [...this.displayed.entries()].sort(([a], [b]) => a - b)
      .map(([, line]) => line.trim()).filter(Boolean).join('\n');
  }
  private insert(char: string) {
    if (this.column >= 32) return;
    const line = (this.screen.get(this.row) ?? '').padEnd(this.column, ' ');
    this.screen.set(this.row, line.slice(0, this.column) + char + line.slice(this.column + 1));
    this.column++;
  }
  private backspace() {
    if (this.column <= 0) return;
    this.column--;
    const line = this.screen.get(this.row) ?? '';
    this.screen.set(this.row, line.slice(0, this.column) + ' ' + line.slice(this.column + 1));
  }
  push(a: number, b: number) {
    if (a < 0x20) {
      const command = (a << 8) | b;
      if (command === this.lastCommand) {
        this.lastCommand = 0;
        return;
      }
      this.lastCommand = command;
      const code = a & 0x17;
      if (b >= 0x40) {
        const row = [11, 1, 3, 12, 14, 5, 7, 9][code & 7] + ((b >> 5) & 1);
        if (this.mode === 'roll' && row !== this.row) {
          const moved = new Map<number, string>();
          for (const [line, value] of this.displayed) moved.set(line + row - this.row, value);
          this.displayed = moved;
        }
        this.row = row;
        this.column = b & 0x10 ? ((b >> 1) & 7) * 4 : 0;
      } else if (code === 0x11 && b >= 0x30) {
        this.insert(special608[b - 0x30]);
      } else if ((code === 0x12 || code === 0x13) && b >= 0x20 && b < 0x40) {
        this.backspace();
        this.insert(extended608[code - 0x12][b - 0x20]);
      } else if (code === 0x11 && b >= 0x20 && b <= 0x2f) {
        this.insert(' ');
      } else if (code === 0x17 && b >= 0x21 && b <= 0x23) {
        this.column = Math.min(32, this.column + b - 0x20);
      } else if (code === 0x14 || code === 0x15) {
        this.control(b);
      }
      return;
    }
    this.lastCommand = 0;
    this.insert(basic608.get(a) ?? String.fromCharCode(a));
    if (b >= 0x20) this.insert(basic608.get(b) ?? String.fromCharCode(b));
  }

  private control(code: number) {
    switch (code) {
      case 0x20: this.mode = 'pop'; break;
      case 0x21: this.backspace(); break;
      case 0x24: this.screen.set(this.row, (this.screen.get(this.row) ?? '').slice(0, this.column)); break;
      case 0x25:
      case 0x26:
      case 0x27:
        if (this.mode !== 'roll') {
          this.displayed.clear();
          this.loading.clear();
        }
        this.mode = 'roll';
        this.rollRows = code - 0x23;
        break;
      case 0x29: this.mode = 'paint'; break;
      case 0x2c: this.displayed.clear(); break;
      case 0x2d:
        if (this.mode === 'roll') {
          for (let line = this.row - this.rollRows + 1; line < this.row; line++)
            this.displayed.set(line, this.displayed.get(line + 1) ?? '');
          this.displayed.delete(this.row);
        } else {
          this.row = Math.min(15, this.row + 1);
        }
        this.column = 0;
        break;
      case 0x2e: this.loading.clear(); break;
      case 0x2f:
        [this.displayed, this.loading] = [this.loading, this.displayed];
        this.mode = 'pop';
        break;
    }
  }
}

interface CaptionWindow {
  visible: boolean;
  rows: string[];
  row: number;
  column: number;
  height: number;
}

const g2 = new Map([
  [0x20, ' '], [0x21, ' '], [0x25, '…'], [0x2a, 'Š'], [0x2c, 'Œ'], [0x30, '█'],
  [0x31, '‘'], [0x32, '’'], [0x33, '“'], [0x34, '”'], [0x35, '•'], [0x39, '™'],
  [0x3a, 'š'], [0x3c, 'œ'], [0x3d, '℠'], [0x3f, 'Ÿ'], [0x76, '⅛'], [0x77, '⅜'],
  [0x78, '⅝'], [0x79, '⅞'], [0x7a, '│'], [0x7b, '┐'], [0x7c, '└'], [0x7d, '─'],
  [0x7e, '┘'], [0x7f, '┌'],
]);
const korean708 = new TextDecoder('euc-kr');

class Cea708Service {
  private readonly windows = new Map<number, CaptionWindow>();
  private current = 0;
  get text() {
    return [...this.windows.values()].filter(window => window.visible)
      .flatMap(window => window.rows.map(line => line?.trim()).filter(Boolean)).join('\n');
  }
  private write(window: CaptionWindow | undefined, char: string) {
    if (!window || window.column >= 64) return;
    const row = (window.rows[window.row] ?? '').padEnd(window.column, ' ');
    window.rows[window.row] = row.slice(0, window.column) + char + row.slice(window.column + 1);
    window.column++;
  }
  push(data: number[]) {
    let at = 0;
    while (at < data.length) {
      const code = data[at++];
      const window = this.windows.get(this.current);
      if ((code >= 0x20 && code <= 0x7f) || code >= 0xa0) {
        this.write(window, code === 0x7f ? '♪' : String.fromCharCode(code));
      } else if (code === 0x10) {
        const extended = data[at++];
        if (extended >= 0x20 && extended <= 0x7f) this.write(window, g2.get(extended) ?? ' ');
        else if (extended >= 0xa0) this.write(window, extended === 0xa0 ? '㏄' : ' ');
        else if (extended < 0x20) at += extended >> 3;
        else if (extended < 0x90) at += extended < 0x88 ? 4 : 5;
        else if (extended <= 0x9f) at += 1 + (data[at] & 0x3f);
      } else if (code === 0x18) {
        const first = data[at++];
        const second = data[at++];
        if (second !== undefined)
          this.write(window, first >= 0xa1 && second >= 0xa1
            ? korean708.decode(Uint8Array.of(first, second)) : String.fromCharCode((first << 8) | second));
      } else if (code < 0x20) {
        if (window && code === 8 && window.column > 0) {
          const row = window.rows[window.row] ?? '';
          window.column--;
          window.rows[window.row] = row.slice(0, window.column) + ' ' + row.slice(window.column + 1);
        } else if (window && code === 12) {
          window.rows = [];
          window.row = window.column = 0;
        } else if (window && code === 13) {
          window.row++;
          if (window.row >= window.height) {
            window.rows.shift();
            window.row = window.height - 1;
          }
          window.column = 0;
        } else if (window && code === 14) {
          window.rows[window.row] = '';
          window.column = 0;
        }
        if (code >= 0x11) at += code < 0x18 ? 1 : 2;
      } else if (code <= 0x87) {
        this.current = code - 0x80;
      } else if (code <= 0x8c) {
        const bitmap = data[at++];
        for (const [id, target] of this.windows) {
          if (!(bitmap & (1 << id))) continue;
          if (code === 0x88) target.rows = [];
          else if (code === 0x89) target.visible = true;
          else if (code === 0x8a) target.visible = false;
          else if (code === 0x8b) target.visible = !target.visible;
          else this.windows.delete(id);
        }
      } else if (code === 0x8d) {
        at++;
      } else if (code === 0x8f) {
        this.windows.clear();
        this.current = 0;
      } else if (code === 0x90 || code === 0x91 || code === 0x97) {
        at += code === 0x90 ? 2 : code === 0x91 ? 3 : 4;
      } else if (code === 0x92) {
        if (window && at + 2 <= data.length) {
          window.row = data[at] & 15;
          window.column = data[at + 1] & 63;
        }
        at += 2;
      } else if (code >= 0x98 && at + 6 <= data.length) {
        this.current = code - 0x98;
        const target = this.windows.get(this.current) ?? { visible: false, rows: [], row: 0, column: 0, height: 1 };
        target.visible = !!(data[at] & 0x20);
        target.height = (data[at + 3] & 15) + 1;
        this.windows.set(this.current, target);
        at += 6;
      }
    }
  }
}

/** Decode caption display changes from SEI triples in presentation order. */
export class CeaDecoder {
  private readonly channels = Array.from({ length: 4 }, () => new Cea608Channel());
  private readonly active: (number | null)[] = [null, null];
  private readonly services = new Map<number, Cea708Service>();
  private packet: { length: number; bytes: number[] } | undefined;

  push(time: number, pairs: readonly CaptionPair[]): CaptionChange[] {
    const changes: CaptionChange[] = [];
    for (const { type, first, second } of pairs) {
      if (type < 2) {
        if (!oddParity(first) || !oddParity(second)) continue;
        const a = first & 127;
        const b = second & 127;
        if ((a > 0 && a < 0x10) || ((a & 0x17) === 0x14 && b >= 0x2a && b <= 0x2b)) {
          this.active[type] = null; // Field two's XDS, or a switch to a text service.
          continue;
        }
        if (a >= 0x10 && a < 0x20) this.active[type] = type * 2 + ((a >> 3) & 1);
        const active = this.active[type];
        if (!a || active === null) continue;
        const channel = this.channels[active];
        const previous = channel.text;
        channel.push(a, b);
        if (channel.text !== previous) changes.push({ codec: 'cea-608', service: active + 1, time, text: channel.text });
      } else {
        if (type === 3) this.packet = { length: ((first & 63) || 64) * 2 - 1, bytes: [second] };
        else this.packet?.bytes.push(first, second);
        if (this.packet && this.packet.bytes.length === this.packet.length) {
          this.decodePacket(this.packet.bytes, time, changes);
          this.packet = undefined;
        }
      }
    }
    return changes;
  }

  private decodePacket(bytes: number[], time: number, changes: CaptionChange[]) {
    let at = 0;
    while (at < bytes.length) {
      const header = bytes[at++];
      let service = header >> 5;
      const size = header & 31;
      if (!size) continue;
      if (service === 7) service = bytes[at++] & 63;
      if (!service || at + size > bytes.length) break;
      let decoder = this.services.get(service);
      if (!decoder) {
        decoder = new Cea708Service();
        this.services.set(service, decoder);
      }
      const previous = decoder.text;
      decoder.push(bytes.slice(at, at + size));
      if (decoder.text !== previous) changes.push({ codec: 'cea-708', service, time, text: decoder.text });
      at += size;
    }
  }
}
