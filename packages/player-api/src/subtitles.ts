export type SubtitleDelivery =
  | { kind: 'embedded' }
  | { kind: 'external'; format: 'webvtt' | 'webvtt-window' | 'srt' | 'ass' | 'ssa' | 'sup'; url: string }
  | { kind: 'burn-in' };
export interface SubtitlePreferences {
  subtitleSize: 'small' | 'medium' | 'large' | 'xl';
  subtitleBackground: 'none' | 'shadow' | 'box';
  subtitleColor: 'white' | 'yellow';
  subtitlePosition: 'bottom' | 'raised';
  offsetSeconds: number;
}
