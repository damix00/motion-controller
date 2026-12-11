// Orientation straight from the phone's own sensor fusion (deviceorientation),
// converted the same way three.js' old DeviceOrientationControls did — the
// approach used by Google's Lightsaber Escape, vr-lightsaber, etc.
//
// alpha/beta/gamma are intrinsic Z-X'-Y'' angles (W3C). In three.js terms:
//   q = Euler(beta, alpha, -gamma, 'YXZ') * rotX(-90°)
// The rotX(-90°) turns the W3C world (Z up) into three.js' world (Y up). The
// resulting q maps device axes (x right, y top edge, z out of screen) into the
// world, so the blade (top of the phone, device +Y) works directly.

import * as THREE from 'three';

const DEG = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0);
const Q_WORLD = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)); // -90° about X

export class PhonePose {
  constructor() {
    this.raw = new THREE.Quaternion();  // device -> world (phone's own heading)
    this.offset = new THREE.Quaternion(); // heading correction from recenter
    this.q = new THREE.Quaternion();    // what the game uses
    this.valid = false;
    this._euler = new THREE.Euler();
    this._v = new THREE.Vector3();
  }

  update([alpha, beta, gamma]) {
    if (alpha === null || beta === null || gamma === null) return;
    this._euler.set(beta * DEG, alpha * DEG, -gamma * DEG, 'YXZ');
    this.raw.setFromEuler(this._euler).multiply(Q_WORLD);
    this.q.copy(this.offset).multiply(this.raw);
    this.valid = true;
  }

  // bladeAxis: device-frame direction of the blade ((0,1,0) = top of phone, (0,0,1) = out of the screen)
  recenter(bladeAxis = UP) {
    const b = this._v.copy(bladeAxis).applyQuaternion(this.raw);
    if (Math.hypot(b.x, b.z) < 0.2) return false; // blade vertical: heading undefined
    this.offset.setFromAxisAngle(UP, Math.atan2(b.x, -b.z));
    this.q.copy(this.offset).multiply(this.raw);
    return true;
  }
}

// Short-term hand movement from linear acceleration (gravity already removed by
// the phone). Integrating acceleration drifts, so both velocity and position
// leak back to zero: a quick push moves the hand, then it eases back to where
// the arm model puts it.
export class MotionOffset {
  constructor({ velTau = 0.35, posTau = 1.2, maxDist = 0.45, gain = 1.0 } = {}) {
    Object.assign(this, { velTau, posTau, maxDist, gain });
    this.vel = new THREE.Vector3();
    this.pos = new THREE.Vector3();
    this.sign = 1; // iOS reports acceleration with the opposite sign
    this._lastT = null;
    this._a = new THREE.Vector3();
    this._g = new THREE.Vector3();
  }

  // q: device -> world, lin: [x,y,z] m/s² without gravity, incl: with gravity (for the sign check)
  update(t, q, lin, incl) {
    const dt = this._lastT === null ? 0 : Math.min(Math.max(t - this._lastT, 0), 0.1);
    this._lastT = t;
    if (!lin || lin[0] === null || dt === 0) return;

    // Sign check: gravity-included acceleration should point UP in the world (spec).
    if (incl && incl[0] !== null) {
      const upness = this._g.fromArray(incl).applyQuaternion(q).y;
      if (Math.abs(upness) > 7) this.sign = upness > 0 ? 1 : -1;
    }

    const a = this._a.fromArray(lin).multiplyScalar(this.sign * this.gain).applyQuaternion(q);
    if (a.length() < 0.25) a.set(0, 0, 0); // ignore sensor noise when holding still

    this.vel.addScaledVector(a, dt).multiplyScalar(Math.exp(-dt / this.velTau));
    this.pos.addScaledVector(this.vel, dt).multiplyScalar(Math.exp(-dt / this.posTau));
    if (this.pos.length() > this.maxDist) this.pos.setLength(this.maxDist);
  }
}
