// Sent as an AudioWorklet module. Core supplies the coefficients and gating parameters.
const source = `
class ProgrammeLoudnessMeter extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.settings = options.processorOptions;
    const rates = Object.keys(this.settings.coefficients).map(Number);
    const nearest = rates.reduce((a, b) => Math.abs(a - sampleRate) <= Math.abs(b - sampleRate) ? a : b);
    this.coefficients = this.settings.coefficients[nearest];
    this.interval = Math.max(1, Math.round(this.settings.stepSeconds * sampleRate));
    this.windows = new Float64Array(Math.round(this.settings.windowSeconds / this.settings.stepSeconds));
    this.binEnergy = new Float64Array(1001);
    this.binCount = new Uint32Array(1001);
    this.filters = [];
    this.sum = this.count = this.blocks = this.cursor = this.allEnergy = this.allBlocks = 0;
  }
  filter(sample, channel, stage) {
    const b = this.coefficients[stage];
    const z = this.filters[channel];
    const offset = stage * 2;
    const out = sample * b[0] + z[offset];
    z[offset] = sample * b[1] - out * b[3] + z[offset + 1];
    z[offset + 1] = sample * b[2] - out * b[4];
    return out;
  }
  lufs(energy) {
    return this.settings.offsetLUFS + 10 * Math.log10(energy);
  }
  bin(lufs) {
    return Math.max(0, Math.min(this.binEnergy.length - 1, Math.floor((lufs - this.settings.absoluteGateLUFS) * 10)));
  }
  sampleBlock() {
    this.windows[this.cursor] = this.sum / this.interval;
    this.cursor = (this.cursor + 1) % this.windows.length;
    this.sum = this.count = 0;
    if (++this.blocks < this.windows.length) return;
    let energy = 0;
    for (const value of this.windows) energy += value;
    energy /= this.windows.length;
    const lufs = this.lufs(energy);
    if (!Number.isFinite(lufs) || lufs < this.settings.absoluteGateLUFS) return;
    const index = this.bin(lufs);
    this.binEnergy[index] += energy;
    ++this.binCount[index];
    this.allEnergy += energy;
    ++this.allBlocks;
    if (this.blocks % 10) return;
    const threshold = this.bin(this.lufs(this.allEnergy / this.allBlocks) - this.settings.relativeGateDB);
    let gatedEnergy = 0;
    let gatedCount = 0;
    for (let index = threshold; index < this.binEnergy.length; index++) {
      gatedEnergy += this.binEnergy[index];
      gatedCount += this.binCount[index];
    }
    if (gatedCount) this.port.postMessage(this.lufs(gatedEnergy / gatedCount));
  }
  process(inputs) {
    const input = inputs[0];
    if (!input || !input.length) return true;
    const channels = input.length;
    while (this.filters.length < channels) this.filters.push(new Float64Array(4));
    for (let frame = 0; frame < input[0].length; frame++) {
      for (let channel = 0; channel < channels; channel++) {
        if (channels >= 6 && channel === 3) continue;
        const surround = channels >= 6 && channel >= 4 || channels === 5 && channel >= 3 || channels === 4 && channel >= 2;
        const filtered = this.filter(this.filter(input[channel][frame], channel, 0), channel, 1);
        this.sum += filtered * filtered * (surround ? this.settings.surroundWeight : 1);
      }
      if (++this.count === this.interval) this.sampleBlock();
    }
    // Measure in a silent parallel branch. The audio graph continues to carry the original input.
    return true;
  }
}
registerProcessor('vela-programme-loudness', ProgrammeLoudnessMeter);
`;

const loading = new WeakMap<AudioContext, Promise<void>>();
export function loadProgrammeLoudness(context: AudioContext): Promise<void> {
  if (!context.audioWorklet) return Promise.reject(new Error('AudioWorklet is unavailable'));
  let existing = loading.get(context);
  if (existing) return existing;
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  existing = context.audioWorklet.addModule(url).catch(error => {
    loading.delete(context);
    throw error;
  }).finally(() => URL.revokeObjectURL(url));
  loading.set(context, existing);
  return existing;
}
