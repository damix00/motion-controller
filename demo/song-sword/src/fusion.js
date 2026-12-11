// Orientation estimation from raw gyro + accelerometer samples.
//
// This intentionally does NOT use the phone's built-in orientation (which mixes
// in the magnetometer). It mirrors what the ESP32 firmware will do with an
// MPU6050, so the drift you see here is the drift you'd get on the controller.
//
// Frames
//   device: x = right edge, y = top edge, z = out of the screen (W3C convention)
//   world:  three.js convention, +Y up, camera looks toward -Z
//   q:      rotates device-frame vectors into the world frame
//
// Input sample: { t: seconds, gyro: [x,y,z] deg/s, accel: [x,y,z] m/s^2,
//                 tilt: [beta, gamma] deg (phone's own tilt, optional) }

import * as THREE from 'three';

const DEG = Math.PI / 180;
const G = 9.80665;
const UP = new THREE.Vector3(0, 1, 0);

export const CALIB_SECONDS = 3;

export class Fusion {
  constructor() {
    this.opts = {
      useBias: true,        // subtract calibrated gyro bias
      accelCorrection: true, // pull pitch/roll toward gravity (complementary / Mahony P term)
      refineBias: true,     // keep updating bias whenever the controller lies still
      yawLeak: false,       // slowly pull blade heading back toward the screen
      kp: 2.0,              // accel correction gain (rad/s per unit error)
      leakTau: 15,          // yaw leak time constant (s)
    };

    this.q = new THREE.Quaternion();
    this.bias = new THREE.Vector3();   // deg/s
    this.accelSign = 1;                // iOS and Android disagree on the sign
    this.accelScale = 1;               // makes |accel| read exactly 1 g at rest
    this.calibrated = false;

    this.gyro = new THREE.Vector3();   // bias-corrected, deg/s (for display)
    this.accel = new THREE.Vector3();  // corrected, g (for display)
    this.rate = 0;                     // measured sample rate, Hz
    this.still = false;
    this.yaw = 0;                      // accumulated rotation about world vertical, deg
    this.yawRate = 0;                  // smoothed, deg/s (≈ drift rate when still)

    this.calib = { state: 'idle', progress: 0, message: '' };
    this._win = null;
    this._lastT = null;
    this._stillTime = 0;

    // scratch
    this._w = new THREE.Vector3();
    this._a = new THREE.Vector3();
    this._v = new THREE.Vector3();
    this._e = new THREE.Vector3();
    this._qi = new THREE.Quaternion();
    this._dq = new THREE.Quaternion();
  }

  reset() {
    this.q.identity();
    this.bias.set(0, 0, 0);
    this.accelSign = 1;
    this.accelScale = 1;
    this.calibrated = false;
    this.yaw = 0;
    this._lastT = null;
    this.calib = { state: 'idle', progress: 0, message: '' };
  }

  // ---- calibration -------------------------------------------------------

  startCalibration() {
    this.calib = { state: 'waiting', progress: 0, message: 'Put the phone down and keep it still' };
    this._win = null;
  }

  _calibStep(t, gRaw, aRaw, tilt) {
    const c = this.calib;
    if (c.state !== 'waiting' && c.state !== 'measuring') return;

    const aMag = aRaw.length();
    let w = this._win;

    // Movement check against the mean of what we've collected so far.
    if (w && w.n >= 10) {
      const mg = this._v.copy(w.sumG).divideScalar(w.n);
      const dev = Math.max(Math.abs(gRaw.x - mg.x), Math.abs(gRaw.y - mg.y), Math.abs(gRaw.z - mg.z));
      const magDev = Math.abs(aMag - w.sumMag / w.n);
      if (dev > 2.0 || magDev > 0.04) {
        this._win = null;
        c.state = 'waiting';
        c.progress = 0;
        c.message = 'Moved — keep it still';
        return;
      }
    }

    if (!w) {
      w = this._win = {
        t0: t, n: 0,
        sumG: new THREE.Vector3(), sumA: new THREE.Vector3(), sumMag: 0,
        tilt: null,
      };
      c.state = 'measuring';
      c.message = 'Measuring…';
    }
    w.n++;
    w.sumG.add(gRaw);
    w.sumA.add(aRaw);
    w.sumMag += aMag;
    if (tilt) w.tilt = tilt;

    c.progress = Math.min(1, (t - w.t0) / CALIB_SECONDS);
    if (c.progress < 1) return;

    // Done: average everything over the still window.
    this.bias.copy(w.sumG).divideScalar(w.n);
    const meanA = w.sumA.divideScalar(w.n);
    this.accelScale = 1 / (w.sumMag / w.n);

    // Sign check: compare against the gravity direction implied by the phone's
    // own tilt angles. Spec convention: lying flat, screen up => accel z = +1 g.
    if (w.tilt) {
      const b = w.tilt[0] * DEG, g = w.tilt[1] * DEG;
      const expected = this._e.set(-Math.cos(b) * Math.sin(g), Math.sin(b), Math.cos(b) * Math.cos(g));
      this.accelSign = meanA.dot(expected) < 0 ? -1 : 1;
    }

    // Start from a pose whose tilt matches gravity (heading is arbitrary until recenter).
    const upDev = meanA.multiplyScalar(this.accelSign).normalize();
    this.q.setFromUnitVectors(upDev, UP);

    this.calibrated = true;
    this._win = null;
    c.state = 'done';
    c.message = `Bias ${fmt(this.bias)} °/s · scale ${this.accelScale.toFixed(3)}` +
      (this.accelSign < 0 ? ' · accel sign flipped' : '');
  }

  // ---- main update -------------------------------------------------------

  push(s) {
    const dt = this._lastT === null ? 0 : Math.min(Math.max(s.t - this._lastT, 0), 0.1);
    this._lastT = s.t;
    if (dt > 0) this.rate = this.rate ? this.rate * 0.95 + (1 / dt) * 0.05 : 1 / dt;

    const gRaw = this._v.set(s.gyro[0], s.gyro[1], s.gyro[2]).clone();
    const aRaw = new THREE.Vector3(s.accel[0], s.accel[1], s.accel[2]).divideScalar(G);

    this._calibStep(s.t, gRaw, aRaw, s.tilt);
    if (this.calib.state === 'waiting' || this.calib.state === 'measuring') return; // hold pose while calibrating

    const a = this.accel.copy(aRaw).multiplyScalar(this.accelSign * this.accelScale);
    const w = this.gyro.copy(gRaw);
    if (this.opts.useBias) w.sub(this.bias);

    // Stillness detection + slow bias refinement.
    const aNear1g = Math.abs(a.length() - 1) < 0.05;
    this.still = w.length() < 2 && aNear1g;
    this._stillTime = this.still ? this._stillTime + dt : 0;
    if (this.opts.refineBias && this.calibrated && this._stillTime > 1) {
      this.bias.lerp(gRaw, Math.min(1, dt / 3)); // ~3 s time constant
    }

    if (dt === 0) return;

    const wr = this._w.copy(w).multiplyScalar(DEG); // rad/s, device frame

    // Tilt correction: error between measured "up" and estimated "up" (both in device frame).
    // Skipped while swinging, when the accelerometer sees more than just gravity.
    if (this.opts.accelCorrection && Math.abs(a.length() - 1) < 0.15) {
      this._qi.copy(this.q).invert();
      const vEst = this._e.copy(UP).applyQuaternion(this._qi);
      const aN = this._a.copy(a).normalize();
      wr.addScaledVector(aN.cross(vEst), this.opts.kp);
    }

    // Integrate body rates: q <- q ⊗ exp(ω dt / 2)
    const ang = wr.length() * dt;
    if (ang > 0) {
      this._dq.setFromAxisAngle(this._a.copy(wr).normalize(), ang);
      this.q.multiply(this._dq).normalize();
    }

    // Rotation about world vertical, accumulated (no gimbal problems in any pose).
    const wWorldY = this._a.copy(wr).applyQuaternion(this.q).y / DEG;
    this.yaw += wWorldY * dt;
    this.yawRate += (wWorldY - this.yawRate) * Math.min(1, dt / 1.0);

    if (this.opts.yawLeak) {
      const { heading, horiz } = this.bladeHeading();
      if (horiz > 0.3) this._rotateWorldY(heading * Math.min(1, dt / this.opts.leakTau));
    }
  }

  // Blade = device +Y (top of the phone) unless told otherwise. Heading 0 = pointing at the screen (-Z).
  bladeHeading(bladeAxis = UP) {
    const b = this._e.copy(bladeAxis).applyQuaternion(this.q);
    return { heading: Math.atan2(b.x, -b.z), horiz: Math.hypot(b.x, b.z) };
  }

  // Make the current blade direction count as "pointing at the screen".
  recenter(bladeAxis = UP) {
    const { heading, horiz } = this.bladeHeading(bladeAxis);
    if (horiz < 0.2) return false; // blade nearly vertical: heading undefined
    this._rotateWorldY(heading);
    return true;
  }

  _rotateWorldY(angle) {
    this._dq.setFromAxisAngle(UP, angle);
    this.q.premultiply(this._dq);
  }

  // Device-frame "up" (unit). Comparing this over time = tilt drift.
  upInDevice(out = new THREE.Vector3()) {
    this._qi.copy(this.q).invert();
    return out.copy(UP).applyQuaternion(this._qi);
  }
}

function fmt(v) {
  return `${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)}`;
}
