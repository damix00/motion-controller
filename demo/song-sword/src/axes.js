// Automatic gyro axis detection for phones.
//
// Browsers don't agree on how DeviceMotionEvent.rotationRate's alpha/beta/gamma
// map to the device x/y/z axes (the spec says alpha=z, beta=x, gamma=y; some
// browsers use alpha=x, beta=y, gamma=z), and a few report rad/s instead of deg/s.
//
// The accelerometer settles it. Gravity is fixed in the world, so in the device
// frame its direction v changes only because the phone rotates:
//
//     dv/dt = v × ω
//
// For every candidate mapping (6 axis orders × 8 sign combinations) we predict
// how v should change from the gyro and compare with how it actually changed.
// The candidate that fits best (least squares, with a fitted scale that also
// reveals rad/s vs deg/s) wins.

const DEG = Math.PI / 180;
const G = 9.80665;
const NAMES = ['α', 'β', 'γ'];

const PERMS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
const SIGNS = [];
for (let i = 0; i < 8; i++) SIGNS.push([i & 1 ? -1 : 1, i & 2 ? -1 : 1, i & 4 ? -1 : 1]);

// W3C spec: x = beta, y = gamma, z = alpha
export const SPEC_MAPPING = { perm: [1, 2, 0], sign: [1, 1, 1], scale: 1 };

const MIN_MOTION = 0.08; // accumulated squared change of gravity direction before deciding

export class AxisDetector {
  constructor(storageKey) {
    this.storageKey = storageKey;
    this.candidates = [];
    for (const perm of PERMS) for (const sign of SIGNS) this.candidates.push({ perm, sign, spm: 0, spp: 0 });
    this.smm = 0;
    this._prevV = null;
    this._lastT = null;

    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(storageKey)); } catch {}
    this.mapping = saved ?? SPEC_MAPPING;
    this.locked = !!saved;
    this.progress = this.locked ? 1 : 0;
  }

  map(raw) {
    const { perm, sign, scale } = this.mapping;
    return [sign[0] * raw[perm[0]] * scale, sign[1] * raw[perm[1]] * scale, sign[2] * raw[perm[2]] * scale];
  }

  unmap(xyz, mapping = this.mapping) {
    const raw = [0, 0, 0];
    for (let i = 0; i < 3; i++) raw[mapping.perm[i]] = (xyz[i] * mapping.sign[i]) / mapping.scale;
    return raw;
  }

  describe(m = this.mapping) {
    const ax = (i) => `${m.sign[i] < 0 ? '−' : ''}${NAMES[m.perm[i]]}`;
    return `x=${ax(0)} y=${ax(1)} z=${ax(2)}${m.scale !== 1 ? ' (rad/s)' : ''}`;
  }

  reset() {
    localStorage.removeItem(this.storageKey);
    for (const c of this.candidates) c.spm = c.spp = 0;
    this.smm = 0;
    this._prevV = null;
    this.mapping = SPEC_MAPPING;
    this.locked = false;
    this.progress = 0;
  }

  // Returns the new mapping when detection finishes, otherwise null.
  observe(t, rawGyro, accel) {
    if (this.locked) return null;
    const dt = this._lastT === null ? 0 : t - this._lastT;
    this._lastT = t;

    const mag = Math.hypot(accel[0], accel[1], accel[2]);
    // Only use samples where the accelerometer sees (mostly) gravity.
    if (Math.abs(mag / G - 1) > 0.12 || dt <= 0 || dt > 0.1) {
      this._prevV = null;
      return null;
    }
    const v = [accel[0] / mag, accel[1] / mag, accel[2] / mag];
    const p = this._prevV;
    this._prevV = v;
    if (!p) return null;

    const meas = [v[0] - p[0], v[1] - p[1], v[2] - p[2]];
    this.smm += meas[0] ** 2 + meas[1] ** 2 + meas[2] ** 2;

    for (const c of this.candidates) {
      const w0 = c.sign[0] * rawGyro[c.perm[0]] * DEG * dt;
      const w1 = c.sign[1] * rawGyro[c.perm[1]] * DEG * dt;
      const w2 = c.sign[2] * rawGyro[c.perm[2]] * DEG * dt;
      // predicted change = p × ω dt
      const x = p[1] * w2 - p[2] * w1;
      const y = p[2] * w0 - p[0] * w2;
      const z = p[0] * w1 - p[1] * w0;
      c.spm += x * meas[0] + y * meas[1] + z * meas[2];
      c.spp += x * x + y * y + z * z;
    }

    this.progress = Math.min(1, this.smm / MIN_MOTION);
    if (this.smm < MIN_MOTION) return null;

    // Residual after fitting the best positive scale for each candidate.
    const ranked = this.candidates
      .filter((c) => c.spp > 0 && c.spm > 0)
      .map((c) => ({ c, res: this.smm - (c.spm * c.spm) / c.spp, scale: c.spm / c.spp }))
      .sort((a, b) => a.res - b.res);
    if (ranked.length < 2) return null;

    const [best, second] = ranked;
    const fit = 1 - best.res / this.smm; // R²
    // Need a good fit and a clear winner (otherwise some axis hasn't been rotated enough yet).
    if (fit < 0.6 || best.res > 0.6 * second.res) return null;

    this.mapping = {
      perm: best.c.perm,
      sign: best.c.sign,
      scale: best.scale > 20 ? 180 / Math.PI : 1, // ~57 => browser reports rad/s
    };
    this.locked = true;
    this.progress = 1;
    try { localStorage.setItem(this.storageKey, JSON.stringify(this.mapping)); } catch {}
    return this.mapping;
  }
}
