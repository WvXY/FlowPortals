// Match NumPy's legacy RandomState: scalar-seeded MT19937, 53-bit uniforms
// and the polar normal transform. Sampling and search share one stream.
export class RandomState {
  private state = new Uint32Array(624);
  private index = this.state.length;
  private spare: number | undefined;

  constructor(seed: number) {
    this.state[0] = seed;
    for (let i = 1; i < this.state.length; i++) {
      const x = this.state[i - 1];
      this.state[i] = Math.imul(1812433253, x ^ (x >>> 30)) + i;
    }
  }

  private word(): number {
    const state = this.state;
    const n = state.length;
    if (this.index === n) {
      // Twist in place: after wrapping, the recurrence uses updated words.
      for (let i = 0; i < n; i++) {
        const x = (state[i] & 0x80000000) | (state[(i + 1) % n] & 0x7fffffff);
        state[i] = state[(i + 397) % n] ^ (x >>> 1) ^ ((x & 1) ? 0x9908b0df : 0);
      }
      this.index = 0;
    }
    let x = state[this.index++];
    x ^= x >>> 11;
    x ^= (x << 7) & 0x9d2c5680;
    x ^= (x << 15) & 0xefc60000;
    return (x ^ (x >>> 18)) >>> 0;
  }

  random(): number {
    const high = this.word() >>> 5;
    const low = this.word() >>> 6;
    return (high * 2 ** 26 + low) / 2 ** 53;
  }

  normal(): number {
    if (this.spare !== undefined) {
      const value = this.spare;
      this.spare = undefined;
      return value;
    }
    for (;;) {
      const x = 2 * this.random() - 1;
      const y = 2 * this.random() - 1;
      const r = x * x + y * y;
      if (r === 0 || r >= 1) continue;
      const factor = Math.sqrt(-2 * Math.log(r) / r);
      // RandomState returns the second variate first, caching the first.
      this.spare = x * factor;
      return y * factor;
    }
  }
}
