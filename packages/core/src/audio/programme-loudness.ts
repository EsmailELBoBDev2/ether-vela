// ITU-R BS.1770 K-weighting: a pre-filter shelf followed by the RLB high-pass.
// The digits here retain the 48 kHz reference coefficients when retuned for other rates.
export function kWeighting(rate: number) {
  const shelf = Math.tan(Math.PI * 1681.974450955533 / rate);
  const shelfQ = 0.7071752369554196;
  const power = shelf * shelf;
  const high = 10 ** (3.999843853973347 / 20);
  const mid = high ** 0.4996667741545416;
  const scale = 1 + shelf / shelfQ + power;
  const rlb = Math.tan(Math.PI * 38.13547087602444 / rate);
  const rlbQ = 0.5003270373238773;
  const rlbPower = rlb * rlb;
  const rlbScale = 1 + rlb / rlbQ + rlbPower;
  // Each stage is b0, b1, b2, a1, a2, with a0 normalized to 1.
  return [
    [(high + mid * shelf / shelfQ + power) / scale, 2 * (power - high) / scale,
      (high - mid * shelf / shelfQ + power) / scale, 2 * (power - 1) / scale, (1 - shelf / shelfQ + power) / scale],
    [1, -2, 1, 2 * (rlbPower - 1) / rlbScale, (1 - rlb / rlbQ + rlbPower) / rlbScale],
  ];
}

export const PROGRAMME_LOUDNESS = {
  targetLUFS: -24,
  maxGainDB: 18,
  adjustmentSeconds: 3,
  absoluteGateLUFS: -70,
  relativeGateDB: 10,
  offsetLUFS: -0.691,
  windowSeconds: 0.4,
  stepSeconds: 0.1,
  surroundWeight: 1.41,
};

export function loudnessLiftDB(measuredLUFS: number, targetLUFS = PROGRAMME_LOUDNESS.targetLUFS, maxGainDB = PROGRAMME_LOUDNESS.maxGainDB): number {
  return Number.isFinite(measuredLUFS) ? Math.min(maxGainDB, Math.max(0, targetLUFS - measuredLUFS)) : 0;
}

// Android's sink reports one of the standard PCM rates. Web can calculate the
// same coefficients for the AudioContext's own sample rate.
const rates = [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000, 64000, 88200, 96000, 176400, 192000, 352800, 384000];
export const LOUDNESS_METER = {
  ...PROGRAMME_LOUDNESS,
  coefficients: Object.fromEntries(rates.map(rate => [rate, kWeighting(rate)])),
};
