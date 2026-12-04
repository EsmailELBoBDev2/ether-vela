export type DynamicRange = 'sdr' | 'hdr10' | 'hlg' | 'dv';
export interface VideoInfo {
  width: number;
  height: number;
  codec: string;
  dynamicRange: DynamicRange | null;
}
