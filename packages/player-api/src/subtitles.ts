import type { SubtitleDelivery as WireSubtitleDelivery } from '@vela/protocol/types';

export type SubtitleDelivery = WireSubtitleDelivery |
  { kind: 'external'; format: 'srt' | 'ssa' | 'sup'; url: string };
export interface SubtitlePreferences {
  subtitleSize: 'small' | 'medium' | 'large' | 'xl';
  subtitleBackground: 'none' | 'shadow' | 'box';
  subtitleColor: 'white' | 'yellow';
  subtitlePosition: 'bottom' | 'raised';
  offsetSeconds: number;
}
