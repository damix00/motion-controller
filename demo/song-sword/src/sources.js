// Sensor sources. Each one calls onSample({ t, gyro, accel, tilt }) with raw
// data in the units Fusion expects. A future ESP32/BLE source just needs to do
// the same thing.

import * as THREE from 'three';

const G = 9.80665;
const DEG = Math.PI / 180;

// Phone controller over the WebSocket relay (see vite.config.js / controller.html).
export class PhoneSource {
  constructor({ onSample, onCommand, onMarker }) {
    this.onSample = onSample;
    this.onCommand = onCommand;
    this.onMarker = onMarker; // phone switched its glow marker on/off (with its hue)
    this.connected = false;   // socket open
    this.lastSampleAt = 0;    // performance.now() of last sample
    this._connect();
  }

  get receiving() {
    return performance.now() - this.lastSampleAt < 1000;
  }

  send(msg) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(msg));
  }

  _connect() {
    const ws = (this.ws = new WebSocket(`wss://${location.host}/relay`));
    ws.onopen = () => (this.connected = true);
    ws.onclose = () => {
      this.connected = false;
      setTimeout(() => this._connect(), 1000);
    };
    ws.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (m.type === 'imu') {
        this.lastSampleAt = performance.now();
        // rawRotation = [alpha, beta, gamma]; mapped to x/y/z by AxisDetector in main.js
        this.onSample({
          t: m.t / 1000,
          rawRotation: m.r,
          accel: m.a,
          linAccel: m.la,                       // gravity removed by the phone
          orient: m.o,                          // [alpha, beta, gamma] phone's own fusion
          tilt: m.o ? [m.o[1], m.o[2]] : null,  // [beta, gamma] for Fusion's accel sign check
        });
      } else if (m.type === 'cmd') {
        this.onCommand(m.cmd);
      } else if (m.type === 'marker') {
        this.onMarker?.(m);
      }
    };
  }
}

// Mouse-driven fake sensor for testing without a phone. The mouse sets a "true"
// orientation; we generate the gyro/accel readings that pose would produce and
// add a constant gyro bias + noise, so you can watch drift happen.
export class SimSource {
  constructor({ onSample }) {
    this.onSample = onSample;
    this.bias = new THREE.Vector3(0.4, -0.6, 0.8); // deg/s, typical cheap-MEMS magnitude
    this.gyroNoise = 0.15;                          // deg/s rms
    this.accelNoise = 0.01;                         // g rms
    this.trueQ = new THREE.Quaternion();
    this._target = { x: 0, y: 0 };
    this._cur = { x: 0, y: 0 };
    this._prevQ = new THREE.Quaternion();
    this._timer = null;
    this._onMove = (e) => {
      this._target.x = (e.clientX / innerWidth) * 2 - 1;
      this._target.y = -((e.clientY / innerHeight) * 2 - 1);
    };
  }

  start() {
    addEventListener('mousemove', this._onMove);
    this._poseFromMouse(this._prevQ);
    this._timer = setInterval(() => this._tick(), 10); // 100 Hz
  }

  stop() {
    removeEventListener('mousemove', this._onMove);
    clearInterval(this._timer);
  }

  _poseFromMouse(out) {
    // Base pose: blade (device +Y) pointing at the screen, phone screen facing up.
    const base = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
    const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -this._cur.x * 70 * DEG);
    const pitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), this._cur.y * 55 * DEG);
    return out.copy(yaw).multiply(pitch).multiply(base);
  }

  _tick() {
    const dt = 0.01;
    // Smooth the mouse so rates stay physical.
    this._cur.x += (this._target.x - this._cur.x) * 0.35;
    this._cur.y += (this._target.y - this._cur.y) * 0.35;
    this._poseFromMouse(this.trueQ);

    // Body-frame angular velocity: dq = prev^-1 * cur
    const dq = this._prevQ.clone().invert().multiply(this.trueQ);
    if (dq.w < 0) dq.set(-dq.x, -dq.y, -dq.z, -dq.w);
    const angle = 2 * Math.acos(Math.min(1, dq.w));
    const s = Math.sqrt(Math.max(0, 1 - dq.w * dq.w));
    const axis = s > 1e-6 ? new THREE.Vector3(dq.x / s, dq.y / s, dq.z / s) : new THREE.Vector3();
    const gyro = axis.multiplyScalar(angle / dt / DEG).add(this.bias);
    gyro.x += gauss() * this.gyroNoise;
    gyro.y += gauss() * this.gyroNoise;
    gyro.z += gauss() * this.gyroNoise;
    this._prevQ.copy(this.trueQ);

    // Accelerometer at rest reads "up" (1 g) in the device frame.
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.trueQ.clone().invert());
    const accel = up.multiplyScalar(G);
    accel.x += gauss() * this.accelNoise * G;
    accel.y += gauss() * this.accelNoise * G;
    accel.z += gauss() * this.accelNoise * G;

    this.onSample({ t: performance.now() / 1000, gyro: gyro.toArray(), accel: accel.toArray(), tilt: null });
  }
}

function gauss() {
  return Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
}
