/**
 * Streaming linear resampler. Used on the microphone path so ggwave can always
 * run at 48 kHz, whatever rate the device's AudioContext happens to use.
 */
export class Resampler {
  private readonly step: number;
  private pos = 0; // next output position in input coordinates; -1 is the previous block's last sample
  private prev = 0;

  constructor(fromRate: number, toRate: number) {
    this.step = fromRate / toRate;
  }

  process(input: Float32Array): Float32Array {
    if (this.step === 1) return input;
    const n = input.length;
    const out = new Float32Array(Math.max(0, Math.ceil((n - this.pos) / this.step) + 1));
    const at = (i: number) => (i < 0 ? this.prev : input[i]);

    let count = 0;
    let pos = this.pos;
    while (Math.floor(pos) + 1 <= n - 1) {
      const i = Math.floor(pos);
      const frac = pos - i;
      out[count++] = at(i) * (1 - frac) + at(i + 1) * frac;
      pos += this.step;
    }
    this.pos = pos - n;
    if (n > 0) this.prev = input[n - 1];
    return out.subarray(0, count);
  }
}
